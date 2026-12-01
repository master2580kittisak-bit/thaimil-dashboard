/** ประกาศ/สาระ และทำเนียบกำลังพล */
import type { Db, Queryable } from "../db/index.js";
import { can, loadAccess } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";

export const CATEGORIES = ["news", "event", "knowledge"] as const;

export interface AnnouncementInput {
  title: string;
  body: string;
  category: (typeof CATEGORIES)[number];
  pinned: boolean;
  eventAt: string | null;
  /** null = ประกาศรวม */
  team: string | null;
}

/** ต้องมีสิทธิ์กับทุกที่ที่เกี่ยวข้อง (ประกาศเดิมอยู่ที่ไหน และจะไปอยู่ที่ไหน) */
async function requireManager(q: Queryable, actorId: number, teams: (string | null)[]) {
  const actor = await loadAccess(q, actorId);
  const ok = (team: string | null) =>
    !!actor && (can(actor, "announcement.manage") || (!!team && can(actor, "regiment.announce", team)));
  if (!teams.every(ok)) throw new ActionError(403, "คุณไม่มีสิทธิ์จัดการประกาศนี้");
}

async function existing(q: Queryable, id: number) {
  const [row] = await q.query<{ team: string | null; title: string }>("SELECT team, title FROM announcements WHERE id=$1", [id]);
  return row;
}

const missing = () => new ActionError(404, "ไม่พบประกาศ");

export const listAnnouncements = (db: Db, team: string | null = null) =>
  db.query(
    `SELECT a.id, a.title, a.body, a.category, a.pinned, a.event_at AS "eventAt", a.created_at AS "createdAt",
            a.updated_at AS "updatedAt", u.discord_name AS author, a.team
       FROM announcements a LEFT JOIN users u ON u.id=a.author_id
      WHERE a.team IS NOT DISTINCT FROM $1
      ORDER BY a.pinned DESC, a.created_at DESC, a.id DESC LIMIT 200`,
    [team],
  );

/** id = null คือสร้างใหม่ */
export function saveAnnouncement(db: Db, actorId: number, id: number | null, input: AnnouncementInput): Promise<number> {
  return db.tx(async (q) => {
    const old = id === null ? undefined : await existing(q, id);
    await requireManager(q, actorId, old ? [old.team, input.team] : [input.team]);
    if (input.team && input.category === "knowledge") throw new ActionError(400, "ประกาศประจำกรมใช้ประเภทข่าวสารหรือกิจกรรม");
    const values = [input.title, input.body, input.category, input.pinned, input.eventAt, input.team];
    const [row] =
      id === null
        ? await q.query<{ id: number }>(
            "INSERT INTO announcements (title,body,category,pinned,event_at,team,author_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id",
            [...values, actorId],
          )
        : await q.query<{ id: number }>(
            `UPDATE announcements SET title=$1, body=$2, category=$3, pinned=$4, event_at=$5, team=$6, updated_at=now()
              WHERE id=$7 RETURNING id`,
            [...values, id],
          );
    if (!row) throw missing();
    await audit(q, {
      actorId,
      source: "web",
      action: id === null ? "announcement.create" : "announcement.update",
      detail: { title: input.title, ...(input.team && { team: input.team }) },
    });
    return row.id;
  });
}

export function deleteAnnouncement(db: Db, actorId: number, id: number) {
  return db.tx(async (q) => {
    const row = await existing(q, id);
    await requireManager(q, actorId, [row?.team ?? null]);
    if (!row) throw missing();
    await q.query("DELETE FROM announcements WHERE id=$1", [id]);
    await audit(q, {
      actorId,
      source: "web",
      action: "announcement.delete",
      detail: { title: row.title, ...(row.team && { team: row.team }) },
    });
  });
}

/**
 * ทำเนียบกำลังพล: เฉพาะสมาชิกที่ใช้งานได้ เรียงยศสูงไปต่ำ
 * ส่งเฉพาะข้อมูลที่เปิดให้ดูกันได้ (ไม่มีสถานะ ประวัติ หรือข้อมูลหลังบ้าน)
 */
export function listRoster(db: Db) {
  return db.query(
    `SELECT u.id, u.discord_name AS name,
            CASE WHEN u.avatar IS NULL OR u.avatar_hidden THEN NULL
                 ELSE 'https://cdn.discordapp.com/avatars/' || u.discord_id || '/' || u.avatar || '.png?size=128' END AS "avatarUrl",
            r.name AS rank, COALESCE(r.sort_order, 0) AS "rankOrder", COALESCE(r.tier, 'private') AS "rankTier",
            COALESCE(ps.frame,'none') AS frame, COALESCE(ps.effect,'none') AS effect,
            COALESCE(ps.layout, '["cover","roblox","teams","history"]') AS layout,
            COALESCE((SELECT json_object_agg(kind, floor(extract(epoch FROM updated_at)*1000)) FROM profile_images WHERE user_id=u.id), '{}') AS images,
            rb.username AS "robloxName", rb.roblox_id AS "robloxId", rb.training_done AS "trainingDone",
            COALESCE(rb.unlocked_teams, '[]') AS "unlockedTeams", u.primary_team AS "primaryTeam",
              (SELECT c.name FROM training_applications a JOIN trainings t ON t.id=a.training_id JOIN courses c ON c.id=t.course_id
                WHERE a.user_id=u.id AND a.status='applied' AND a.is_student AND a.attendance IS NULL AND t.status='open' AND t.ends_at > now() - interval '1 day'
                ORDER BY t.starts_at LIMIT 1) AS student,
            COALESCE((SELECT json_agg(json_build_object('id',ro.id,'key',ro.key,'name',ro.name,'level',ro.level,'color',ro.color,'teamScope',ur.team_scope)
                                      ORDER BY ro.level DESC)
                        FROM user_roles ur JOIN roles ro ON ro.id=ur.role_id
                       WHERE ur.user_id=u.id), '[]') AS roles
       FROM users u
       LEFT JOIN ranks r ON r.id=u.rank_id
       LEFT JOIN roblox_accounts rb ON rb.user_id=u.id
       LEFT JOIN profile_settings ps ON ps.user_id=u.id
      WHERE u.status='active'
      ORDER BY "rankOrder" DESC,
               (SELECT COALESCE(max(ro.level), 0) FROM user_roles ur JOIN roles ro ON ro.id=ur.role_id WHERE ur.user_id=u.id) DESC,
               u.discord_name
      LIMIT 1000`,
  );
}
