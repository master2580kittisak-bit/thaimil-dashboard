/**
 * กองทุนและเงินเดือน
 *   กองทุนหลัก --ทุกพฤหัส 00:00 น.--> บัญชีกองทุนของผู้รับงบ (บอร์ดบริหาร)
 *   บัญชีกองทุน --> บัญชีกองทุนของ 800+ คนอื่น หรือกระเป๋าเงินในเกมของสมาชิก (เงินเดือน / เงินช่วยเหลือ)
 * ทุกยอดเปลี่ยนในรายการฐานข้อมูลเดียวกับสมุด และเข้าคิวทีละรายการ จึงหักซ้ำหรือเงินเกินไม่ได้
 */
import { z } from "zod";
import type { Db, Queryable } from "../db/index.js";
import { loadAccess, type Access } from "./access.js";
import { audit } from "./audit.js";
import { credit } from "./bank.js";
import { requireDesk, requireOwner, tellOwners } from "./cardDesk.js";
import { ActionError } from "./errors.js";
import { notify, pinSchema, requirePin, type CardDeps } from "./idCards.js";
import {
  BONUS_MAX, BONUS_PURPOSES, CONDUCT_MAX, FUND_LEVEL, FUND_PURPOSES, FUND_TRANSFER_MAX, fundRules, MAX_PAYROLL, positionPay, salaryAmount, salaryPercent, type SalaryFacts, type SalaryTier,
} from "./levels.js";
import { watchFund } from "./moneyWatch.js";

export type SalaryDeps = CardDeps & { baseUrl: string };
export const FROZEN_TEXT = "คนรับเงินไม่ได้เพราะโดนอายัด";
const FUND_NAME = "กองทุนหลัก ทหารสยาม";
const baht = (n: number) => `${n.toLocaleString("en-US")} บาท`;
const lock = (q: Queryable) => q.query("SELECT pg_advisory_xact_lock(hashtext('treasury'))");
/** งวดเงินเดือน: สัปดาห์เริ่มวันพฤหัส 00:00 น. เวลาไทย */
const PERIOD = "((date_trunc('week', (now() AT TIME ZONE 'Asia/Bangkok') - interval '3 days') + interval '3 days')::date)";
/** เลขที่ใบเสร็จ: ปี พ.ศ. + ลำดับในสมุด */
const RECEIPT = "'RTA-' || (extract(year from now() AT TIME ZONE 'Asia/Bangkok')::int + 543) || '-' || lpad(id::text, 6, '0')";

export interface Receipt {
  id: number; receipt: string; kind: "weekly" | "topup" | "cut" | "fund" | "salary" | "bonus"; fromId: number | null; from: string; toId: number | null; to: string;
  amount: number; category: string; reason: string; document: string; period: string | null; status: "waiting" | "done" | "rejected"; decider: string | null; note: string; createdAt: string; doneAt: string | null;
}
const VIEW = `SELECT e.id, e.receipt, e.kind, e.from_id AS "fromId", e.from_name AS "from", e.to_id AS "toId", e.to_name AS "to", e.amount::float8 AS amount, e.category, e.reason, e.document,
    e.period::text AS period, e.status, COALESCE(da.username,d.discord_name) AS decider, e.decide_note AS note, e.created_at AS "createdAt", e.done_at AS "doneAt"
  FROM fund_entries e LEFT JOIN users d ON d.id=e.decided_by LEFT JOIN roblox_accounts da ON da.user_id=d.id`;

// ---------- งบรายสัปดาห์ ----------
/** จ่ายงวดที่ถึงเวลา เรียกซ้ำหรือช้าได้ แต่ละงวดจ่ายครั้งเดียว */
export async function runWeekly(deps: SalaryDeps): Promise<void> {
  const { db } = deps;
  if (!(await db.query("SELECT 1 FROM treasury WHERE next_at <= now()")).length) return;
  const events = await db.tx(async (q) => {
    await lock(q);
    const out: { userId?: number; amount: number; blocked?: string }[] = [];
    for (let i = 0; i < 60; i++) {
      const [t] = await q.query<{ balance: number; weekly: number; payee: number | null; name: string | null; blocked: string | null; frozen: boolean; active: boolean }>(
        `SELECT t.balance::float8 AS balance, t.weekly::float8 AS weekly, t.payee_id AS payee, COALESCE(a.username,u.discord_name) AS name, t.blocked, COALESCE(u.status='active',false) AS active,
                EXISTS (SELECT 1 FROM bank_freezes f WHERE f.roblox_id=a.roblox_id) AS frozen
           FROM treasury t LEFT JOIN users u ON u.id=t.payee_id LEFT JOIN roblox_accounts a ON a.user_id=u.id WHERE t.next_at <= now()`,
      );
      if (!t) break;
      const blocked = !t.payee || !t.active ? "ยังไม่ได้กำหนดผู้รับงบที่บัญชีใช้งานได้" : t.frozen ? FROZEN_TEXT : t.balance < t.weekly ? "เงินในกองทุนหลักไม่พอ รอเจ้าของเติม" : null;
      if (blocked) {
        await q.query("UPDATE treasury SET blocked=$1", [blocked]);
        if (blocked !== t.blocked) out.push({ amount: t.weekly, blocked });
        break;
      }
      const [due] = await q.query<{ left: number }>(
        "UPDATE treasury SET balance=balance-weekly, blocked=NULL RETURNING balance::float8 AS left",
      );
      const after = await addFund(q, t.payee!, t.weekly);
      await q.query(
        `INSERT INTO fund_entries (kind,from_name,to_id,to_name,amount,category,reason,period,from_after,to_after,done_at)
         SELECT 'weekly',$1,$2,$3,$4,'งบประจำสัปดาห์','ระบบโอนอัตโนมัติทุกวันพฤหัส 00:00 น.',(next_at AT TIME ZONE 'Asia/Bangkok')::date,$5,$6,now() FROM treasury`,
        [FUND_NAME, t.payee, t.name, t.weekly, due!.left, after],
      );
      await q.query("UPDATE treasury SET next_at=next_at + interval '7 days'");
      await stamp(q);
      await audit(q, { actorId: null, source: "system", action: "fund.weekly", targetId: t.payee, detail: { item: baht(t.weekly) } });
      out.push({ userId: t.payee!, amount: t.weekly });
    }
    return out;
  });
  for (const e of events) {
    if (e.userId) await notify(deps, e.userId, `งบประจำสัปดาห์ ${baht(e.amount)} เข้าบัญชีกองทุนของคุณแล้ว`, "จัดสรรได้ที่เว็บ หน้ากองทุนและจ่ายเงินเดือน");
    else await tellOwners(deps, "treasury", "⚠️ **งบประจำสัปดาห์ยังไม่ออก**", e.blocked!);
  }
}

const addFund = async (q: Queryable, userId: number, amount: number) =>
  (await q.query<{ balance: number }>(
    `INSERT INTO fund_accounts (user_id,balance) VALUES ($1,$2) ON CONFLICT (user_id) DO UPDATE SET balance=fund_accounts.balance+$2 RETURNING balance::float8 AS balance`,
    [userId, amount],
  ))[0]!.balance;
const stamp = (q: Queryable) => q.query(`UPDATE fund_entries SET receipt=${RECEIPT} WHERE receipt IS NULL`);

// ---------- คิดเงินเดือน ----------
export interface SalaryRow extends SalaryFacts {
  id: number; name: string; robloxId: string | null; rank: string | null; tier: SalaryTier; level: number; rate: number; percent: number; amount: number; paid: boolean;
}
export async function salaryRows(q: Queryable, where: string, params: unknown[]): Promise<SalaryRow[]> {
  const rows = await q.query<Omit<SalaryRow, "percent" | "amount">>(
    `SELECT u.id, COALESCE(a.username,u.discord_name) AS name, a.roblox_id AS "robloxId", r.name AS rank, COALESCE(r.tier,'private') AS tier, s.amount AS rate,
            CASE WHEN u.status='active' THEN COALESCE((SELECT max(o.level) FROM user_roles ur JOIN roles o ON o.id=ur.role_id WHERE ur.user_id=u.id AND ur.team_scope=''),0) ELSE 0 END::int AS level,
            u.status='active' AS active, a.roblox_id IS NOT NULL AS roblox, u.discord_id IS NOT NULL AND u.in_guild IS NOT FALSE AS discord,
            EXISTS (SELECT 1 FROM id_cards c WHERE c.user_id=u.id AND c.kind='main' AND c.ready_at <= now() AND c.expires_at > now() AND c.revoked_at IS NULL AND c.frozen_at IS NULL) AS card,
            EXISTS (SELECT 1 FROM bank_freezes f WHERE f.roblox_id=a.roblox_id) AS frozen,
            (SELECT count(DISTINCT (g.occurred_at AT TIME ZONE 'Asia/Bangkok')::date)::int FROM game_feed g WHERE g.kind='join' AND g.actor_id=a.roblox_id AND g.occurred_at > now() - interval '7 days') AS days,
            (SELECT COALESCE(sum(p.amount),0)::int FROM point_entries p WHERE p.user_id=u.id AND p.created_at > now() - interval '7 days') AS points,
            (SELECT count(*)::int FROM training_applications t WHERE t.user_id=u.id AND t.attendance='present' AND t.checked_at > now() - interval '7 days') AS trainings,
            (SELECT count(*)::int FROM assignment_members m WHERE m.user_id=u.id AND m.status='approved' AND m.reviewed_at > now() - interval '7 days') AS tasks,
            GREATEST(0, ${CONDUCT_MAX} - (SELECT COALESCE(sum(c.amount),0)::int FROM conduct_entries c WHERE c.user_id=u.id AND c.revoked_at IS NULL
              AND c.created_at >= date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok') AT TIME ZONE 'Asia/Bangkok')) AS conduct,
            EXISTS (SELECT 1 FROM scout_certifications k WHERE k.user_id=u.id AND k.roblox_id=a.roblox_id) AS scout,
            EXISTS (SELECT 1 FROM fund_entries e WHERE e.to_id=u.id AND e.kind='salary' AND e.period=${PERIOD} AND e.status <> 'rejected') AS paid
       FROM users u LEFT JOIN roblox_accounts a ON a.user_id=u.id LEFT JOIN ranks r ON r.id=u.rank_id JOIN salary_rates s ON s.tier=COALESCE(r.tier,'private')
      WHERE ${where}`,
    params,
  );
  return rows.map((r) => ({ ...r, percent: salaryPercent(r), amount: salaryAmount(r.rate, r.level, r) }));
}

const rates = (q: Queryable) => q.query<{ tier: SalaryTier; amount: number }>("SELECT tier, amount FROM salary_rates ORDER BY amount");

export async function mySalary(db: Db, userId: number) {
  const [[me], slips, table, [t]] = await Promise.all([
    salaryRows(db, "u.id=$1", [userId]),
    db.query<Receipt>(`${VIEW} WHERE e.to_id=$1 AND e.kind IN ('salary','bonus') AND e.status='done' ORDER BY e.id DESC LIMIT 30`, [userId]),
    rates(db),
    db.query<{ nextAt: string }>('SELECT next_at AS "nextAt" FROM treasury'),
  ]);
  return { me: me!, position: positionPay(me!.level), slips, rates: table, nextAt: t!.nextAt };
}

// ---------- หน้ากองทุน (800+) ----------
export async function fundPage(db: Db, a: Access) {
  requireDesk(a);
  const [[t], [mine], entries, waiting, staff, table, [pin]] = await Promise.all([
    db.query<{ balance: number; weekly: number; nextAt: string; payeeId: number | null; payee: string | null; blocked: string | null }>(
      `SELECT t.balance::float8 AS balance, t.weekly::float8 AS weekly, t.next_at AS "nextAt", t.payee_id AS "payeeId", COALESCE(a.username,u.discord_name) AS payee, t.blocked
         FROM treasury t LEFT JOIN users u ON u.id=t.payee_id LEFT JOIN roblox_accounts a ON a.user_id=u.id`,
    ),
    db.query<{ balance: number }>("SELECT balance::float8 AS balance FROM fund_accounts WHERE user_id=$1", [a.userId]),
    db.query<Receipt>(`${VIEW} WHERE e.status <> 'waiting' ORDER BY e.id DESC LIMIT 60`),
    db.query<Receipt>(`${VIEW} WHERE e.status='waiting' ORDER BY e.id`),
    db.query<{ id: number; name: string; balance: number; frozen: boolean }>(
      `SELECT u.id, COALESCE(a.username,u.discord_name) AS name, COALESCE(f.balance,0)::float8 AS balance, EXISTS (SELECT 1 FROM bank_freezes z WHERE z.roblox_id=a.roblox_id) AS frozen
         FROM users u LEFT JOIN roblox_accounts a ON a.user_id=u.id LEFT JOIN fund_accounts f ON f.user_id=u.id
        WHERE u.status='active' AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=u.id AND ur.team_scope='' AND r.level >= $1)
        ORDER BY f.balance DESC NULLS LAST, u.id`,
      [FUND_LEVEL],
    ),
    rates(db),
    db.query("SELECT 1 FROM id_card_pins WHERE user_id=$1 AND NOT must_change", [a.userId]),
  ]);
  return {
    treasury: t!, myId: a.userId, isOwner: a.isOwner, balance: mine?.balance ?? 0, hasPin: !!pin, entries, staff, rates: table, now: Date.now(),
    waiting: waiting.map((e) => ({ ...e, canDecide: e.fromId !== a.userId && e.toId !== a.userId })),
  };
}

export async function payroll(db: Db, a: Access, search: string) {
  requireDesk(a);
  const rows = await salaryRows(db, "u.status='active' AND ($1='' OR u.discord_name ILIKE $1 OR a.username ILIKE $1)", [search && `%${search.replace(/[\\%_]/g, "\\$&")}%`]);
  const order = (r: SalaryRow) => (r.paid ? 2 : r.amount ? 0 : 1);
  return rows.sort((x, y) => order(x) - order(y) || y.amount - x.amount).slice(0, 200);
}

// ---------- โอนและจ่าย ----------
const text = (max: number) => z.string().trim().max(max);
export const paySchema = z.object({
  requestId: z.guid(),
  kind: z.enum(["fund", "salary", "bonus"]),
  to: z.array(z.number().int().positive().max(2_147_483_647)).min(1).max(MAX_PAYROLL),
  amount: z.number().int().positive().max(FUND_TRANSFER_MAX).default(1),
  category: text(60).default(""),
  reason: text(400).default(""),
  document: text(80).default(""),
  pin: pinSchema,
});
export type PayInput = z.infer<typeof paySchema>;

export async function pay(deps: SalaryDeps, a: Access, input: PayInput): Promise<Receipt[]> {
  const { db } = deps;
  requireDesk(a);
  const to = [...new Set(input.to)];
  const { kind } = input;
  const done = () => db.query<Receipt>(`${VIEW} WHERE e.request_id=$1 AND e.from_id=$2 ORDER BY e.id`, [input.requestId, a.userId]);
  if (kind !== "salary") {
    if (to.length > 1) throw new ActionError(400, "โอนได้ครั้งละหนึ่งคน");
    if (kind === "bonus" && input.amount > BONUS_MAX) throw new ActionError(400, `เงินช่วยเหลือครั้งละไม่เกิน ${baht(BONUS_MAX)}`);
    const rule = fundRules(input.amount);
    if (!([...(kind === "fund" ? FUND_PURPOSES : BONUS_PURPOSES)] as string[]).includes(input.category)) throw new ActionError(400, "เลือกหมวดรายจ่าย");
    if (input.reason.length < rule.reason) throw new ActionError(400, `ยอดนี้ต้องเขียนเหตุผลอย่างน้อย ${rule.reason} ตัวอักษร`);
    if (rule.document && input.document.length < 3) throw new ActionError(400, "ยอดนี้ต้องมีเลขที่หนังสืออ้างอิง");
  }
  if (to.includes(a.userId) && !(kind === "salary" && a.isOwner)) throw new ActionError(400, "จ่ายเงินให้ตัวเองไม่ได้");
  await requirePin(db, a.userId, input.pin);
  const old = await done();
  if (old.length) return old; // กดซ้ำหรือเน็ตหลุด: ใบเสร็จเดิม

  const waiting = kind === "fund" && fundRules(input.amount).approval && !a.isOwner;
  await db.tx(async (q) => {
    await lock(q);
    if ((await q.query("SELECT 1 FROM fund_entries WHERE request_id=$1 LIMIT 1", [input.requestId])).length) return;
    const people = await salaryRows(q, "u.id=ANY($1::int[])", [[...to, a.userId]]);
    const from = people.find((p) => p.id === a.userId)!;
    if (from.frozen) throw new ActionError(403, "บัญชีของคุณถูกอายัด โอนเงินกองทุนไม่ได้");
    for (const id of to) {
      const p = people.find((x) => x.id === id);
      if (!p || !p.active) throw new ActionError(404, "ไม่พบผู้รับ หรือบัญชียังใช้งานไม่ได้");
      if (p.frozen) throw new ActionError(409, `${FROZEN_TEXT} (${p.name})`);
      if (kind !== "fund" && !p.robloxId) throw new ActionError(409, `${p.name} ยังไม่ได้ผูกบัญชี Roblox จึงรับเงินในเกมไม่ได้`);
      if (kind === "salary" && p.paid) throw new ActionError(409, `${p.name} รับเงินเดือนงวดนี้แล้ว`);
      if (kind === "salary" && !p.amount) throw new ActionError(409, `${p.name} ยังไม่ผ่านเงื่อนไขรับเงินเดือน`);
      if (kind === "fund" && !((await loadAccess(q, id))!.level >= FUND_LEVEL)) throw new ActionError(409, `บัญชีกองทุนมีเฉพาะลำดับ ${FUND_LEVEL} ขึ้นไป`);
      if (kind === "bonus" && !a.isOwner) {
        const [day] = await q.query<{ sum: number }>("SELECT COALESCE(sum(amount),0)::float8 AS sum FROM fund_entries WHERE to_id=$1 AND kind='bonus' AND created_at > now() - interval '1 day'", [id]);
        if (day!.sum + input.amount > BONUS_MAX) throw new ActionError(409, `${p.name} รับเงินช่วยเหลือครบ ${baht(BONUS_MAX)} ต่อวันแล้ว`);
      }
      const amount = kind === "salary" ? p.amount : input.amount;
      const [left] = await q.query<{ balance: number }>("UPDATE fund_accounts SET balance=balance-$2 WHERE user_id=$1 AND balance >= $2 RETURNING balance::float8 AS balance", [a.userId, amount]);
      if (!left) throw new ActionError(409, "เงินในบัญชีกองทุนของคุณไม่พอ");
      const after = kind === "fund" && !waiting ? await addFund(q, id, amount) : null;
      if (kind !== "fund") await credit(q, { robloxId: p.robloxId!, username: p.name, amount, kind: "salary", note: kind === "salary" ? "เงินเดือน" : input.category });
      await q.query(
        `INSERT INTO fund_entries (request_id,kind,from_id,from_name,to_id,to_name,to_roblox,amount,category,reason,document,period,status,from_after,to_after,done_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,${kind === "salary" ? PERIOD : "NULL"},$12,$13,$14,${waiting ? "NULL" : "now()"})`,
        [
          input.requestId, kind, a.userId, from.name, id, p.name, p.robloxId, amount,
          kind === "salary" ? "เงินเดือนประจำสัปดาห์" : input.category,
          kind === "salary" ? `อัตรา ${baht(p.rate + positionPay(p.level))} × ผลงาน ${p.percent}%` : input.reason,
          input.document, waiting ? "waiting" : "done", left.balance, after,
        ],
      );
      await audit(q, { actorId: a.userId, source: "web", action: waiting ? "fund.request" : `fund.${kind}`, targetId: id, detail: { item: baht(amount), ...(kind !== "salary" && { reason: input.reason }) } });
    }
    await stamp(q);
  });
  const receipts = await done();
  if (waiting) await tellOwners(deps, "treasury", "🏦 **คำขอโอนกองทุนรออนุมัติ**", `${receipts[0]!.from} ขอโอนให้ ${receipts[0]!.to} ${baht(input.amount)}`);
  else {
    for (let i = 0; i < receipts.length; i += 10) await Promise.all(receipts.slice(i, i + 10).map((r) => tellPaid(deps, r)));
    if (kind !== "salary") await watchFund(deps, a.userId, to[0]!);
  }
  return receipts;
}

const tellPaid = (deps: SalaryDeps, r: Receipt) =>
  r.toId === null ? undefined
  : notify(deps, r.toId, r.kind === "fund" ? `ได้รับโอนเข้าบัญชีกองทุน ${baht(r.amount)}` : `${r.category} ${baht(r.amount)} จะเข้ากระเป๋าเมื่อคุณอยู่ในเกม`, `ใบเสร็จ ${r.receipt} จาก ${r.from}`);

/** คนที่สอง (800+) อนุมัติยอดใหญ่ ผู้โอนและผู้รับอนุมัติเองไม่ได้ */
export async function decideFund(deps: SalaryDeps, a: Access, id: number, ok: boolean, note: string): Promise<void> {
  const { db } = deps;
  requireDesk(a);
  const row = await db.tx(async (q) => {
    await lock(q);
    const [e] = await q.query<Receipt & { frozen: boolean }>(
      `SELECT x.*, EXISTS (SELECT 1 FROM bank_freezes f JOIN roblox_accounts r ON r.roblox_id=f.roblox_id WHERE r.user_id IN (x."fromId",x."toId")) AS frozen FROM (${VIEW} WHERE e.id=$1) x`, [id],
    );
    if (!e || e.status !== "waiting") throw new ActionError(409, "คำขอนี้ตัดสินไปแล้ว");
    if (e.fromId === a.userId || e.toId === a.userId) throw new ActionError(403, "ผู้โอนหรือผู้รับอนุมัติเองไม่ได้");
    if (ok && e.frozen) throw new ActionError(409, FROZEN_TEXT);
    const receiver = ok ? e.toId : e.fromId;
    if (ok && !(e.toId && ((await loadAccess(q, e.toId))?.level ?? 0) >= FUND_LEVEL)) throw new ActionError(409, `ผู้รับไม่ได้อยู่ลำดับ ${FUND_LEVEL} ขึ้นไปแล้ว`);
    const after = receiver ? await addFund(q, receiver, e.amount) : null;
    await q.query("UPDATE fund_entries SET status=$2, decided_by=$3, decide_note=$4, done_at=now(), to_after=$5 WHERE id=$1", [id, ok ? "done" : "rejected", a.userId, note, ok ? after : null]);
    await audit(q, { actorId: a.userId, source: "web", action: ok ? "fund.approve" : "fund.reject", targetId: e.toId, detail: { item: baht(e.amount), reason: note } });
    return e;
  });
  if (row.fromId) await notify(deps, row.fromId, `คำขอโอนกองทุน ${baht(row.amount)} ${ok ? "ได้รับอนุมัติ" : "ไม่ได้รับอนุมัติ เงินคืนเข้าบัญชีกองทุนแล้ว"}`, note);
  if (ok) {
    await tellPaid(deps, row);
    if (row.fromId && row.toId) await watchFund(deps, row.fromId, row.toId);
  }
}

// ---------- เจ้าของ ----------
export const topupSchema = z.object({ requestId: z.guid(), amount: z.number().int().min(-1_000_000_000).max(1_000_000_000).refine((n) => n !== 0), reason: text(300).min(5), pin: pinSchema });
export async function topup(deps: SalaryDeps, a: Access, input: z.infer<typeof topupSchema>): Promise<Receipt> {
  const { db } = deps;
  requireOwner(a);
  await requirePin(db, a.userId, input.pin);
  await db.tx(async (q) => {
    await lock(q);
    if ((await q.query("SELECT 1 FROM fund_entries WHERE request_id=$1", [input.requestId])).length) return;
    const [t] = await q.query<{ balance: number }>("UPDATE treasury SET balance=balance+$1::bigint WHERE balance+$1::bigint >= 0 RETURNING balance::float8 AS balance", [input.amount]);
    if (!t) throw new ActionError(409, "ลดเกินยอดที่มีในกองทุนไม่ได้");
    await q.query(
      `INSERT INTO fund_entries (request_id,kind,from_id,from_name,to_name,amount,category,reason,to_after,done_at)
       SELECT $1,$2,$3,COALESCE((SELECT username FROM roblox_accounts WHERE user_id=$3),(SELECT discord_name FROM users WHERE id=$3)),$4,$5,$6,$7,$8,now()`,
      [input.requestId, input.amount > 0 ? "topup" : "cut", a.userId, FUND_NAME, Math.abs(input.amount), input.amount > 0 ? "เติมกองทุนหลัก" : "ลดกองทุนหลัก", input.reason, t.balance],
    );
    await stamp(q);
    await audit(q, { actorId: a.userId, source: "web", action: input.amount > 0 ? "fund.topup" : "fund.cut", detail: { item: baht(Math.abs(input.amount)), reason: input.reason } });
  });
  await runWeekly(deps); // งวดที่ค้างเพราะเงินไม่พอ ออกทันที
  return (await db.query<Receipt>(`${VIEW} WHERE e.request_id=$1`, [input.requestId]))[0]!;
}

const tier = z.enum(["private", "nco", "officer", "field", "general"]);
export const settingsSchema = z.object({
  weekly: z.number().int().min(1000).max(1_000_000_000).optional(),
  payeeId: z.number().int().positive().max(2_147_483_647).optional(),
  rates: z.partialRecord(tier, z.number().int().min(0).max(1_000_000)).optional(),
  pin: pinSchema,
});
export async function setTreasury(deps: SalaryDeps, a: Access, input: z.infer<typeof settingsSchema>): Promise<void> {
  const { db } = deps;
  requireOwner(a);
  await requirePin(db, a.userId, input.pin);
  if (input.payeeId && ((await loadAccess(db, input.payeeId))?.level ?? 0) < FUND_LEVEL) throw new ActionError(409, `ผู้รับงบต้องอยู่ลำดับ ${FUND_LEVEL} ขึ้นไป`);
  await db.tx(async (q) => {
    await lock(q);
    await q.query("UPDATE treasury SET weekly=COALESCE($1,weekly), payee_id=COALESCE($2,payee_id)", [input.weekly ?? null, input.payeeId ?? null]);
    for (const [key, amount] of Object.entries(input.rates ?? {})) await q.query("UPDATE salary_rates SET amount=$2 WHERE tier=$1", [key, amount]);
    await audit(q, {
      actorId: a.userId, source: "web", action: "fund.settings", targetId: input.payeeId,
      detail: { item: [input.weekly && `งบสัปดาห์ละ ${baht(input.weekly)}`, input.payeeId && "เปลี่ยนผู้รับงบ", input.rates && "ปรับอัตราเงินเดือน"].filter(Boolean).join(", ") },
    });
  });
  await runWeekly(deps);
}
