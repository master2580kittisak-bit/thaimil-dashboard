import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { can, loadAccess, type Access } from "../services/access.js";
import { sessionUser } from "../services/auth.js";
import { startLink, syncPlayer, unlink, verifyLink } from "../services/linking.js";
import { ActionError, assignRole, removeRole, setStatus } from "../services/members.js";
import type { Permission } from "../services/permissions.js";
import { requestTeam, type TeamSyncer } from "../services/teamSync.js";
import { TEAMS } from "../services/teams.js";
import { SESSION_COOKIE } from "./auth.js";

const id = z.coerce.number().int().positive().max(2_147_483_647);

export function apiRoutes(app: FastifyInstance, { db, roblox, syncer, notify }: Deps & { syncer: TeamSyncer }) {
  async function authed(req: FastifyRequest, ...perms: Permission[]): Promise<Access> {
    const token = req.cookies[SESSION_COOKIE];
    const userId = token ? await sessionUser(db, token) : null;
    const access = userId ? await loadAccess(db, userId) : null;
    if (!access) throw new ActionError(401, "กรุณาเข้าสู่ระบบ");
    if (!perms.every((p) => can(access, p))) throw new ActionError(403, "คุณไม่มีสิทธิ์เข้าส่วนนี้");
    return access;
  }

  // คำสั่งที่สำเร็จให้ส่ง Log เข้า Discord ทันที ไม่ต้องรอ worker
  app.addHook("onResponse", async (req, reply) => {
    if (req.method !== "GET" && req.url.startsWith("/api/") && reply.statusCode < 400) void notify?.();
  });

  app.get("/api/teams", async (req) => {
    await authed(req, "page.members");
    return { teams: TEAMS };
  });

  app.post<{ Params: { userId: string } }>(
    "/api/members/:userId/teams",
    { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } },
    async (req) => {
      const actor = await authed(req);
      const body = z.object({ team: z.enum(TEAMS), unlocked: z.boolean() }).parse(req.body);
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
    const [user] = await db.query(
      `SELECT u.id, u.discord_id AS "discordId", u.discord_name AS name, u.avatar, u.status, r.name AS rank,
              u.created_at AS "createdAt"
         FROM users u LEFT JOIN ranks r ON r.id=u.rank_id WHERE u.id=$1`,
      [access.userId],
    );
    const [account] = await db.query(
      `SELECT roblox_id AS "robloxId", username, display_name AS "displayName", training_done AS "trainingDone",
              unlocked_teams AS "unlockedTeams", synced_at AS "syncedAt"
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
      user,
      roles: access.roles,
      permissions: [...access.global],
      level: access.level,
      isOwner: access.isOwner,
      roblox: account ?? null,
      pendingLink: account ? null : (pendingLink ?? null),
      history,
    };
  });

  const limit = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.post("/api/me/roblox/start", limit, async (req) => {
    const me = await authed(req, "page.profile");
    const body = z.object({ username: z.string().trim().regex(/^[A-Za-z0-9_]{3,20}$/) }).parse(req.body);
    await startLink(db, roblox, me.userId, body.username);
    return { ok: true };
  });

  app.post("/api/me/roblox/verify", limit, async (req) => {
    const me = await authed(req, "page.profile");
    await verifyLink(db, roblox, me.userId);
    // เชื่อมสำเร็จแล้ว ถ้าอ่านข้อมูลแมพพลาดไม่ต้องยกเลิกการเชื่อม
    try {
      await syncPlayer(db, roblox, me.userId);
    } catch (err) {
      if (!(err instanceof ActionError)) throw err;
      return { ok: true, warning: `เชื่อมบัญชีสำเร็จ แต่ยังตรวจการฝึกไม่ได้: ${err.message}` };
    }
    return { ok: true };
  });

  app.post("/api/me/roblox/sync", limit, async (req) => {
    const me = await authed(req, "page.profile");
    await syncPlayer(db, roblox, me.userId);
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
      `SELECT u.id, u.discord_id AS "discordId", u.discord_name AS name, u.avatar, u.status, r.name AS rank,
              rb.username AS "robloxName", rb.training_done AS "trainingDone",
              COALESCE(rb.unlocked_teams, '[]') AS "unlockedTeams",
              COALESCE((SELECT json_agg(json_build_object('team',tu.team_name,'unlocked',tu.unlocked,'status',tu.status,'error',tu.last_error))
                          FROM team_unlocks tu WHERE tu.roblox_id=rb.roblox_id), '[]') AS "teamJobs",
              COALESCE((SELECT json_agg(json_build_object('id',ro.id,'key',ro.key,'name',ro.name,'level',ro.level,'color',ro.color)
                                        ORDER BY ro.level DESC)
                          FROM user_roles ur JOIN roles ro ON ro.id=ur.role_id
                         WHERE ur.user_id=u.id AND ur.team_scope=''), '[]') AS roles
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
              COALESCE(json_agg(p.label ORDER BY p.key) FILTER (WHERE p.key IS NOT NULL), '[]') AS permissions
         FROM roles r
         LEFT JOIN role_permissions rp ON rp.role_id=r.id
         LEFT JOIN permissions p ON p.key=rp.permission_key
        GROUP BY r.id ORDER BY r.level DESC, r.id`,
    );
    return { roles };
  });

  app.post<{ Params: { userId: string } }>("/api/members/:userId/roles", async (req) => {
    const actor = await authed(req);
    const body = z.object({ roleId: id }).parse(req.body);
    await assignRole(db, actor.userId, id.parse(req.params.userId), body.roleId);
    return { ok: true };
  });

  app.delete<{ Params: { userId: string; roleId: string } }>("/api/members/:userId/roles/:roleId", async (req) => {
    const actor = await authed(req);
    await removeRole(db, actor.userId, id.parse(req.params.userId), id.parse(req.params.roleId));
    return { ok: true };
  });

  app.patch<{ Params: { userId: string } }>("/api/members/:userId/status", async (req) => {
    const actor = await authed(req);
    const body = z.object({ status: z.enum(["active", "suspended"]) }).parse(req.body);
    await setStatus(db, actor.userId, id.parse(req.params.userId), body.status);
    return { ok: true };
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
