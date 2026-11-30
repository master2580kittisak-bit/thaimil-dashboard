import type { Db, Queryable } from "../db/index.js";
import { can, loadAccess, outranks } from "./access.js";
import { ActionError } from "./errors.js";

export const RETENTION_DAYS = 90;

/** บันทึกกิจกรรมทั่วไป ไม่เก็บ IP หรือข้อมูลเครื่อง */
export async function logActivity(
  q: Queryable,
  userId: number,
  type: string,
  detail: object = {},
  source: "web" | "bot" = "web",
): Promise<void> {
  await q.query("INSERT INTO activity_events (user_id,type,source,detail) VALUES ($1,$2,$3,$4)", [
    userId,
    type,
    source,
    JSON.stringify(detail),
  ]);
}

export const pruneActivity = (q: Queryable) =>
  q.query("DELETE FROM activity_events WHERE created_at < now() - make_interval(days => $1)", [RETENTION_DAYS]);

/** อัปเดตเวลาใช้งานล่าสุด ไม่เกินทุก 5 นาที */
export const touch = (q: Queryable, userId: number) =>
  q.query(
    "UPDATE users SET last_seen_at=now() WHERE id=$1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '5 minutes')",
    [userId],
  );

export async function memberActivity(db: Db, actorId: number, targetId: number) {
  const actor = await loadAccess(db, actorId);
  const target = await loadAccess(db, targetId);
  if (!actor || !can(actor, "member.activity") || !can(actor, "member.view"))
    throw new ActionError(403, "คุณไม่มีสิทธิ์ดูความเคลื่อนไหว");
  if (!target) throw new ActionError(404, "ไม่พบสมาชิก");
  if (actorId !== targetId && !outranks(actor, target)) throw new ActionError(403, "ดูได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");

  const [summary] = await db.query(
    `SELECT last_login_at AS "lastLogin", last_seen_at AS "lastSeen", created_at AS "joined",
            (SELECT count(*)::int FROM activity_events WHERE user_id=$1 AND type='auth.login' AND created_at > now() - interval '30 days') AS "logins30d",
            (SELECT count(*)::int FROM activity_events WHERE user_id=$1 AND type='bot.command' AND created_at > now() - interval '30 days') AS "botCommands30d"
       FROM users WHERE id=$1`,
    [targetId],
  );
  // รวมสิ่งที่คนนี้ทำ และสิ่งที่เกิดกับคนนี้
  const events = await db.query(
    `SELECT * FROM (
       SELECT 'a' || l.id AS id, l.action, l.source, l.detail, l.created_at AS "createdAt",
              a.discord_name AS actor, t.discord_name AS target
         FROM audit_logs l
         LEFT JOIN users a ON a.id=l.actor_id
         LEFT JOIN users t ON t.id=l.target_user_id
        WHERE l.actor_id=$1 OR l.target_user_id=$1
       UNION ALL
       SELECT 'e' || e.id, e.type, e.source, e.detail, e.created_at, u.discord_name, NULL
         FROM activity_events e JOIN users u ON u.id=e.user_id
        WHERE e.user_id=$1
     ) x ORDER BY "createdAt" DESC LIMIT 300`,
    [targetId],
  );
  return { summary, events };
}
