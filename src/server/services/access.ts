import type { Queryable } from "../db/index.js";
import { ALL_PERMISSIONS, OWNER_LEVEL, type Permission } from "./permissions.js";

/** บัญชี Roblox ของเจ้าของแมพ (Fem_2020) */
export const MAP_OWNER_ROBLOX_ID = "2022038637";

export type Status = "pending" | "active" | "suspended";

export interface RoleRef {
  id: number;
  key: string | null;
  name: string;
  level: number;
  color: string;
  teamScope: string;
}

export interface Access {
  userId: number;
  status: Status;
  level: number;
  isOwner: boolean;
  /** เจ้าของแมพ (บัญชี Roblox ที่ยืนยันแล้ว) ได้สิทธิ์เท่าเจ้าของเว็บ */
  isMapOwner: boolean;
  /** เจ้าของ หรือบอร์ดบริหาร: เปิดส่วนที่เคยเป็นของเจ้าของเว็บได้ */
  isExecutive: boolean;
  roles: RoleRef[];
  /** สิทธิ์ที่ใช้ได้ทุกสังกัด */
  global: Set<Permission>;
  /** สิทธิ์ที่ใช้ได้เฉพาะสังกัด: ชื่อสังกัด -> สิทธิ์ */
  scoped: Map<string, Set<Permission>>;
}

// บทบาทจำกัดสังกัด (เช่น เจ้ากรม): เปิดหน้าสมาชิกดูได้ และคำสั่งในรายการ TEAM_PERMS มีผลเฉพาะกรมตัวเอง สิทธิ์อื่นไม่มีผล
const VIEW_WHEN_SCOPED: ReadonlySet<Permission> = new Set<Permission>(["page.members", "member.view"]);
export const TEAM_PERMS: ReadonlySet<Permission> = new Set<Permission>([
  "team.unlock",
  "team.lock",
  "rank.change",
  "regiment.assign",
  "regiment.announce",
]);

export async function loadAccess(q: Queryable, userId: number): Promise<Access | null> {
  const [user] = await q.query<{ status: Status }>("SELECT status FROM users WHERE id=$1", [userId]);
  if (!user) return null;

  const rows = await q.query<RoleRef & { perm: Permission | null }>(
    `SELECT r.id, r.key, r.name, r.level, r.color, ur.team_scope AS "teamScope", rp.permission_key AS perm
       FROM user_roles ur
       JOIN roles r ON r.id = ur.role_id
       LEFT JOIN role_permissions rp ON rp.role_id = r.id
      WHERE ur.user_id = $1
      ORDER BY r.level DESC, r.id`,
    [userId],
  );

  const roles = new Map<string, RoleRef>();
  const global = new Set<Permission>();
  const scoped = new Map<string, Set<Permission>>();
  for (const { perm, ...role } of rows) {
    roles.set(`${role.id}:${role.teamScope}`, role);
    if (!perm) continue;
    if (role.teamScope === "") {
      global.add(perm);
    } else if (VIEW_WHEN_SCOPED.has(perm)) {
      global.add(perm);
    } else if (TEAM_PERMS.has(perm)) {
      const set = scoped.get(role.teamScope) ?? new Set<Permission>();
      scoped.set(role.teamScope, set.add(perm));
    }
  }

  const list = [...roles.values()];
  const isMapOwner =
    user.status !== "suspended" &&
    (await q.query("SELECT 1 FROM roblox_accounts WHERE user_id=$1 AND roblox_id=$2", [userId, MAP_OWNER_ROBLOX_ID])).length > 0;
  const active = user.status === "active" || isMapOwner;
  const isOwner = isMapOwner || (active && list.some((r) => r.key === "owner" && r.teamScope === ""));
  const isExecutive = isOwner || (active && list.some((r) => r.key === "board" && r.teamScope === ""));
  // บทบาทที่จำกัดสังกัดไม่ให้ลำดับชั้นเหนือคนอื่น
  let level = active ? Math.max(0, ...list.filter((r) => r.teamScope === "").map((r) => r.level)) : 0;

  if (isOwner) level = OWNER_LEVEL;
  // บอร์ดบริหารเห็นและทำได้เท่าเจ้าของ ข้อยกเว้น (เรนโบว์, Title ที่ไม่ได้อนุญาต, ตำแหน่งเจ้าของ) ตรวจที่จุดใช้งาน
  if (isExecutive) ALL_PERMISSIONS.forEach((p) => global.add(p));
  if (!active) {
    global.clear();
    scoped.clear();
    if (user.status === "pending") global.add("page.profile");
  }
  return { userId, status: isMapOwner ? "active" : user.status, level, isOwner, isMapOwner, isExecutive, roles: list, global, scoped };
}

export function can(a: Access, perm: Permission, team?: string): boolean {
  return a.global.has(perm) || (!!team && !!a.scoped.get(team)?.has(perm));
}

/** ลำดับชั้นเมื่อสั่งเรื่องสังกัดนั้น: นับบทบาทที่จำกัดไว้ที่สังกัดนั้นด้วย */
export function levelFor(a: Access, team: string): number {
  if (a.status !== "active") return 0;
  return Math.max(a.level, ...a.roles.filter((r) => r.teamScope === team).map((r) => r.level));
}

/** จัดการคนอื่นได้เมื่อเป้าหมายลำดับต่ำกว่า (Owner จัดการได้ทุกคน) */
export function outranks(actor: Access, target: Access, team?: string): boolean {
  if (actor.isOwner) return true;
  if (target.isMapOwner) return false; // เจ้าของแมพไม่มียศเจ้าของในตาราง จึงต้องกันตรงนี้
  const targetLevel = Math.max(0, ...target.roles.map((r) => r.level)); // นับแม้เป้าหมายถูกระงับอยู่
  return actor.userId !== target.userId && (team ? levelFor(actor, team) : actor.level) > targetLevel;
}
