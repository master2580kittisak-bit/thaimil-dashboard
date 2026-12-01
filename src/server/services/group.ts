/** ยศของกลุ่ม Roblox: ซิงก์ชื่อยศ และปรับยศสมาชิกจากเว็บ */
import type { Db, Queryable } from "../db/index.js";
import { can, loadAccess, outranks } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import type { GroupApi, GroupRole, Membership } from "./groupApi.js";
import { GROUP_RANK_LEVEL } from "./levels.js";

const OWNER_RANK = 255;
const STALE_MS = 6 * 3600_000;

/** รหัสยศในชื่อบทบาท เช่น "[OR-3] Lance Corporal | สิบตรี" -> "OR-3" */
const code = (name: string) => /^\[(O[RF]-[0-9A-Z]+)\]/.exec(name.trim())?.[1] ?? null;

/**
 * บทบาทที่นับเป็นยศทหาร: ขึ้นต้น [OR-..]/[OF-..], ไม่ใช่ยศเจ้าของกลุ่ม
 * และถ้า rank เป็น 1 ต้องเป็นพลทหาร (OR-1) เท่านั้น (บทบาท rank 1 อื่นคือตำแหน่งเสริม)
 */
export const isLadder = (r: GroupRole) => {
  const c = code(r.name);
  return !!c && r.rank > 0 && r.rank < OWNER_RANK && (r.rank > 1 || c === "OR-1");
};

/** ชื่อไทยหลังเครื่องหมาย | */
export const shortName = (name: string) => (name.includes("|") ? name.split("|").pop()! : name.replace(/^\[[^\]]*\]/, "")).trim() || name;

export function tierOf(name: string): "general" | "field" | "officer" | "nco" | "private" {
  const c = code(name) ?? "";
  const officer = /^OF-(\d+)/.exec(c);
  if (officer) return Number(officer[1]) >= 7 ? "general" : Number(officer[1]) >= 4 ? "field" : "officer";
  if (c === "OF-D") return "officer";
  return c === "OR-1" ? "private" : "nco";
}

/** เก็บรายชื่อยศลงแคช และทำให้ตารางยศของเว็บตรงกับยศทหารในกลุ่ม */
async function saveRoles(q: Queryable, roles: GroupRole[]) {
  await q.query("DELETE FROM group_roles");
  for (const r of roles) await q.query("INSERT INTO group_roles (id,name,rank,ladder) VALUES ($1,$2,$3,$4)", [r.id, r.name, r.rank, isLadder(r)]);
  await q.query("UPDATE group_sync SET fetched_at=now()");

  const ladder = roles.filter(isLadder).sort((a, b) => a.rank - b.rank);
  if (!ladder.length) return; // กลุ่มตั้งชื่อรูปแบบอื่น: คงยศเดิมของเว็บไว้
  const used = new Set<string>();
  for (const role of ladder) {
    let name = shortName(role.name);
    while (used.has(name)) name = `${name} (${code(role.name)})`;
    used.add(name);
    const values = [role.id, name, role.rank, tierOf(role.name)];
    // จับคู่ด้วยรหัสบทบาทก่อน แล้วค่อยชื่อ เพื่อให้คนที่มียศเดิมอยู่ไม่หลุด
    const byId = await q.query("UPDATE ranks SET name=$2, sort_order=$3, tier=$4 WHERE group_role_id=$1 RETURNING 1", values);
    if (byId.length) continue;
    const byName = await q.query("UPDATE ranks SET group_role_id=$1, sort_order=$3, tier=$4 WHERE name=$2 AND group_role_id IS NULL RETURNING 1", values);
    if (!byName.length) await q.query("INSERT INTO ranks (group_role_id,name,sort_order,tier) VALUES ($1,$2,$3,$4)", values);
  }
  // ยศเก่าที่ไม่มีในกลุ่มและไม่มีใครใช้ ลบออก
  await q.query(
    `DELETE FROM ranks r WHERE (r.group_role_id IS NULL OR NOT r.group_role_id = ANY($1::text[]))
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.rank_id=r.id)`,
    [ladder.map((r) => r.id)],
  );
}

/** ตั้งยศบนเว็บของสมาชิกตามยศทหารสูงสุดที่ถือในกลุ่ม (null = ไม่ได้อยู่ในกลุ่ม) */
export async function applyMembership(q: Queryable, userId: number, membership: Membership | null) {
  const [top] = membership
    ? await q.query<{ id: number }>(
        `SELECT r.id FROM ranks r JOIN group_roles g ON g.id=r.group_role_id
          WHERE g.ladder AND g.id = ANY($1::text[]) ORDER BY g.rank DESC LIMIT 1`,
        [membership.roleIds],
      )
    : [];
  if (top) await q.query("UPDATE users SET rank_id=$2, rank_from_group=true WHERE id=$1", [userId, top.id]);
  else await q.query("UPDATE users SET rank_from_group=false WHERE id=$1", [userId]);
}

export function createGroupService(db: Db, api: GroupApi) {
  async function fetchRoles(): Promise<GroupRole[]> {
    const roles = await api.listRoles();
    if (!roles.length) throw new ActionError(502, "ไม่พบบทบาทในกลุ่ม ตรวจ ROBLOX_GROUP_ID");
    await db.tx((q) => saveRoles(q, roles));
    return roles;
  }

  async function view() {
    const roles = await db.query<{ id: string; name: string; rank: number; ladder: boolean }>(
      "SELECT id,name,rank,ladder FROM group_roles ORDER BY rank, name",
    );
    const [sync] = await db.query<{ fetched_at: Date | null }>("SELECT fetched_at FROM group_sync");
    return { roles, fetchedAt: sync!.fetched_at };
  }

  async function requireChanger(actorId: number) {
    const actor = await loadAccess(db, actorId);
    if (!actor || !(actor.isOwner || (can(actor, "group.rank") && actor.level >= GROUP_RANK_LEVEL)))
      throw new ActionError(403, `ปรับยศในกลุ่มได้เฉพาะเจ้าของเว็บ หรือผู้มีสิทธิ์ที่ลำดับ ${GROUP_RANK_LEVEL} ขึ้นไป`);
    return actor;
  }

  const account = async (userId: number) =>
    (await db.query<{ roblox_id: string; username: string }>("SELECT roblox_id,username FROM roblox_accounts WHERE user_id=$1", [userId]))[0];

  const highest = (m: Membership, roles: GroupRole[]) =>
    Math.max(0, ...m.roleIds.map((id) => roles.find((r) => r.id === id)?.rank ?? 0));

  return {
    /** รายชื่อยศจากแคช ดึงใหม่เองเมื่อเก่าเกิน */
    async roles() {
      const cached = await view();
      if (!cached.fetchedAt || Date.now() - new Date(cached.fetchedAt).getTime() > STALE_MS) {
        try {
          await fetchRoles();
          return view();
        } catch (err) {
          if (!cached.roles.length) throw err;
        }
      }
      return cached;
    },

    /** ปุ่มรีเฟรช: ดึงรายชื่อยศใหม่ และอัปเดตยศของสมาชิกที่เชื่อม Roblox ทุกคน */
    async refresh(actorId: number) {
      await requireChanger(actorId);
      await fetchRoles();
      const members = new Map((await api.listMemberships()).map((m) => [m.userId, m]));
      const linked = await db.query<{ user_id: number; roblox_id: string }>("SELECT user_id,roblox_id FROM roblox_accounts");
      for (const l of linked) await applyMembership(db, l.user_id, members.get(l.roblox_id) ?? null);
      await audit(db, { actorId, source: "web", action: "group.refresh" });
      return { linked: linked.length, inGroup: linked.filter((l) => members.has(l.roblox_id)).length };
    },

    /** อัปเดตยศของสมาชิกคนเดียว (เรียกตอนตรวจสถานะ/เชื่อมบัญชี) */
    async syncMember(userId: number) {
      const linked = await account(userId);
      if (!linked) return;
      const { roles } = await this.roles();
      if (roles.length) await applyMembership(db, userId, await api.getMembership(linked.roblox_id));
    },

    async memberRoles(actorId: number, targetId: number) {
      await requireChanger(actorId);
      const linked = await account(targetId);
      if (!linked) return { linked: false as const };
      const { roles } = await this.roles();
      const membership = await api.getMembership(linked.roblox_id);
      return {
        linked: true as const,
        inGroup: !!membership,
        roles: membership ? roles.filter((r) => membership.roleIds.includes(r.id)) : [],
      };
    },

    async changeRank(actorId: number, targetId: number, roleId: string) {
      const actor = await requireChanger(actorId);
      const target = await loadAccess(db, targetId);
      if (!target) throw new ActionError(404, "ไม่พบสมาชิก");
      if (actorId === targetId) throw new ActionError(403, "ปรับยศของตัวเองไม่ได้");
      if (!outranks(actor, target)) throw new ActionError(403, "ปรับได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");
      const linked = await account(targetId);
      if (!linked) throw new ActionError(409, "สมาชิกคนนี้ยังไม่ได้เชื่อมบัญชี Roblox");

      // ใช้ข้อมูลสดจากกลุ่มในการตรวจสิทธิ์ ไม่ใช้แคช
      const roles = await fetchRoles();
      const next = roles.find((r) => r.id === roleId);
      if (!next) throw new ActionError(404, "ไม่พบยศนี้ในกลุ่ม ลองกดรีเฟรชรายชื่อยศ");
      if (next.rank >= OWNER_RANK) throw new ActionError(403, "ตั้งเป็นยศเจ้าของกลุ่ม (rank 255) ไม่ได้");
      if (!isLadder(next)) throw new ActionError(403, "ปรับจากเว็บได้เฉพาะยศทหาร [OR-..] / [OF-..]");

      const membership = await api.getMembership(linked.roblox_id);
      if (!membership)
        throw new ActionError(409, `${linked.username} ยังไม่ได้เข้ากลุ่ม Roblox ให้กดเข้าร่วมกลุ่มก่อน แล้วลองใหม่`);
      const current = highest(membership, roles);
      if (current >= OWNER_RANK) throw new ActionError(403, "ปรับยศเจ้าของกลุ่มไม่ได้");

      if (!actor.isOwner) {
        const mine = await account(actorId);
        const own = mine ? await api.getMembership(mine.roblox_id) : null;
        if (!own) throw new ActionError(403, "คุณต้องเชื่อมบัญชี Roblox และอยู่ในกลุ่มก่อนจึงปรับยศคนอื่นได้");
        const myRank = highest(own, roles);
        if (current >= myRank) throw new ActionError(403, "ปรับยศคนที่ยศในกลุ่มสูงกว่าหรือเท่ากับคุณไม่ได้");
        if (next.rank >= myRank) throw new ActionError(403, "ตั้งได้เฉพาะยศที่ต่ำกว่ายศในกลุ่มของคุณ");
      }

      const old = membership.roleIds
        .map((id) => roles.find((r) => r.id === id))
        .filter((r): r is GroupRole => !!r && r.id !== next.id && isLadder(r));
      const had = membership.roleIds.includes(next.id);
      if (had && !old.length) throw new ActionError(409, "สมาชิกอยู่ยศนี้แล้ว");

      // ให้ยศใหม่ก่อนค่อยถอดยศเก่า: ถ้าล้มกลางทางจะไม่เหลือคนไร้ยศ
      if (!had) await api.assignRole(membership.id, next.id);
      const failed: GroupRole[] = [];
      for (const r of old) await api.unassignRole(membership.id, r.id).catch(() => failed.push(r));

      const roleIds = [...membership.roleIds.filter((id) => !old.some((r) => r.id === id && !failed.includes(r))), next.id];
      await applyMembership(db, targetId, { ...membership, roleIds });
      const warning = failed.length ? `ให้ยศใหม่แล้ว แต่ถอดยศเดิมไม่สำเร็จ: ${failed.map((r) => shortName(r.name)).join(", ")} กรุณาถอดในกลุ่ม` : null;
      await audit(db, {
        actorId,
        source: "web",
        action: "group.rank",
        targetId,
        detail: {
          from: old.map((r) => shortName(r.name)).join(", ") || "ไม่มียศทหาร",
          to: shortName(next.name),
          roblox: linked.username,
          ...(warning && { error: warning }),
        },
      });
      return { warning };
    },
  };
}
export type GroupService = ReturnType<typeof createGroupService>;
