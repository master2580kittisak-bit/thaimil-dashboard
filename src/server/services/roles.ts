import type { Db, Queryable } from "../db/index.js";
import { can, loadAccess, type Access } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import { PERMISSIONS, type Permission } from "./permissions.js";

export interface RoleInput {
  name: string;
  level: number;
  color: string;
  permissions: Permission[];
}

const deny = (message: string) => new ActionError(403, message);

async function manager(q: Queryable, actorId: number): Promise<Access> {
  await q.query("SELECT id FROM roles WHERE key='owner' FOR UPDATE");
  const actor = await loadAccess(q, actorId);
  if (!actor || !can(actor, "role.manage")) throw deny("คุณไม่มีสิทธิ์จัดการบทบาท");
  return actor;
}

async function editable(q: Queryable, actor: Access, roleId: number) {
  const [role] = await q.query<{ id: number; key: string | null; name: string; level: number }>(
    "SELECT id,key,name,level FROM roles WHERE id=$1",
    [roleId],
  );
  if (!role) throw new ActionError(404, "ไม่พบบทบาท");
  // owner ได้ทุกสิทธิ์เสมอ, member แจกให้ทุกคนอัตโนมัติ: ล็อกไว้ไม่ให้แก้
  if (role.key === "owner" || role.key === "member") throw deny("บทบาทระบบนี้แก้ไขไม่ได้");
  if (role.level >= actor.level) throw deny("จัดการได้เฉพาะบทบาทที่ต่ำกว่าตัวเอง");
  const rows = await q.query<{ permission_key: Permission }>(
    "SELECT permission_key FROM role_permissions WHERE role_id=$1",
    [roleId],
  );
  return { ...role, permissions: rows.map((r) => r.permission_key) };
}

/** เพิ่มหรือถอดได้เฉพาะสิทธิ์ที่ตัวเองมี */
function requireHeld(actor: Access, changed: Permission[]) {
  if (actor.isOwner) return;
  const missing = changed.filter((p) => !actor.global.has(p));
  if (missing.length) throw deny(`คุณไม่มีสิทธิ์ "${PERMISSIONS[missing[0]!][0]}" จึงเพิ่มหรือถอดไม่ได้`);
}

function requireBelow(actor: Access, level: number) {
  if (level >= actor.level) throw deny("ลำดับของบทบาทต้องต่ำกว่าของคุณ");
}

async function uniqueName(q: Queryable, name: string, exceptId = 0) {
  if ((await q.query("SELECT 1 FROM roles WHERE name=$1 AND id<>$2", [name, exceptId])).length)
    throw new ActionError(409, "มีบทบาทชื่อนี้แล้ว");
}

async function writePermissions(q: Queryable, roleId: number, permissions: Permission[]) {
  await q.query("DELETE FROM role_permissions WHERE role_id=$1", [roleId]);
  for (const p of new Set(permissions))
    await q.query("INSERT INTO role_permissions (role_id,permission_key) VALUES ($1,$2)", [roleId, p]);
}

export function createRole(db: Db, actorId: number, input: RoleInput): Promise<number> {
  return db.tx(async (q) => {
    const actor = await manager(q, actorId);
    requireBelow(actor, input.level);
    requireHeld(actor, input.permissions);
    await uniqueName(q, input.name);
    const [row] = await q.query<{ id: number }>("INSERT INTO roles (name,level,color) VALUES ($1,$2,$3) RETURNING id", [
      input.name,
      input.level,
      input.color,
    ]);
    await writePermissions(q, row!.id, input.permissions);
    await audit(q, { actorId, source: "web", action: "role.create", detail: { role: input.name } });
    return row!.id;
  });
}

export function updateRole(db: Db, actorId: number, roleId: number, input: RoleInput) {
  return db.tx(async (q) => {
    const actor = await manager(q, actorId);
    const role = await editable(q, actor, roleId);
    // บทบาทระบบ (บอร์ดบริหาร) เปลี่ยนได้แค่สีและสิทธิ์
    const name = role.key ? role.name : input.name;
    const level = role.key ? role.level : input.level;
    requireBelow(actor, level);
    const next = new Set(input.permissions);
    const prev = new Set(role.permissions);
    requireHeld(actor, [...[...next].filter((p) => !prev.has(p)), ...role.permissions.filter((p) => !next.has(p))]);
    await uniqueName(q, name, roleId);
    await q.query("UPDATE roles SET name=$2, level=$3, color=$4 WHERE id=$1", [roleId, name, level, input.color]);
    await writePermissions(q, roleId, input.permissions);
    await audit(q, { actorId, source: "web", action: "role.update", detail: { role: name } });
  });
}

export function deleteRole(db: Db, actorId: number, roleId: number) {
  return db.tx(async (q) => {
    const actor = await manager(q, actorId);
    const role = await editable(q, actor, roleId);
    if (role.key) throw deny("บทบาทระบบลบไม่ได้");
    requireHeld(actor, role.permissions);
    await q.query("DELETE FROM roles WHERE id=$1", [roleId]);
    await audit(q, { actorId, source: "web", action: "role.delete", detail: { role: role.name } });
  });
}
