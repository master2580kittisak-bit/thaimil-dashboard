/** กฎยศของค่ายลูกเสือ: ยศ OR-3 ถึง OF-7 ต้องผ่านการอบรมก่อน */
import type { Queryable } from "../db/index.js";
import { ActionError } from "./errors.js";

export const SCOUT_GRACE_DAYS = 7;
export const MAX_EVIDENCE_IMAGES = 3;
/** ยศที่ลดลงไปเมื่อครบกำหนดแล้วยังไม่ผ่าน: สิบตรีกองประจำการ */
export const DEMOTE_TO_CODE = "OR-2";

export const SCOUT_BLOCKED = "ให้ยศนี้ไม่ได้: ต้องผ่านการฝึกอบรมค่ายลูกเสือก่อน (กฎยศ สิบตรีขึ้นไป)";

/** ชื่อยศในกลุ่มอยู่ในช่วงที่กฎครอบคลุมไหม (OR-3..OR-9, OF-D, OF-1..OF-7) */
export function needsScoutCert(rankName: string): boolean {
  const code = /^\[(O[RF])-([0-9A-Z]+)\]/.exec(rankName.trim());
  if (!code) return false;
  const [, kind, level] = code;
  if (kind === "OR") return Number(level) >= 3;
  return level === "D" || Number(level) <= 7;
}

export async function scoutEnforced(q: Queryable): Promise<boolean> {
  const [row] = await q.query<{ enforced: boolean }>("SELECT enforced FROM scout_rule");
  return !!row?.enforced;
}

/** ผ่านแล้วต้องยังเป็นบัญชี Roblox เดียวกับตอนส่งหลักฐาน */
export async function scoutCertified(q: Queryable, userId: number): Promise<boolean> {
  const rows = await q.query(
    `SELECT 1 FROM scout_certifications c JOIN roblox_accounts r ON r.user_id=c.user_id AND r.roblox_id=c.roblox_id WHERE c.user_id=$1`,
    [userId],
  );
  return rows.length > 0;
}

/** เรียกก่อนให้ยศทุกทาง: โยนข้อความบอกผู้ให้ยศทันทีถ้ายังไม่ผ่านอบรม */
export async function assertScoutRank(q: Queryable, userId: number, rankName: string): Promise<void> {
  if (needsScoutCert(rankName) && (await scoutEnforced(q)) && !(await scoutCertified(q, userId)))
    throw new ActionError(409, SCOUT_BLOCKED);
}
