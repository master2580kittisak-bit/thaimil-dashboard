/** ยศของกลุ่ม Roblox: ซิงก์ชื่อยศ และปรับยศสมาชิกจากเว็บ */
import type { Db, Queryable } from "../db/index.js";
import { can, loadAccess, outranks } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import type { GroupApi, GroupRole, Membership } from "./groupApi.js";
import { GROUP_RANK_LEVEL } from "./levels.js";
import { assertScoutRank, DEMOTE_TO_CODE, needsScoutCert } from "./scoutRankRule.js";

const OWNER_RANK = 255;
const STALE_MS = 6 * 3600_000;

/** บทบาทพลทหาร (OR-1, rank 1) ของกลุ่ม */
export const rank1Role = <T extends GroupRole>(roles: T[]) => roles.find((r) => r.rank === 1 && isLadder(r));

/**
 * สมาชิกที่ควรได้พลทหาร: ถือแต่บทบาท rank 0-1 ที่ไม่ใช่ยศทหาร (เช่น สมาชิกเริ่มต้น หรือตำแหน่งเสริม)
 * ใครถือยศทหาร บทบาท rank 2 ขึ้นไป หรือบทบาทที่ไม่รู้จัก ไม่แตะ (ระบบนี้ให้เพิ่มเท่านั้น ไม่เคยถอดหรือลดยศ)
 */
export const needsRank1 = (m: Membership, roles: GroupRole[]) =>
  m.roleIds.every((id) => {
    const r = roles.find((x) => x.id === id);
    return !!r && r.rank <= 1 && !isLadder(r);
  });

/** รหัสยศในชื่อบทบาท เช่น "[OR-3] Lance Corporal | สิบตรี" -> "OR-3" */
export const rankCode = (name: string) => code(name);
const code = (name: string) => /^\[(O[RF]-[0-9A-Z]+)\]/.exec(name.trim())?.[1] ?? null;

/**
 * บทบาทที่นับเป็นยศทหาร: ขึ้นต้น [OR-..]/[OF-..], ไม่ใช่ยศเจ้าของกลุ่ม
 * และถ้า rank เป็น 1 ต้องเป็นพลทหาร (OR-1) เท่านั้น (บทบาท rank 1 อื่นคือตำแหน่งเสริม)
 */
export const isLadder = (r: GroupRole) => {
  const c = code(r.name);
  return !!c && r.rank > 0 && r.rank < OWNER_RANK && (r.rank > 1 || c === "OR-1");
};

/**
 * คีย์สำหรับจับว่าเป็น "ยศเดียวกัน": ใช้ชื่อไทยหลัง | ไม่สนรหัส [..] และช่องว่าง
 * (ในกลุ่มพิมพ์ "ร้อeเอก" โดยใช้ตัว e แทน ย จึงแก้ให้ตอนเทียบ)
 */
export const sameRankKey = (name: string) =>
  name
    .split("|")
    .pop()!
    .replace(/\[[^\]]*\]/g, "")
    .replace(/\s+/g, "")
    .replace(/(?<=[ก-๙])e(?=[ก-๙])/g, "ย")
    .toLowerCase();

export function tierOf(name: string): "general" | "field" | "officer" | "nco" | "private" {
  const c = code(name) ?? "";
  const officer = /^OF-(\d+)/.exec(c);
  if (officer) return Number(officer[1]) >= 7 ? "general" : Number(officer[1]) >= 4 ? "field" : "officer";
  if (c === "OF-D") return "officer";
  return c === "OR-1" ? "private" : "nco";
}

/** เก็บรายชื่อยศลงแคช และทำให้ตารางยศของเว็บเป็น 1 รายการต่อ 1 ยศในกลุ่ม ใช้ชื่อตามกลุ่ม */
async function saveRoles(q: Queryable, roles: GroupRole[]) {
  await q.query("SELECT 1 FROM group_sync FOR UPDATE"); // กันหลายอินสแตนซ์ซิงก์ชนกัน
  await q.query("DELETE FROM group_roles");
  for (const r of roles) await q.query("INSERT INTO group_roles (id,name,rank,ladder) VALUES ($1,$2,$3,$4)", [r.id, r.name, r.rank, isLadder(r)]);
  await q.query("UPDATE group_sync SET fetched_at=now()");

  const ladder = roles.filter(isLadder).sort((a, b) => a.rank - b.rank);
  if (!ladder.length) return; // กลุ่มตั้งชื่อรูปแบบอื่น: คงยศเดิมของเว็บไว้
  const ids = new Set(ladder.map((r) => r.id));
  const used = new Set<string>();
  for (const role of ladder) {
    const name = used.has(role.name) ? `${role.name} (${role.id})` : role.name;
    used.add(name);
    const key = sameRankKey(role.name);
    const rows = await q.query<{ id: number; name: string; group_role_id: string | null }>("SELECT id,name,group_role_id FROM ranks ORDER BY id");
    const same = rows.filter(
      (r) => r.group_role_id === role.id || ((!r.group_role_id || !ids.has(r.group_role_id)) && (r.name === name || sameRankKey(r.name) === key)),
    );
    const keep = same.find((r) => r.group_role_id === role.id) ?? same[0];
    // ย้ายสมาชิกจากรายการซ้ำมาก่อน แล้วค่อยลบ
    for (const extra of same.filter((r) => r !== keep)) {
      await q.query("UPDATE users SET rank_id=$2 WHERE rank_id=$1", [extra.id, keep!.id]);
      await q.query("DELETE FROM ranks WHERE id=$1", [extra.id]);
    }
    const values = [role.id, name, role.rank, tierOf(role.name)];
    if (keep) await q.query("UPDATE ranks SET group_role_id=$1, name=$2, sort_order=$3, tier=$4 WHERE id=$5", [...values, keep.id]);
    else await q.query("INSERT INTO ranks (group_role_id,name,sort_order,tier) VALUES ($1,$2,$3,$4)", values);
  }
  // ยศเก่าที่ไม่มีในกลุ่มและไม่มีใครใช้ ลบออก
  await q.query(
    `DELETE FROM ranks r WHERE (r.group_role_id IS NULL OR NOT r.group_role_id = ANY($1::text[]))
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.rank_id=r.id)`,
    [[...ids]],
  );
  await mergeCustomRoles(q, ladder);
}

/**
 * บทบาทเว็บที่แอดมินสร้างเองและเป็นยศเดียวกับในกลุ่ม: เปลี่ยนชื่อตามกลุ่ม
 * รวมกันเฉพาะรายการที่ลำดับและสิทธิ์เหมือนกันทุกอย่าง เพื่อไม่ให้ใครได้สิทธิ์เพิ่มหรือเสียสิทธิ์
 * บทบาทระบบ (เจ้าของ บอร์ด ผู้บัญชาการ เจ้ากรม สมาชิก) ไม่ถูกแตะ
 */
async function mergeCustomRoles(q: Queryable, ladder: GroupRole[]) {
  const log = (role: string) => audit(q, { actorId: null, source: "system", action: "group.merge", detail: { role } });
  for (const rank of ladder) {
    const key = sameRankKey(rank.name);
    const custom = await q.query<{ id: number; name: string; signature: string }>(
      `SELECT r.id, r.name, r.level || ':' || COALESCE(
                (SELECT string_agg(permission_key, ',' ORDER BY permission_key) FROM role_permissions p WHERE p.role_id=r.id), '') AS signature
         FROM roles r WHERE NOT r.is_system AND r.key IS NULL ORDER BY r.id`,
    );
    const same = custom.filter((r) => sameRankKey(r.name) === key);
    const keep = same.find((r) => r.name === rank.name) ?? same[0];
    if (!keep) continue;
    for (const extra of same.filter((r) => r !== keep && r.signature === keep.signature)) {
      await q.query(
        `INSERT INTO user_roles (user_id,role_id,team_scope,granted_by,granted_at)
         SELECT user_id,$2::int,team_scope,granted_by,granted_at FROM user_roles WHERE role_id=$1 ON CONFLICT DO NOTHING`,
        [extra.id, keep.id],
      );
      await q.query("DELETE FROM roles WHERE id=$1", [extra.id]);
      await log(`รวม ${extra.name} เข้ากับ ${rank.name}`);
    }
    if (keep.name === rank.name) continue;
    const renamed = await q.query(
      "UPDATE roles SET name=$2 WHERE id=$1 AND NOT EXISTS (SELECT 1 FROM roles WHERE name=$2) RETURNING id",
      [keep.id, rank.name],
    );
    if (renamed.length) await log(`เปลี่ยนชื่อ ${keep.name} เป็น ${rank.name}`);
  }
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

export interface Rank1Options {
  /** หน่วงระหว่างมอบยศแต่ละคนตอนซิงก์ทั้งกลุ่ม (กัน 429) */
  delayMs?: number;
  /** เวลาสูงสุดต่อการกดซิงก์หนึ่งครั้ง เหลือคนไหนให้กดซ้ำ */
  budgetMs?: number;
  /** กันเกมถามซ้ำคนเดิมถี่เกินไป */
  cooldownMs?: number;
}

export function createGroupService(db: Db, api: GroupApi, { delayMs = 350, budgetMs = 40_000, cooldownMs = 20_000 }: Rank1Options = {}) {
  /** ให้ยศใหม่ก่อนค่อยถอดยศทหารเก่า: ถ้าล้มกลางทางจะไม่เหลือคนไร้ยศ */
  async function swap(targetId: number, membership: Membership, roles: GroupRole[], next: GroupRole) {
    const old = membership.roleIds
      .map((id) => roles.find((r) => r.id === id))
      .filter((r): r is GroupRole => !!r && r.id !== next.id && isLadder(r));
    const had = membership.roleIds.includes(next.id);
    if (had && !old.length) throw new ActionError(409, "สมาชิกอยู่ยศนี้แล้ว");
    if (!had) await api.assignRole(membership.id, next.id);
    const failed: GroupRole[] = [];
    for (const r of old) await api.unassignRole(membership.id, r.id).catch(() => failed.push(r));

    const roleIds = [...membership.roleIds.filter((id) => !old.some((r) => r.id === id && !failed.includes(r))), next.id];
    await applyMembership(db, targetId, { ...membership, roleIds });
    const warning = failed.length ? `ให้ยศใหม่แล้ว แต่ถอดยศเดิมไม่สำเร็จ: ${failed.map((r) => r.name).join(", ")} กรุณาถอดในกลุ่ม` : null;
    return { old, warning };
  }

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

  /** อัปเดตยศของทุกคนที่เชื่อม Roblox จากรายชื่อสมาชิกกลุ่ม */
  async function applyAll() {
    const members = new Map((await api.listMemberships()).map((m) => [m.userId, m]));
    const linked = await db.query<{ user_id: number; roblox_id: string }>("SELECT user_id,roblox_id FROM roblox_accounts");
    for (const l of linked) await applyMembership(db, l.user_id, members.get(l.roblox_id) ?? null);
    return { linked: linked.length, inGroup: linked.filter((l) => members.has(l.roblox_id)).length };
  }

  const isStale = (fetchedAt: Date | null) => !fetchedAt || Date.now() - new Date(fetchedAt).getTime() > STALE_MS;
  let nextCheck = 0;
  let running: Promise<void> | null = null;

  async function autoSync() {
    try {
      const [sync] = await db.query<{ fetched_at: Date | null }>("SELECT fetched_at FROM group_sync");
      if (isStale(sync!.fetched_at)) {
        await fetchRoles();
        await applyAll();
      }
      nextCheck = Date.now() + 10 * 60_000;
    } catch (err) {
      nextCheck = Date.now() + 60_000; // พลาดแล้วค่อยลองใหม่ ไม่ให้ทุกคำขอต้องรอ
      console.error("group auto sync:", (err as Error).message);
    }
  }

  async function requireChanger(actorId: number) {
    const actor = await loadAccess(db, actorId);
    if (!actor || !(actor.isOwner || (can(actor, "group.rank") && actor.level >= GROUP_RANK_LEVEL)))
      throw new ActionError(403, `ปรับยศในกลุ่มได้เฉพาะเจ้าของเว็บ หรือผู้มีสิทธิ์ที่ลำดับ ${GROUP_RANK_LEVEL} ขึ้นไป`);
    return actor;
  }

  const account = async (userId: number) =>
    (await db.query<{ roblox_id: string; username: string }>("SELECT roblox_id,username FROM roblox_accounts WHERE user_id=$1", [userId]))[0];

  /** ถ้าบัญชี Roblox นี้เชื่อมกับสมาชิกเว็บ ให้ยศบนเว็บตามกลุ่มทันที */
  async function mirrorToWeb(robloxId: string, membership: Membership) {
    const [linked] = await db.query<{ user_id: number }>("SELECT user_id FROM roblox_accounts WHERE roblox_id=$1", [robloxId]);
    if (linked) await applyMembership(db, linked.user_id, membership);
  }
  const asked = new Map<string, number>();

  const highest = (m: Membership, roles: GroupRole[]) =>
    Math.max(0, ...m.roleIds.map((id) => roles.find((r) => r.id === id)?.rank ?? 0));

  return {
    /** ซิงก์เองเมื่อยังไม่เคยซิงก์หรือข้อมูลเก่า (ไม่โยนข้อผิดพลาด) */
    async ensure() {
      if (Date.now() < nextCheck) return;
      running ??= autoSync().finally(() => (running = null));
      await running;
    },

    /** รายชื่อยศจากแคช ดึงใหม่เองเมื่อเก่าเกิน */
    async roles() {
      const cached = await view();
      if (isStale(cached.fetchedAt)) {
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
      const result = await applyAll();
      await audit(db, { actorId, source: "web", action: "group.refresh" });
      return result;
    },

    /**
     * เกมถามตอนผู้เล่นเข้า: อยู่ในกลุ่มแต่ยังไม่มียศทหาร ให้พลทหาร (OR-1) เพิ่มทันที
     * ไม่ถอดบทบาทเดิม ไม่แตะคนที่มียศทหารหรือบทบาท rank 2 ขึ้นไป
     */
    async ensureRank1(robloxId: string) {
      const last = asked.get(robloxId) ?? 0;
      if (Date.now() - last < cooldownMs) return { status: "cooldown" as const };
      asked.set(robloxId, Date.now());
      if (asked.size > 5000) for (const [k, t] of asked) if (Date.now() - t > cooldownMs) asked.delete(k);

      const { roles } = await this.roles();
      const target = rank1Role(roles);
      if (!target) throw new ActionError(409, "ไม่พบยศพลทหาร [OR-1] ในกลุ่ม");
      const membership = await api.getMembership(robloxId);
      if (!membership) return { status: "not_in_group" as const };
      if (!needsRank1(membership, roles)) return { status: "has_rank" as const };
      await api.assignRole(membership.id, target.id);
      await mirrorToWeb(robloxId, { ...membership, roleIds: [...membership.roleIds, target.id] });
      await audit(db, { actorId: null, source: "system", action: "group.rank1", detail: { roblox: robloxId, via: "game" } });
      return { status: "granted" as const };
    },

    /** ปุ่มแอดมิน: สแกนสมาชิกทั้งกลุ่มแล้วให้พลทหารคนที่ยังไม่มียศทหาร (ทำได้ไม่เกินเวลาที่กำหนด กดซ้ำเพื่อทำต่อ) */
    async syncRank1(actorId: number) {
      await requireChanger(actorId);
      const roles = await fetchRoles();
      const target = rank1Role(roles);
      if (!target) throw new ActionError(409, "ไม่พบยศพลทหาร [OR-1] ในกลุ่ม");
      const members = await api.listMemberships();
      const pending = members.filter((m) => needsRank1(m, roles));
      const started = Date.now();
      let granted = 0;
      let failed = 0;
      let streak = 0;
      let error: string | null = null;
      for (const m of pending) {
        if (Date.now() - started > budgetMs || streak >= 3) break;
        try {
          await api.assignRole(m.id, target.id);
          await mirrorToWeb(m.userId, { ...m, roleIds: [...m.roleIds, target.id] });
          granted++;
          streak = 0;
        } catch (err) {
          failed++;
          streak++;
          error = (err as Error).message;
        }
        if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      }
      const result = { scanned: members.length, needed: pending.length, granted, failed, remaining: pending.length - granted - failed, error };
      await audit(db, { actorId, source: "web", action: "group.sync_rank1", detail: result });
      return result;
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

    /**
     * เลื่อนยศโดยระบบคะแนน: ขึ้นได้ทีละขั้นจากยศที่คาดไว้เท่านั้น
     * ถ้ายศจริงในกลุ่มเปลี่ยนไปแล้ว จะอัปเดตเว็บให้ตรงแทนการปรับ
     */
    async promote(targetId: number, fromRoleId: string, toRoleId: string) {
      const linked = await account(targetId);
      if (!linked) throw new ActionError(409, "ยังไม่ได้เชื่อมบัญชี Roblox");
      const roles = await fetchRoles();
      const next = roles.find((r) => r.id === toRoleId);
      const from = roles.find((r) => r.id === fromRoleId);
      if (!next || !from || next.rank >= OWNER_RANK || !isLadder(next) || next.rank <= from.rank)
        throw new ActionError(409, "ยศในกลุ่มเปลี่ยนไป กรุณากดรีเฟรชยศจากกลุ่ม");
      if (!/^OR-[2-9]$/.test(rankCode(next.name) ?? "")) throw new ActionError(403, "ยศนี้เลื่อนอัตโนมัติไม่ได้");
      await assertScoutRank(db, targetId, next.name);
      const membership = await api.getMembership(linked.roblox_id);
      if (!membership) throw new ActionError(409, `${linked.username} ยังไม่ได้เข้ากลุ่ม Roblox`);
      const held = roles.filter((r) => membership.roleIds.includes(r.id));
      if (held.some((r) => r.rank >= OWNER_RANK)) throw new ActionError(403, "ปรับยศเจ้าของกลุ่มไม่ได้");
      const current = held.filter(isLadder).sort((a, b) => b.rank - a.rank)[0];
      if (current?.id !== fromRoleId) {
        await applyMembership(db, targetId, membership);
        return { changed: false as const, warning: null };
      }
      const { warning } = await swap(targetId, membership, roles, next);
      return { changed: true as const, warning };
    },

    /**
     * ครบกำหนดอบรมค่ายลูกเสือแล้วยังไม่ผ่าน: ลดเป็นสิบตรีกองประจำการ
     * คืน null ถ้าไม่ต้องลดแล้ว (ออกจากกลุ่ม หรือยศปัจจุบันไม่เข้าข่าย)
     */
    async scoutDemote(userId: number, robloxId: string) {
      const roles = await fetchRoles();
      const membership = await api.getMembership(robloxId);
      if (!membership) return null;
      const held = roles.filter((r) => membership.roleIds.includes(r.id));
      if (held.some((r) => r.rank >= OWNER_RANK)) return null;
      const top = held.filter(isLadder).sort((a, b) => b.rank - a.rank)[0];
      if (!top || !needsScoutCert(top.name)) return null;
      const low = roles.find((r) => isLadder(r) && rankCode(r.name) === DEMOTE_TO_CODE);
      if (!low) throw new ActionError(409, "ไม่พบยศสิบตรีกองประจำการ [OR-2] ในกลุ่ม");
      // บัญชี Roblox อาจถูกยกเลิกการเชื่อมไปแล้ว ยศในกลุ่มยังต้องปรับตามบัญชีที่เตือนไว้
      const [stillLinked] = await db.query("SELECT 1 FROM roblox_accounts WHERE user_id=$1 AND roblox_id=$2", [userId, robloxId]);
      const { warning } = await swap(stillLinked ? userId : 0, membership, roles, low);
      return { from: top.name, to: low.name, warning };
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
      await assertScoutRank(db, targetId, next.name);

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

      const { old, warning } = await swap(targetId, membership, roles, next);
      await audit(db, {
        actorId,
        source: "web",
        action: "group.rank",
        targetId,
        detail: {
          from: old.map((r) => r.name).join(", ") || "ไม่มียศทหาร",
          to: next.name,
          roblox: linked.username,
          ...(warning && { error: warning }),
        },
      });
      return { warning };
    },
  };
}
export type GroupService = ReturnType<typeof createGroupService>;
