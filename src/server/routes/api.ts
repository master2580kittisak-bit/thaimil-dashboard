import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import type { Db } from "../db/index.js";
import { can, levelFor, loadAccess, type Access } from "../services/access.js";
import { sessionUser } from "../services/auth.js";
import { startLink, syncPlayer, unlink, verifyLink } from "../services/linking.js";
import { ActionError, assignRole, changeRank, removeRole, setStatus } from "../services/members.js";
import { ALL_PERMISSIONS, PERMISSIONS, type Permission } from "../services/permissions.js";
import { CATEGORIES, deleteAnnouncement, listAnnouncements, listRoster, saveAnnouncement } from "../services/community.js";
import { createRole, deleteRole, updateRole } from "../services/roles.js";
import { requestTeam, type TeamSyncer } from "../services/teamSync.js";
import { assertTeam, customTeams, teamNames } from "../services/teamRegistry.js";
import type { Points } from "../services/points.js";
import { pointsRoutes } from "./points.js";
import type { Assignments } from "../services/assignments.js";
import { assignmentRoutes } from "./assignments.js";
import type { TrainingService } from "../services/training.js";
import type { GameStage } from "../services/gameStage.js";
import { stageRoutes } from "./stage.js";
import { feedRoutes } from "./feed.js";
import { trainingRoutes } from "./training.js";
import type { GroupService } from "../services/group.js";
import { createGameControl } from "../services/gameControl.js";
import type { OpenCloud } from "../services/openCloud.js";
import { createUnitWorker } from "../services/units.js";
import { unitAndGameRoutes } from "./units.js";
import { newPassword, robloxName, SESSION_COOKIE } from "./auth.js";
import { setFirstPassword } from "../services/robloxLogin.js";
import { logActivity, touch } from "../services/activity.js";
import { ownProfile } from "../services/profile.js";
import { profileRoutes } from "./profile.js";
import { regimentRoutes } from "./regiments.js";
import { scoutTrainingRoutes } from "./scoutTraining.js";
import type { ScoutTraining } from "../services/scoutTraining.js";

const id = z.coerce.number().int().positive().max(2_147_483_647);
// ตรวจกับรายชื่อจริงอีกชั้นด้วย assertTeam
const teamName = z.string().min(1).max(60);
const announcementBody = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(4000),
  category: z.enum(CATEGORIES),
  pinned: z.boolean(),
  eventAt: z.iso.datetime().nullable().default(null),
  team: teamName.nullable().default(null),
});
const roleBody = z.object({
  name: z.string().trim().min(1).max(40),
  level: z.number().int().min(0).max(999),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  permissions: z.array(z.enum(ALL_PERMISSIONS as [Permission, ...Permission[]])).max(ALL_PERMISSIONS.length),
});

/** ตรวจเซสชันและสิทธิ์ของคำขอ */
export function authorizer(db: Db) {
  return async function authed(req: FastifyRequest, ...perms: Permission[]): Promise<Access> {
    const token = req.cookies[SESSION_COOKIE];
    const userId = token ? await sessionUser(db, token) : null;
    const access = userId ? await loadAccess(db, userId) : null;
    if (!access) throw new ActionError(401, "กรุณาเข้าสู่ระบบ");
    await touch(db, access.userId);
    if (!perms.every((p) => can(access, p))) throw new ActionError(403, "คุณไม่มีสิทธิ์เข้าส่วนนี้");
    return access;
  };
}

export function apiRoutes(app: FastifyInstance, deps: Deps & { syncer: TeamSyncer; cloud: OpenCloud; group: GroupService; points: Points; assignments: Assignments; training: TrainingService; scoutTraining: ScoutTraining; stage: GameStage; systemCheck: NonNullable<Deps["systemCheck"]> }) {
  const { db, config, roblox, syncer, notify } = deps;
  const authed = authorizer(db);

  // คำสั่งที่สำเร็จให้ส่ง Log เข้า Discord ทันที ไม่ต้องรอ worker
  app.addHook("onResponse", async (req, reply) => {
    if (req.method !== "GET" && req.url.startsWith("/api/") && reply.statusCode < 400) void notify?.();
  });

  profileRoutes(app, deps, authed);
  regimentRoutes(app, deps, authed);
  pointsRoutes(app, deps.points, authed);
  assignmentRoutes(app, deps.assignments, authed);
  trainingRoutes(app, deps.training, authed);
  scoutTrainingRoutes(app, deps.scoutTraining, authed);
  stageRoutes(app, deps.stage, authed);
  feedRoutes(app, db, config, authed, notify);
  unitAndGameRoutes(app, db, authed, deps.processUnits ?? createUnitWorker(db, deps.cloud), deps.game ?? createGameControl(db, deps.cloud, roblox));

  async function checkTeam<T extends string | null | undefined>(team: T): Promise<T> {
    if (team) await assertTeam(db, team);
    return team;
  }

  app.get("/api/teams", async (req) => {
    await authed(req, "page.members");
    return { teams: await teamNames(db) };
  });

  app.post<{ Params: { userId: string } }>(
    "/api/members/:userId/teams",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req) => {
      const actor = await authed(req);
      const body = z.object({ team: teamName, unlocked: z.boolean() }).parse(req.body);
      const { robloxId } = await requestTeam(db, actor.userId, id.parse(req.params.userId), body.team, body.unlocked);
      await syncer.run(robloxId, body.team);
      const [job] = await db.query(
        'SELECT status, last_error AS "lastError" FROM team_unlocks WHERE roblox_id=$1 AND team_name=$2',
        [robloxId, body.team],
      );
      return { ok: true, status: job?.status, error: job?.lastError ?? null };
    },
  );

  app.get("/api/me", async (req) => {
    const access = await authed(req);
    const student = await deps.training.studentOf(access.userId);
    const [user] = await db.query(
      `SELECT u.id, u.discord_id AS "discordId", u.discord_name AS name,
              CASE WHEN u.avatar_hidden THEN NULL ELSE u.avatar END AS avatar, u.status, r.name AS rank,
              u.created_at AS "createdAt", u.in_guild AS "inGuild", u.primary_team AS "primaryTeam",
              u.rank_from_group AS "rankFromGroup"
         FROM users u LEFT JOIN ranks r ON r.id=u.rank_id WHERE u.id=$1`,
      [access.userId],
    );
    const [account] = await db.query(
      `SELECT roblox_id AS "robloxId", username, display_name AS "displayName", training_done AS "trainingDone",
              unlocked_teams AS "unlockedTeams", synced_at AS "syncedAt",
              EXISTS (SELECT 1 FROM roblox_credentials c WHERE c.user_id=roblox_accounts.user_id) AS "hasPassword"
         FROM roblox_accounts WHERE user_id=$1`,
      [access.userId],
    );
    const [pendingLink] = await db.query(
      `SELECT username, roblox_id AS "robloxId", code, expires_at AS "expiresAt"
         FROM roblox_link_codes WHERE user_id=$1 AND expires_at > now()`,
      [access.userId],
    );
    const history = await db.query(
      `SELECT l.id, l.source, l.action, l.detail, l.created_at AS "createdAt", a.discord_name AS actor, NULL AS target
         FROM audit_logs l LEFT JOIN users a ON a.id=l.actor_id
        WHERE l.target_user_id=$1 ORDER BY l.id DESC LIMIT 20`,
      [access.userId],
    );
    return {
      trainer: await deps.points.trainerInfo(access.userId),
      user,
      roles: access.roles,
      permissions: [...access.global],
      level: access.level,
      isOwner: access.isOwner,
      scoped: Object.fromEntries([...access.scoped].map(([team, perms]) => [team, [...perms]])),
      scopedLevel: Object.fromEntries([...access.scoped.keys()].map((team) => [team, levelFor(access, team)])),
      guildRequired: !!config.DISCORD_GUILD_ID,
      roblox: account ?? null,
      pendingLink: account ? null : (pendingLink ?? null),
      history,
      profile: await ownProfile(db, access.userId),
      customTeams: await customTeams(db),
      student,
    };
  });

  const limit = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };
  const syncGroupRank = (userId: number) =>
    deps.group.syncMember(userId).catch((err) => app.log.warn(`group rank sync: ${(err as Error).message}`));

  app.post("/api/me/roblox/start", limit, async (req) => {
    const me = await authed(req, "page.profile");
    const body = z.object({ username: robloxName }).parse(req.body);
    await startLink(db, roblox, me.userId, body.username);
    return { ok: true };
  });

  app.post("/api/me/password", limit, async (req) => {
    const me = await authed(req, "page.profile");
    await setFirstPassword(db, me.userId, z.object({ password: newPassword }).parse(req.body).password);
    return { ok: true };
  });

  app.post("/api/me/roblox/verify", limit, async (req) => {
    const me = await authed(req, "page.profile");
    await verifyLink(db, roblox, me.userId);
    // เชื่อมสำเร็จแล้ว ถ้าอ่านข้อมูลแมพพลาดไม่ต้องยกเลิกการเชื่อม
    try {
      await syncPlayer(db, roblox, me.userId, !!config.DISCORD_GUILD_ID);
      await syncGroupRank(me.userId);
    } catch (err) {
      if (!(err instanceof ActionError)) throw err;
      return { ok: true, warning: `เชื่อมบัญชีสำเร็จ แต่ยังตรวจการฝึกไม่ได้: ${err.message}` };
    }
    return { ok: true };
  });

  app.post("/api/me/roblox/sync", limit, async (req) => {
    const me = await authed(req, "page.profile");
    await syncPlayer(db, roblox, me.userId, !!config.DISCORD_GUILD_ID);
    await syncGroupRank(me.userId);
    await logActivity(db, me.userId, "roblox.sync");
    return { ok: true };
  });

  app.delete<{ Params: { userId: string } }>("/api/members/:userId/roblox", async (req) => {
    const actor = await authed(req);
    await unlink(db, actor.userId, id.parse(req.params.userId));
    return { ok: true };
  });

  app.get<{ Querystring: { q?: string } }>("/api/members", async (req) => {
    await authed(req, "page.members", "member.view");
    const search = z.string().max(80).default("").parse(req.query.q).replace(/[\\%_]/g, "\\$&");
    const members = await db.query(
      `SELECT u.id, u.discord_id AS "discordId", u.discord_name AS name,
              CASE WHEN u.avatar_hidden THEN NULL ELSE u.avatar END AS avatar, u.avatar_hidden AS "avatarHidden",
              COALESCE((SELECT json_object_agg(kind, floor(extract(epoch FROM updated_at)*1000)) FROM profile_images WHERE user_id=u.id), '{}') AS images,
              u.status, u.primary_team AS "primaryTeam", u.rank_from_group AS "rankFromGroup", r.name AS rank, u.rank_id AS "rankId", u.in_guild AS "inGuild",
              rb.username AS "robloxName", rb.training_done AS "trainingDone",
              COALESCE(rb.unlocked_teams, '[]') AS "unlockedTeams",
              COALESCE((SELECT json_agg(json_build_object('team',tu.team_name,'unlocked',tu.unlocked,'status',tu.status,'error',tu.last_error))
                          FROM team_unlocks tu WHERE tu.roblox_id=rb.roblox_id), '[]') AS "teamJobs",
              COALESCE((SELECT json_agg(json_build_object('id',ro.id,'key',ro.key,'name',ro.name,'level',ro.level,'color',ro.color,'teamScope',ur.team_scope)
                                        ORDER BY ro.level DESC)
                          FROM user_roles ur JOIN roles ro ON ro.id=ur.role_id
                         WHERE ur.user_id=u.id), '[]') AS roles
         FROM users u LEFT JOIN ranks r ON r.id=u.rank_id
         LEFT JOIN roblox_accounts rb ON rb.user_id=u.id
        WHERE $1 = '' OR u.discord_name ILIKE '%' || $1 || '%' OR u.discord_id = $1 OR rb.username ILIKE '%' || $1 || '%'
        ORDER BY (u.status='pending') DESC, u.last_login_at DESC
        LIMIT 100`,
      [search],
    );
    return { members };
  });

  app.get("/api/roles", async (req) => {
    await authed(req, "page.members");
    const roles = await db.query(
      `SELECT r.id, r.key, r.name, r.level, r.color,
              COALESCE(json_agg(p.key ORDER BY p.key) FILTER (WHERE p.key IS NOT NULL), '[]') AS permissions
         FROM roles r
         LEFT JOIN role_permissions rp ON rp.role_id=r.id
         LEFT JOIN permissions p ON p.key=rp.permission_key
        GROUP BY r.id ORDER BY r.level DESC, r.id`,
    );
    return { roles };
  });

  app.post<{ Params: { userId: string } }>("/api/members/:userId/roles", async (req) => {
    const actor = await authed(req);
    const body = z.object({ roleId: id, team: teamName.optional() }).parse(req.body);
    await checkTeam(body.team);
    await assignRole(db, actor.userId, id.parse(req.params.userId), body.roleId, "web", body.team);
    return { ok: true };
  });

  app.delete<{ Params: { userId: string; roleId: string } }>("/api/members/:userId/roles/:roleId", async (req) => {
    const actor = await authed(req);
    const { team } = z.object({ team: teamName.optional() }).parse(req.query);
    await removeRole(db, actor.userId, id.parse(req.params.userId), id.parse(req.params.roleId), "web", team);
    return { ok: true };
  });

  app.patch<{ Params: { userId: string } }>("/api/members/:userId/status", async (req) => {
    const actor = await authed(req);
    const body = z.object({ status: z.enum(["active", "suspended"]) }).parse(req.body);
    await setStatus(db, actor.userId, id.parse(req.params.userId), body.status);
    return { ok: true };
  });

  app.get("/api/permissions", async (req) => {
    await authed(req, "page.members");
    return { permissions: Object.entries(PERMISSIONS).map(([key, [label, category]]) => ({ key, label, category })) };
  });

  app.post("/api/roles", async (req) => {
    const actor = await authed(req);
    return { ok: true, id: await createRole(db, actor.userId, roleBody.parse(req.body)) };
  });

  app.put<{ Params: { roleId: string } }>("/api/roles/:roleId", async (req) => {
    const actor = await authed(req);
    await updateRole(db, actor.userId, id.parse(req.params.roleId), roleBody.parse(req.body));
    return { ok: true };
  });

  app.delete<{ Params: { roleId: string } }>("/api/roles/:roleId", async (req) => {
    const actor = await authed(req);
    await deleteRole(db, actor.userId, id.parse(req.params.roleId));
    return { ok: true };
  });

  app.get("/api/ranks", async (req) => {
    await authed(req, "page.members");
    return { ranks: await db.query("SELECT id,name FROM ranks ORDER BY sort_order") };
  });

  app.patch<{ Params: { userId: string } }>("/api/members/:userId/rank", async (req) => {
    const actor = await authed(req);
    const body = z.object({ rankId: id, reason: z.string().trim().max(200).default("") }).parse(req.body);
    await changeRank(db, actor.userId, id.parse(req.params.userId), body.rankId, body.reason);
    return { ok: true };
  });

  // ---------- ยศในกลุ่ม Roblox ----------
  const groupLimit = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  app.get("/api/group", async (req) => {
    await authed(req, "page.members");
    return deps.group.roles();
  });

  app.post("/api/group/refresh", { config: { rateLimit: { max: 3, timeWindow: "1 minute" } } }, async (req) => {
    const actor = await authed(req);
    return deps.group.refresh(actor.userId);
  });

  app.post("/api/admin/sync-rank1", { config: { rateLimit: { max: 6, timeWindow: "1 minute" } } }, async (req) => {
    const actor = await authed(req);
    return deps.group.syncRank1(actor.userId);
  });

  app.get<{ Params: { userId: string } }>("/api/members/:userId/group", groupLimit, async (req) => {
    const actor = await authed(req);
    return deps.group.memberRoles(actor.userId, id.parse(req.params.userId));
  });

  app.put<{ Params: { userId: string } }>("/api/members/:userId/group-rank", groupLimit, async (req) => {
    const actor = await authed(req);
    const body = z.object({ roleId: z.string().regex(/^\d{1,20}$/) }).parse(req.body);
    return deps.group.changeRank(actor.userId, id.parse(req.params.userId), body.roleId);
  });

  // ตรวจว่าเป็นเจ้าของเว็บใน systemCheck (POST เพราะส่ง ping เข้าเกม)
  app.post("/api/system-check", { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } }, async (req) => {
    const me = await authed(req);
    return deps.systemCheck(me.userId);
  });

  app.get("/api/overview", async (req) => {
    await authed(req, "page.admin");
    const [counts] = await db.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE status='active')::int AS active,
              count(*) FILTER (WHERE status='pending')::int AS pending,
              count(*) FILTER (WHERE status='suspended')::int AS suspended,
              (SELECT count(*)::int FROM roblox_accounts) AS linked,
              (SELECT count(*)::int FROM roblox_accounts WHERE training_done) AS trained,
              (SELECT count(*)::int FROM team_unlocks WHERE status='pending') AS "syncPending",
              (SELECT count(*)::int FROM team_unlocks WHERE status='failed') AS "syncFailed"
         FROM users`,
    );
    const teams = await db.query(
      `SELECT team, count(*)::int AS count
         FROM roblox_accounts, jsonb_array_elements_text(unlocked_teams) AS team
        GROUP BY team ORDER BY count DESC, team`,
    );
    const ranks = await db.query(
      `SELECT r.name, count(u.id)::int AS count FROM ranks r JOIN users u ON u.rank_id=r.id
        GROUP BY r.id ORDER BY r.sort_order DESC`,
    );
    return { counts, teams, ranks };
  });

  // ---------- ประกาศ / ศูนย์ข้อมูล / ทำเนียบ ----------
  // อ่านได้ทุกคนที่ล็อกอินและไม่ถูกระงับ (รวมคนรอเปิดใช้งาน เพื่อให้ทหารใหม่อ่านคู่มือได้)
  app.get<{ Querystring: { team?: string } }>("/api/announcements", async (req) => {
    const team = await checkTeam(teamName.optional().parse(req.query.team));
    // ประกาศประจำกรมเปิดให้เฉพาะคนที่ดูทำเนียบได้ (สมาชิกที่เปิดใช้งานแล้ว)
    await authed(req, team ? "page.roster" : "page.profile");
    return { announcements: await listAnnouncements(db, team ?? null) };
  });

  app.post("/api/announcements", async (req) => {
    const actor = await authed(req);
    const body = announcementBody.parse(req.body);
    await checkTeam(body.team);
    return { ok: true, id: await saveAnnouncement(db, actor.userId, null, body) };
  });

  app.put<{ Params: { id: string } }>("/api/announcements/:id", async (req) => {
    const actor = await authed(req);
    const body = announcementBody.parse(req.body);
    await checkTeam(body.team);
    await saveAnnouncement(db, actor.userId, id.parse(req.params.id), body);
    return { ok: true };
  });

  app.delete<{ Params: { id: string } }>("/api/announcements/:id", async (req) => {
    const actor = await authed(req);
    await deleteAnnouncement(db, actor.userId, id.parse(req.params.id));
    return { ok: true };
  });

  app.get("/api/handbook", async (req) => {
    await authed(req, "page.profile");
    return {
      ranks: await db.query('SELECT id, name, sort_order AS "order", tier FROM ranks ORDER BY sort_order DESC'),
      // ให้ทุกคนดูได้ว่าบทบาทไหนทำอะไรได้ (ไม่บอกว่าใครถือบทบาทไหน)
      roles: await db.query(
        `SELECT r.id, r.key, r.name, r.level, r.color,
                COALESCE(json_agg(rp.permission_key) FILTER (WHERE rp.permission_key IS NOT NULL), '[]') AS permissions
           FROM roles r LEFT JOIN role_permissions rp ON rp.role_id=r.id
          GROUP BY r.id ORDER BY r.level DESC, r.id`,
      ),
    };
  });

  app.get("/api/roster", async (req) => {
    await authed(req, "page.roster");
    return { roster: await listRoster(db) };
  });

  app.get("/api/logs", async (req) => {
    await authed(req, "page.logs", "log.view");
    const logs = await db.query(
      `SELECT l.id, l.source, l.action, l.detail, l.created_at AS "createdAt",
              a.discord_name AS actor, t.discord_name AS target
         FROM audit_logs l
         LEFT JOIN users a ON a.id=l.actor_id
         LEFT JOIN users t ON t.id=l.target_user_id
        ORDER BY l.id DESC LIMIT 200`,
    );
    return { logs };
  });
}
