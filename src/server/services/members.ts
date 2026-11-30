import type { Db, Queryable } from "../db/index.js";
import { can, loadAccess, outranks, type Access, type Status } from "./access.js";
import { audit, type Source } from "./audit.js";
import type { Permission } from "./permissions.js";

/** ใช้ร่วมกันทั้งเว็บและบอท (เฟส 5): ตรวจสิทธิ์ + ทำงาน + บันทึก Log ใน transaction เดียว */
export class ActionError extends Error {
  constructor(public statusCode: number, message: string) {
    super(message);
  }
}

const deny = (message: string) => new ActionError(403, message);

async function context(q: Queryable, actorId: number, targetId: number) {
  // ล็อกแถวบทบาท owner ให้คำสั่งเปลี่ยนสิทธิ์ทำงานทีละคำสั่ง (กันถอด Owner คนสุดท้ายพร้อมกัน)
  await q.query("SELECT id FROM roles WHERE key='owner' FOR UPDATE");
  const actor = await loadAccess(q, actorId);
  const target = await loadAccess(q, targetId);
  if (!actor) throw deny("ไม่พบผู้สั่งงาน");
  if (!target) throw new ActionError(404, "ไม่พบสมาชิก");
  return { actor, target };
}

function requirePerm(actor: Access, perm: Permission) {
  if (!can(actor, perm)) throw deny("คุณไม่มีสิทธิ์ทำคำสั่งนี้");
}

function requireOutranks(actor: Access, target: Access) {
  if (!outranks(actor, target)) throw deny("จัดการได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");
}

async function activeOwnerCount(q: Queryable): Promise<number> {
  const [row] = await q.query<{ n: number }>(
    `SELECT count(DISTINCT u.id)::int AS n FROM users u
       JOIN user_roles ur ON ur.user_id=u.id AND ur.team_scope=''
       JOIN roles r ON r.id=ur.role_id AND r.key='owner'
      WHERE u.status='active'`,
  );
  return row!.n;
}

async function assignableRole(q: Queryable, actor: Access, roleId: number) {
  const [role] = await q.query<{ id: number; key: string | null; name: string; level: number }>(
    "SELECT id,key,name,level FROM roles WHERE id=$1",
    [roleId],
  );
  if (!role) throw new ActionError(404, "ไม่พบบทบาท");
  if (!actor.isOwner) {
    if (role.level >= actor.level) throw deny("มอบ/ถอดได้เฉพาะบทบาทที่ต่ำกว่าตัวเอง");
    const perms = await q.query<{ permission_key: Permission }>(
      "SELECT permission_key FROM role_permissions WHERE role_id=$1",
      [roleId],
    );
    if (perms.some((p) => !actor.global.has(p.permission_key))) throw deny("บทบาทนี้มีสิทธิ์ที่คุณไม่มี");
  }
  return role;
}

export function assignRole(db: Db, actorId: number, targetId: number, roleId: number, source: Source = "web") {
  return db.tx(async (q) => {
    const { actor, target } = await context(q, actorId, targetId);
    requirePerm(actor, "role.assign");
    requireOutranks(actor, target);
    const role = await assignableRole(q, actor, roleId);
    if (role.key === "owner" && target.status !== "active")
      throw new ActionError(409, "ต้องเปิดใช้งานสมาชิกก่อนตั้งเป็นเจ้าของเว็บ");
    const added = await q.query(
      `INSERT INTO user_roles (user_id,role_id,granted_by) VALUES ($1,$2,$3)
       ON CONFLICT DO NOTHING RETURNING 1`,
      [targetId, roleId, actorId],
    );
    if (added.length) await audit(q, { actorId, source, action: "role.assign", targetId, detail: { role: role.name } });
  });
}

export function removeRole(db: Db, actorId: number, targetId: number, roleId: number, source: Source = "web") {
  return db.tx(async (q) => {
    const { actor, target } = await context(q, actorId, targetId);
    requirePerm(actor, "role.assign");
    requireOutranks(actor, target);
    const role = await assignableRole(q, actor, roleId);
    if (role.key === "member") throw new ActionError(409, "บทบาทสมาชิกถอดไม่ได้");
    if (role.key === "owner" && target.isOwner && (await activeOwnerCount(q)) <= 1)
      throw new ActionError(409, "ต้องมีเจ้าของเว็บอย่างน้อย 1 คน");
    const removed = await q.query(
      "DELETE FROM user_roles WHERE user_id=$1 AND role_id=$2 AND team_scope='' RETURNING 1",
      [targetId, roleId],
    );
    if (removed.length) await audit(q, { actorId, source, action: "role.remove", targetId, detail: { role: role.name } });
  });
}

export function setStatus(
  db: Db,
  actorId: number,
  targetId: number,
  status: Exclude<Status, "pending">,
  source: Source = "web",
) {
  return db.tx(async (q) => {
    const { actor, target } = await context(q, actorId, targetId);
    requirePerm(actor, status === "active" ? "member.activate" : "member.suspend");
    if (actorId === targetId) throw deny("เปลี่ยนสถานะตัวเองไม่ได้");
    requireOutranks(actor, target);
    // ปลดระงับต้องมีสิทธิ์ระงับด้วย ไม่งั้นคนที่มีแค่สิทธิ์เปิดใช้งานจะปลดแบนได้
    if (target.status === "suspended") requirePerm(actor, "member.suspend");
    if (target.status === status) return;
    await q.query("UPDATE users SET status=$2 WHERE id=$1", [targetId, status]);
    // ตรวจหลังแก้: ถ้าไม่เหลือ Owner ที่ใช้งานได้ ให้ยกเลิกทั้ง transaction
    if ((await activeOwnerCount(q)) < 1) throw new ActionError(409, "ต้องมีเจ้าของเว็บอย่างน้อย 1 คน");
    await audit(q, { actorId, source, action: "member.status", targetId, detail: { from: target.status, to: status } });
  });
}
