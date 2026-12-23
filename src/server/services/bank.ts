/**
 * บัญชีเงินในเกม
 * เงินจริงอยู่ใน PlayerData ของแมพ เว็บถือสมุดรายการ: ใครโอนให้ใคร และเงินก้อนไหนรอเข้ากระเป๋า
 *   โอน: เกมหักเงินผู้โอนและบันทึกก่อน แล้วส่งรายการมา เว็บตอบ ok หรือ rejected (เกมคืนเงิน) คำตอบแรกเป็นคำตอบถาวร
 *   รับ: เกมถามว่าคนที่ออนไลน์มีเงินรอไหม เติมเงินพร้อมจำ id ในบันทึกเดียวกัน แล้วแจ้งกลับว่าเข้าแล้ว
 * ทุกขั้นส่งซ้ำได้โดยเงินไม่หายและไม่เข้าซ้ำ
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db, Queryable } from "../db/index.js";
import { ActionError } from "./errors.js";
import type { OpenCloud } from "./openCloud.js";

export const GAME_BANK_PATH = "/api/game-link/bank";
export const BANK_TOPIC = "Bank";
export const TRANSFER_MIN = 10;
export const TRANSFER_MAX = 100_000;
export const TRANSFER_DAILY = 300_000;

const robloxId = z.string().regex(/^\d{1,20}$/);
const name = z.string().min(1).max(40);
// JSONEncode ของ Roblox แปลงตารางว่างเป็น [] อยู่แล้ว ช่องที่ไม่มีจึงเป็น [] ได้
export const bankSyncSchema = z.object({
  universeId: robloxId,
  online: z.array(robloxId).max(100).default([]),
  paid: z.array(z.guid()).max(200).default([]),
  transfers: z
    .array(z.object({ id: z.guid(), from: robloxId, fromName: name, to: robloxId, toName: name, amount: z.number().int() }))
    .max(20)
    .default([]),
  history: robloxId.optional(),
});
export type BankSync = z.infer<typeof bankSyncSchema>;

export const credit = (q: Queryable, c: { robloxId: string; username: string; amount: number; kind: "transfer" | "prize" | "salary"; note: string }) =>
  q.query("INSERT INTO bank_credits (id,roblox_id,username,amount,kind,note) VALUES ($1,$2,$3,$4,$5,$6)", [
    randomUUID(), c.robloxId, c.username, c.amount, c.kind, c.note,
  ]);

async function transfer(db: Db, t: BankSync["transfers"][number]): Promise<{ id: string; ok: boolean; reason?: string; fresh: boolean }> {
  return db.tx(async (q) => {
    // ทีละรายการต่อผู้โอน: เพดานต่อวันจึงแม่นแม้ส่งมาพร้อมกัน
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bank:${t.from}`]);
    const [old] = await q.query<{ status: string; reason: string | null }>("SELECT status, reason FROM bank_transfers WHERE id=$1", [t.id]);
    if (old) return { id: t.id, ok: old.status === "ok", reason: old.reason ?? undefined, fresh: false };
    const [day] = await q.query<{ sum: number }>(
      `SELECT COALESCE(sum(amount),0)::int AS sum FROM bank_transfers
        WHERE from_id=$1 AND status='ok' AND created_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Bangkok') AT TIME ZONE 'Asia/Bangkok'`,
      [t.from],
    );
    const [frozen] = await q.query("SELECT 1 FROM bank_freezes WHERE roblox_id=$1", [t.from]);
    const reason =
      frozen ? "บัญชีของคุณถูกอายัด โอนเงินไม่ได้ ดูรายละเอียดบนเว็บ"
      : t.from === t.to ? "โอนให้ตัวเองไม่ได้"
      : t.amount < TRANSFER_MIN || t.amount > TRANSFER_MAX ? `โอนได้ครั้งละ ${TRANSFER_MIN} ถึง ${TRANSFER_MAX.toLocaleString("en-US")} บาท`
      : day!.sum + t.amount > TRANSFER_DAILY ? `เกินเพดานโอนวันละ ${TRANSFER_DAILY.toLocaleString("en-US")} บาท`
      : null;
    await q.query(
      "INSERT INTO bank_transfers (id,from_id,from_name,to_id,to_name,amount,status,reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)",
      // จำนวนที่ผิดเงื่อนไขของตารางยังต้องมีแถว เพื่อให้คำตอบ rejected คงเดิมตลอด
      [t.id, t.from, t.fromName, t.to, t.toName, Math.min(Math.max(t.amount, 1), 2_000_000_000), reason ? "rejected" : "ok", reason],
    );
    if (!reason) await credit(q, { robloxId: t.to, username: t.toName, amount: t.amount, kind: "transfer", note: t.fromName });
    return { id: t.id, ok: !reason, reason: reason ?? undefined, fresh: !reason };
  });
}

export interface Movement {
  id: string;
  kind: "out" | "in" | "prize" | "salary";
  who: string;
  amount: number;
  at: string;
  /** false = เงินรอเข้า (จะเข้าเมื่อผู้รับอยู่ในเกม) */
  done: boolean;
}

export const history = (q: Queryable, id: string, limit = 30) =>
  q.query<Movement>(
    `SELECT * FROM (
       SELECT id::text, 'out' AS kind, to_name AS who, amount, created_at AS at, true AS done FROM bank_transfers WHERE from_id=$1 AND status='ok'
       UNION ALL
       SELECT id::text, CASE kind WHEN 'transfer' THEN 'in' ELSE kind END, note, amount, created_at, paid_at IS NOT NULL FROM bank_credits WHERE roblox_id=$1
     ) m ORDER BY at DESC LIMIT $2`,
    [id, limit],
  );

/** เกมเรียกเป็นระยะ และทันทีเมื่อมีคนโอน */
export async function bankSync(db: Db, universeId: string, body: BankSync, nudge: (userIds: string[]) => void) {
  if (body.universeId !== universeId) throw new ActionError(403, "ไม่ใช่เกมที่อนุญาต");
  await db.query("UPDATE prize_board SET game_at=now() WHERE game_at IS NULL");
  if (body.paid.length) await db.query("UPDATE bank_credits SET paid_at=now() WHERE id=ANY($1::uuid[]) AND paid_at IS NULL", [body.paid]);
  const results: Awaited<ReturnType<typeof transfer>>[] = [];
  for (const t of body.transfers) results.push(await transfer(db, t));
  // ผู้รับที่อยู่เซิร์ฟเวอร์อื่น: สะกิดให้มารับเงินเลย
  const away = body.transfers.filter((t, i) => results[i]!.fresh && !body.online.includes(t.to)).map((t) => t.to);
  if (away.length) nudge(away);
  const credits = body.online.length
    ? await db.query(
        `SELECT id::text, roblox_id AS "robloxId", amount, kind, note FROM bank_credits
          WHERE paid_at IS NULL AND roblox_id=ANY($1)
            AND NOT EXISTS (SELECT 1 FROM bank_freezes f WHERE f.roblox_id=bank_credits.roblox_id) ORDER BY created_at LIMIT 100`,
        [body.online],
      )
    : [];
  return {
    transfers: results.map(({ id, ok, reason }) => ({ id, ok, reason })),
    credits,
    ...(body.history && { history: await history(db, body.history, 12) }),
  };
}

export interface Account {
  /** null = ยังไม่เคยเข้าแมพ */
  money: number | null;
  rank: string | null;
  team: string | null;
  waiting: number;
  /** ถูกอายัด: โอนออกไม่ได้ และเงินรอเข้าถูกพักไว้ */
  frozen: { reason: string; at: string } | null;
}
/** ยอดล่าสุดที่แมพบันทึกไว้ (แมพบันทึกทุก 1 นาทีและตอนออกเกม) */
export async function account(q: Queryable, cloud: Pick<OpenCloud, "readEntry">, id: string): Promise<Account> {
  const [entry, [row], [frozen]] = await Promise.all([
    cloud.readEntry(id),
    q.query<{ sum: number }>("SELECT COALESCE(sum(amount),0)::int AS sum FROM bank_credits WHERE roblox_id=$1 AND paid_at IS NULL", [id]),
    q.query<{ reason: string; at: string }>("SELECT reason, frozen_at AS at FROM bank_freezes WHERE roblox_id=$1", [id]),
  ]);
  const data = (entry && typeof entry === "object" ? entry : null) as Record<string, unknown> | null;
  const text = (v: unknown) => (typeof v === "string" && v ? v.slice(0, 60) : null);
  return {
    money: data ? Math.floor(Number(data.Money) || 0) : null,
    rank: text(data?.Rank),
    team: text(data?.Team),
    waiting: row!.sum,
    frozen: frozen ?? null,
  };
}
