/**
 * ระบบตรวจการเงินอัตโนมัติ: ดูรายการโอนทั้งในแมพและกองทุนบนเว็บทันทีที่เกิดรายการ
 *   เตือน: แจ้งเจ้าตัวให้ชี้แจง สะสม 3 ครั้งใน 7 วัน = อายัด
 *   อายัด: หยุดบัญชีทันที เจ้าตัวชี้แจงบนเว็บ แล้ว 800+ ที่ลำดับสูงกว่าเป็นคนตัดสิน
 * เจ้าของแมพและเจ้าของเว็บจะถูกเตือนเท่านั้น ระบบไม่อายัดเอง
 */
import type { Db } from "../db/index.js";
import { loadAccess, MAP_OWNER_ROBLOX_ID, outranks, type Access } from "./access.js";
import { audit } from "./audit.js";
import { manage, requireDesk, tellOwners } from "./cardDesk.js";
import { ActionError } from "./errors.js";
import { notify, type CardDeps } from "./idCards.js";

export const WARN_LIMIT = 3;
export type MoneyRule = "burst" | "roundtrip" | "funnel" | "heavy" | "fund-day" | "fund-return";
const RULE: Record<MoneyRule, string> = {
  burst: "โอนถี่ผิดปกติ",
  roundtrip: "โอนวนกลับหากัน",
  funnel: "หลายบัญชีโอนรวมเข้าคนเดียว",
  heavy: "โอนออกใกล้เพดานต่อวัน",
  "fund-day": "จ่ายเงินช่วยเหลือรวมสูงในวันเดียว",
  "fund-return": "โอนกองทุนวนกลับหากัน",
};
const baht = (n: number) => `${Math.round(n).toLocaleString("en-US")} บาท`;

interface Subject { robloxId: string; name: string }

export async function raise(deps: CardDeps & { baseUrl: string }, s: Subject, rule: MoneyRule, detail: string, freeze: boolean): Promise<void> {
  const { db } = deps;
  const [link] = await db.query<{ id: number }>("SELECT user_id AS id FROM roblox_accounts WHERE roblox_id=$1", [s.robloxId]);
  const access = link ? await loadAccess(db, link.id) : null;
  const safe = !!access?.isOwner || s.robloxId === MAP_OWNER_ROBLOX_ID;
  const result = await db.tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bank:${s.robloxId}`]);
    // เรื่องเดิมในวันเดียวกันนับครั้งเดียว เว้นแต่หนักขึ้นจนถึงขั้นอายัด
    if ((await q.query("SELECT 1 FROM money_alerts WHERE roblox_id=$1 AND rule=$2 AND created_at > now() - interval '1 day' AND (froze OR NOT $3::boolean)", [s.robloxId, RULE[rule], freeze && !safe])).length) return null;
    const [past] = await q.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM money_alerts WHERE roblox_id=$1 AND status <> 'cleared' AND created_at > now() - interval '7 days'",
      [s.robloxId],
    );
    const third = past!.n + 1 >= WARN_LIMIT;
    const stop = !safe && (freeze || third);
    const why = `${RULE[rule]}: ${detail}${third && !freeze ? ` (ถูกเตือนครบ ${WARN_LIMIT} ครั้งใน 7 วัน)` : ""}`;
    const froze = stop && (await q.query("INSERT INTO bank_freezes (roblox_id,reason) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1", [s.robloxId, `ระบบอายัดอัตโนมัติ ${why}`])).length > 0;
    await q.query("INSERT INTO money_alerts (roblox_id,user_id,name,rule,detail,froze) VALUES ($1,$2,$3,$4,$5,$6)", [s.robloxId, link?.id ?? null, s.name, RULE[rule], detail, froze]);
    await audit(q, { actorId: null, source: "system", action: froze ? "bank.freeze" : "money.warn", targetId: link?.id ?? null, detail: { roblox: s.name, reason: why } });
    return { froze, why };
  });
  if (!result) return;
  if (link) await notify(deps, link.id, result.froze ? "ระบบอายัดบัญชีธนาคารของคุณ เข้าเว็บหน้าเงินเดือนเพื่อชี้แจง" : "ระบบตรวจพบรายการเงินผิดปกติ เข้าเว็บหน้าเงินเดือนเพื่อชี้แจง", result.why);
  if (result.froze) await tellOwners(deps, "moneywatch", "🚨 **ระบบอายัดบัญชีอัตโนมัติ**", `${s.name}\n${result.why}`);
}

/** หลังเกมส่งรายการโอนที่สำเร็จ */
export async function watchTransfers(deps: CardDeps & { baseUrl: string }, transfers: { from: string; fromName: string; to: string; toName: string }[]): Promise<void> {
  const { db } = deps;
  for (const t of transfers) {
    const [f] = await db.query<{ burst: number; day: number; back: number; sent: number; senders: number; gathered: number }>(
      `SELECT (SELECT count(*)::int FROM bank_transfers WHERE from_id=$1 AND status='ok' AND created_at > now() - interval '10 minutes') AS burst,
              (SELECT COALESCE(sum(amount),0)::float8 FROM bank_transfers WHERE from_id=$1 AND status='ok' AND created_at > now() - interval '1 day') AS day,
              (SELECT COALESCE(sum(amount),0)::float8 FROM bank_transfers WHERE from_id=$2 AND to_id=$1 AND status='ok' AND created_at > now() - interval '1 hour') AS back,
              (SELECT COALESCE(sum(amount),0)::float8 FROM bank_transfers WHERE from_id=$1 AND to_id=$2 AND status='ok' AND created_at > now() - interval '1 hour') AS sent,
              (SELECT count(DISTINCT from_id)::int FROM bank_transfers WHERE to_id=$2 AND status='ok' AND created_at > now() - interval '1 day') AS senders,
              (SELECT COALESCE(sum(amount),0)::float8 FROM bank_transfers WHERE to_id=$2 AND status='ok' AND created_at > now() - interval '1 day') AS gathered`,
      [t.from, t.to],
    );
    const from = { robloxId: t.from, name: t.fromName }, to = { robloxId: t.to, name: t.toName };
    if (f!.burst >= 10) await raise(deps, from, "burst", `โอน ${f!.burst} รายการภายใน 10 นาที`, f!.burst >= 20);
    if (Math.min(f!.back, f!.sent) >= 50_000) await raise(deps, from, "roundtrip", `โอนไปและกลับกับ ${t.toName} ฝั่งละ ${baht(Math.min(f!.back, f!.sent))} ขึ้นไปใน 1 ชั่วโมง`, false);
    if (f!.senders >= 5 && f!.gathered >= 500_000) await raise(deps, to, "funnel", `รับเงินจาก ${f!.senders} บัญชี รวม ${baht(f!.gathered)} ใน 1 วัน`, true);
    if (f!.day >= 250_000) await raise(deps, from, "heavy", `โอนออกรวม ${baht(f!.day)} ใน 1 วัน`, false);
  }
}

/** หลังจ่ายจากบัญชีกองทุน (เงินเดือนไม่นับ เพราะระบบคิดยอดและจำกัดงวดให้แล้ว) */
export async function watchFund(deps: CardDeps & { baseUrl: string }, fromId: number, toId: number): Promise<void> {
  const [f] = await deps.db.query<{ robloxId: string | null; name: string; day: number; sent: number; back: number; other: string }>(
    `SELECT a.roblox_id AS "robloxId", COALESCE(a.username,u.discord_name) AS name,
            (SELECT COALESCE(sum(amount),0)::float8 FROM fund_entries WHERE from_id=$1 AND kind='bonus' AND status='done' AND done_at > now() - interval '1 day') AS day,
            (SELECT COALESCE(sum(amount),0)::float8 FROM fund_entries WHERE from_id=$1 AND to_id=$2 AND kind='fund' AND status='done' AND done_at > now() - interval '1 day') AS sent,
            (SELECT COALESCE(sum(amount),0)::float8 FROM fund_entries WHERE from_id=$2 AND to_id=$1 AND kind='fund' AND status='done' AND done_at > now() - interval '1 day') AS back,
            (SELECT COALESCE(b.username,x.discord_name) FROM users x LEFT JOIN roblox_accounts b ON b.user_id=x.id WHERE x.id=$2) AS other
       FROM users u LEFT JOIN roblox_accounts a ON a.user_id=u.id WHERE u.id=$1`,
    [fromId, toId],
  );
  if (!f?.robloxId) return;
  const who = { robloxId: f.robloxId, name: f.name };
  if (f.day >= 500_000) await raise(deps, who, "fund-day", `จ่ายเงินช่วยเหลือรวม ${baht(f.day)} ใน 1 วัน`, f.day >= 1_000_000);
  if (Math.min(f.sent, f.back) >= 100_000) await raise(deps, who, "fund-return", `โอนไปและกลับกับ ${f.other} ฝั่งละ ${baht(Math.min(f.sent, f.back))} ขึ้นไปใน 1 วัน`, false);
}

export interface MoneyAlert {
  id: number; userId: number | null; name: string; rule: string; detail: string; froze: boolean; frozen: boolean;
  status: "open" | "explained" | "cleared" | "upheld"; explanation: string; explainedAt: string | null; decider: string | null; note: string; createdAt: string; decidedAt: string | null;
}
const LIST = `SELECT m.id, m.user_id AS "userId", m.name, m.rule, m.detail, m.froze, m.status, m.explanation, m.explained_at AS "explainedAt", m.note,
    m.created_at AS "createdAt", m.decided_at AS "decidedAt", COALESCE(a.username,d.discord_name) AS decider,
    EXISTS (SELECT 1 FROM bank_freezes f WHERE f.roblox_id=m.roblox_id) AS frozen
  FROM money_alerts m LEFT JOIN users d ON d.id=m.decided_by LEFT JOIN roblox_accounts a ON a.user_id=d.id`;

export const myAlerts = (db: Db, userId: number) => db.query<MoneyAlert>(`${LIST} WHERE m.user_id=$1 ORDER BY m.id DESC LIMIT 10`, [userId]);

export async function alertList(db: Db, a: Access) {
  requireDesk(a);
  const rows = await db.query<MoneyAlert>(`${LIST} ORDER BY (m.status IN ('open','explained')) DESC, m.id DESC LIMIT 80`);
  const people = new Map(await Promise.all([...new Set(rows.map((r) => r.userId))].filter((id) => id !== null).map(async (id) => [id, await loadAccess(db, id)] as const)));
  return rows.map((r) => {
    const target = r.userId === null ? null : people.get(r.userId);
    return { ...r, canDecide: target ? outranks(a, target) : a.isOwner };
  });
}

export async function explain(deps: CardDeps & { baseUrl: string }, a: Access, id: number, text: string) {
  const [row] = await deps.db.query<{ name: string }>(
    "UPDATE money_alerts SET explanation=$3, explained_at=now(), status='explained' WHERE id=$1 AND user_id=$2 AND status='open' RETURNING name",
    [id, a.userId, text],
  );
  if (!row) throw new ActionError(409, "รายการนี้ชี้แจงไปแล้ว หรือปิดเรื่องแล้ว");
  await audit(deps.db, { actorId: a.userId, source: "web", action: "money.explain", targetId: a.userId, detail: { reason: text } });
}

/** clear = ปิดเรื่องและถอนอายัด, uphold = คงการอายัดหรือคำเตือน */
export async function decideAlert(deps: CardDeps & { baseUrl: string }, a: Access, id: number, clear: boolean, note: string) {
  const { db } = deps;
  requireDesk(a);
  const [row] = await db.query<{ userId: number | null; robloxId: string; name: string }>('SELECT user_id AS "userId", roblox_id AS "robloxId", name FROM money_alerts WHERE id=$1', [id]);
  if (!row) throw new ActionError(404, "ไม่พบรายการ");
  if (row.userId === null) {
    if (!a.isOwner) throw new ActionError(403, "ผู้เล่นนี้ยังไม่มีบัญชีเว็บ เจ้าของเป็นผู้ตัดสิน");
  } else await manage(db, a, row.userId);
  const unfroze = await db.tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bank:${row.robloxId}`]);
    const done = await q.query("UPDATE money_alerts SET status=$2, decided_by=$3, decided_at=now(), note=$4 WHERE id=$1 AND status IN ('open','explained','upheld') AND status <> $2 RETURNING froze", [
      id, clear ? "cleared" : "upheld", a.userId, note,
    ]);
    if (!done.length) throw new ActionError(409, "เรื่องนี้ตัดสินไปแล้ว");
    // ถอนเฉพาะอายัดที่ระบบเป็นคนสั่ง อายัดที่คนสั่งต้องถอนที่หลังบ้าน
    const rows = clear && done[0].froze ? await q.query("DELETE FROM bank_freezes WHERE roblox_id=$1 AND frozen_by IS NULL AND reason LIKE 'ระบบอายัดอัตโนมัติ%' RETURNING 1", [row.robloxId]) : [];
    await audit(q, { actorId: a.userId, source: "web", action: rows.length ? "bank.unfreeze" : "money.decide", targetId: row.userId, detail: { roblox: row.name, result: clear ? "ปิดเรื่อง" : "คงคำสั่ง", reason: note } });
    return rows.length > 0;
  });
  if (row.userId !== null) await notify(deps, row.userId, clear ? (unfroze ? "ถอนอายัดบัญชีธนาคารแล้ว" : "ปิดเรื่องรายการเงินผิดปกติแล้ว") : "ผู้ตรวจคงคำสั่งเรื่องรายการเงินผิดปกติ", note);
}
