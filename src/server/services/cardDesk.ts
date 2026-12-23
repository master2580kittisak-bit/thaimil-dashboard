/**
 * หลังบ้านบัตรและธนาคาร (800+): ค้นคน เปิดเลขบัตร อายัดบัตร อายัดเงินธนาคาร
 * และคำร้องเรื่องรหัส 6 หลัก รหัสเก็บเป็นค่าแฮช ไม่มีใครอ่านรหัสเดิมได้ สิ่งที่ออกให้คือรหัสใหม่เท่านั้น
 *   access: 800+ ยื่น > 800+ อีกคนรับรอง > เจ้าของอนุมัติ > ผู้ยื่นยืนยันด้วยรหัสของตัวเอง ได้รหัสชั่วคราวใช้เปิดเลขบัตรคนนั้น
 *   reset:  เจ้าของบัตรยื่น > เจ้าของแมพอนุมัติ > เจ้าของบัตรรับรหัสเริ่มต้นบนเว็บ แล้วตั้งรหัสใหม่
 */
import { randomInt } from "node:crypto";
import type { Db, Queryable } from "../db/index.js";
import { loadAccess, MAP_OWNER_ROBLOX_ID, outranks, type Access } from "./access.js";
import { logActivity } from "./activity.js";
import { audit } from "./audit.js";
import { account, history } from "./bank.js";
import { ActionError } from "./errors.js";
import { easyPin, hasPin, KIND_NAME, notify, nudge, ownerOf, requirePin, validNumber, VIEW, type CardDeps, type CardView } from "./idCards.js";
import { CARD_REVOKE_LEVEL } from "./levels.js";
import { hashPassword } from "./robloxLogin.js";

/** รหัสชั่วคราวและช่วงเวลากดรับ หลังเจ้าของอนุมัติ */
export const ACCESS_MINUTES = 30;
const WAIT = "7 days";

export const requireDesk = (a: Access) => {
  if (a.status !== "active" || !(a.isOwner || a.level >= CARD_REVOKE_LEVEL)) throw new ActionError(403, `หลังบ้านบัตรเปิดให้ลำดับ ${CARD_REVOKE_LEVEL} ขึ้นไป`);
};
export async function manage(q: Queryable, a: Access, userId: number) {
  requireDesk(a);
  const target = await loadAccess(q, userId);
  if (!target) throw new ActionError(404, "ไม่พบสมาชิก");
  if (!outranks(a, target)) throw new ActionError(403, "จัดการได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");
}
export const requireOwner = (a: Access) => {
  if (!a.isOwner) throw new ActionError(403, "เฉพาะเจ้าของเท่านั้น");
};

async function person(q: Queryable, userId: number) {
  const [u] = await q.query<{ id: number; name: string; robloxId: string | null; roblox: string | null; status: string; rank: string | null; inDiscord: boolean }>(
    `SELECT u.id, u.discord_name AS name, a.roblox_id AS "robloxId", a.username AS roblox, u.status, r.name AS rank, u.discord_id IS NOT NULL AS "inDiscord"
       FROM users u LEFT JOIN roblox_accounts a ON a.user_id=u.id LEFT JOIN ranks r ON r.id=u.rank_id WHERE u.id=$1`,
    [userId],
  );
  if (!u) throw new ActionError(404, "ไม่พบสมาชิก");
  return u;
}

export async function deskSearch(db: Db, a: Access, text: string) {
  requireDesk(a);
  const digits = text.replace(/[\s-]/g, "");
  const byNumber = validNumber(digits);
  return db.query(
    `SELECT u.id, u.discord_name AS name, a.username AS roblox, r.name AS rank,
            (SELECT count(*)::int FROM id_cards c WHERE c.user_id=u.id AND c.ready_at <= now()) AS cards,
            EXISTS (SELECT 1 FROM id_cards c WHERE c.user_id=u.id AND c.frozen_at IS NOT NULL) AS "cardFrozen",
            EXISTS (SELECT 1 FROM bank_freezes f WHERE f.roblox_id=a.roblox_id) AS "bankFrozen"
       FROM users u LEFT JOIN roblox_accounts a ON a.user_id=u.id LEFT JOIN ranks r ON r.id=u.rank_id
      WHERE ${byNumber
        ? "EXISTS (SELECT 1 FROM id_cards c WHERE c.user_id=u.id AND c.number=$1)"
        : `($1 = '' OR u.discord_name ILIKE $1 OR a.username ILIKE $1
            OR EXISTS (SELECT 1 FROM id_cards c WHERE c.user_id=u.id AND concat_ws(' ', c.first_name, c.last_name) ILIKE $1))`}
      ORDER BY 7 DESC, 6 DESC, 5 DESC, u.id DESC LIMIT 30`,
    [byNumber ? digits : text && `%${text.replace(/[\\%_]/g, "\\$&")}%`],
  );
}

export async function deskMember(deps: CardDeps, a: Access, userId: number) {
  await manage(deps.db, a, userId);
  const { db } = deps;
  const user = await person(db, userId);
  const [cards, pin, bank, moves] = await Promise.all([
    db.query<CardView>(`${VIEW} WHERE c.user_id=$1 ORDER BY c.kind DESC`, [userId]),
    hasPin(db, userId),
    user.robloxId ? account(db, deps.cloud, user.robloxId).catch(() => null) : null,
    user.robloxId ? history(db, user.robloxId, 20) : [],
  ]);
  // Roblox ล่ม: ยังต้องเห็นว่าอายัดอยู่ไหม
  const [frozen] = user.robloxId ? await db.query<{ reason: string; at: string }>("SELECT reason, frozen_at AS at FROM bank_freezes WHERE roblox_id=$1", [user.robloxId]) : [];
  await logActivity(db, a.userId, "carddesk.view", { title: user.roblox ?? user.name });
  return { user, cards, hasPin: pin, bank: user.robloxId ? { ...bank, unavailable: !bank, frozen: frozen ?? null } : null, history: moves };
}

export async function deskNumber(db: Db, a: Access, cardId: number) {
  requireDesk(a);
  const owner = await ownerOf(db, cardId);
  await manage(db, a, owner.userId);
  const [c] = await db.query<{ number: string }>("SELECT number FROM id_cards WHERE id=$1", [cardId]);
  await audit(db, { actorId: a.userId, source: "web", action: "idcard.number", targetId: owner.userId, detail: { title: KIND_NAME[owner.kind], reason: "เปิดจากหลังบ้าน" } });
  return c!.number;
}

/** reason = null คือถอนอายัด */
export async function freezeCard(deps: CardDeps, a: Access, cardId: number, reason: string | null) {
  requireDesk(a);
  const owner = await ownerOf(deps.db, cardId);
  await manage(deps.db, a, owner.userId);
  await deps.db.tx(async (q) => {
    const rows = reason
      ? await q.query("UPDATE id_cards SET frozen_at=now(), frozen_by=$2, freeze_note=$3 WHERE id=$1 AND frozen_at IS NULL RETURNING 1", [cardId, a.userId, reason])
      : await q.query("UPDATE id_cards SET frozen_at=NULL, frozen_by=NULL, freeze_note='' WHERE id=$1 AND frozen_at IS NOT NULL RETURNING 1", [cardId]);
    if (!rows.length) throw new ActionError(409, reason ? "บัตรนี้ถูกอายัดอยู่แล้ว" : "บัตรนี้ไม่ได้ถูกอายัด");
    await audit(q, { actorId: a.userId, source: "web", action: reason ? "idcard.freeze" : "idcard.unfreeze", targetId: owner.userId, detail: { title: KIND_NAME[owner.kind], ...(reason && { reason }) } });
  });
  await notify(deps, owner.userId, `${KIND_NAME[owner.kind]}ของคุณ${reason ? "ถูกอายัด ใช้งานไม่ได้ชั่วคราว" : "ถอนอายัดแล้ว ใช้งานได้ตามปกติ"}`, reason ?? "");
}

export async function freezeBank(deps: CardDeps, a: Access, userId: number, reason: string | null) {
  await manage(deps.db, a, userId);
  const { robloxId } = await person(deps.db, userId);
  if (!robloxId) throw new ActionError(409, "คนนี้ยังไม่ได้ผูกบัญชี Roblox จึงไม่มีบัญชีธนาคาร");
  await deps.db.tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`bank:${robloxId}`]); // รอรายการโอนที่กำลังทำอยู่ให้จบก่อน
    const rows = reason
      ? await q.query("INSERT INTO bank_freezes (roblox_id,reason,frozen_by) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING 1", [robloxId, reason, a.userId])
      : await q.query("DELETE FROM bank_freezes WHERE roblox_id=$1 RETURNING 1", [robloxId]);
    if (!rows.length) throw new ActionError(409, reason ? "บัญชีนี้ถูกอายัดอยู่แล้ว" : "บัญชีนี้ไม่ได้ถูกอายัด");
    await audit(q, { actorId: a.userId, source: "web", action: reason ? "bank.freeze" : "bank.unfreeze", targetId: userId, detail: reason ? { reason } : {} });
  });
  await notify(deps, userId, reason ? "บัญชีธนาคารของคุณถูกอายัด โอนเงินไม่ได้ และเงินที่รอเข้าถูกพักไว้" : "บัญชีธนาคารของคุณถอนอายัดแล้ว เงินที่พักไว้จะเข้าตามปกติ", reason ?? "");
}

// ---------- คำร้องเรื่องรหัส 6 หลัก ----------
export type RequestStatus = "review" | "owner" | "approved" | "done" | "rejected" | "cancelled" | "expired";
export interface PinRequest {
  id: number;
  kind: "access" | "reset";
  status: RequestStatus;
  category: string;
  reason: string;
  matched: boolean | null;
  note: string;
  createdAt: string;
  expiresAt: string;
  requesterId: number;
  requester: string;
  targetId: number;
  target: string;
  endorser: string | null;
  decider: string | null;
}
const LIST = `SELECT p.id, p.kind, CASE WHEN p.status IN ('review','owner','approved') AND p.expires_at < now() THEN 'expired' ELSE p.status END AS status,
       p.category, p.reason, p.matched, p.note, p.created_at AS "createdAt", p.expires_at AS "expiresAt",
       p.requester_id AS "requesterId", r.discord_name AS requester, p.target_id AS "targetId", COALESCE(ta.username, t.discord_name) AS target,
       e.discord_name AS endorser, d.discord_name AS decider
  FROM pin_requests p JOIN users r ON r.id=p.requester_id JOIN users t ON t.id=p.target_id LEFT JOIN roblox_accounts ta ON ta.user_id=t.id
  LEFT JOIN users e ON e.id=p.endorsed_by LEFT JOIN users d ON d.id=p.decided_by`;

export async function deskRequests(db: Db, a: Access) {
  requireDesk(a);
  // คำร้องลืมรหัสเป็นเรื่องระหว่างเจ้าของบัตรกับเจ้าของแมพ
  return {
    items: await db.query<PinRequest>(`${LIST} WHERE $1::boolean OR p.kind='access' ORDER BY (p.status IN ('review','owner') AND p.expires_at > now()) DESC, p.id DESC LIMIT 60`, [a.isOwner]),
    isOwner: a.isOwner,
    me: a.userId,
  };
}
export const myReset = async (q: Queryable, userId: number) =>
  (await q.query<PinRequest>(`${LIST} WHERE p.kind='reset' AND p.target_id=$1 ORDER BY p.id DESC LIMIT 1`, [userId]))[0] ?? null;

const OPEN = "status IN ('review','owner','approved')";
interface Draft {
  kind: "access" | "reset";
  requesterId: number;
  targetId: number;
  category: string;
  reason: string;
  matched?: boolean;
  status: "review" | "owner" | "approved";
}
async function file(q: Queryable, r: Draft) {
  await q.query(`UPDATE pin_requests SET status='expired' WHERE ${OPEN} AND expires_at < now()`);
  const [row] = await q.query<{ id: number }>(
    `INSERT INTO pin_requests (kind,requester_id,target_id,category,reason,matched,status,decided_by,decided_at,expires_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,CASE WHEN $7='approved' THEN $2::int END,CASE WHEN $7='approved' THEN now() END,
             now() + CASE WHEN $7='approved' AND $1='access' THEN make_interval(mins => ${ACCESS_MINUTES}) ELSE interval '${WAIT}' END)
     ON CONFLICT DO NOTHING RETURNING id`,
    [r.kind, r.requesterId, r.targetId, r.category, r.reason, r.matched ?? null, r.status],
  );
  if (!row) throw new ActionError(409, "มีคำร้องเรื่องนี้ค้างอยู่แล้ว รอผลหรือยกเลิกอันเดิมก่อน");
  await audit(q, { actorId: r.requesterId, source: "web", action: `pin.${r.kind}`, targetId: r.targetId, detail: { title: r.category, reason: r.reason } });
  return row.id;
}

/** บอกเจ้าของว่ามีคำร้องรอ: ในเว็บเห็นที่หลังบ้านอยู่แล้ว ทาง DM เป็นตัวช่วย */
export async function tellOwners(deps: CardDeps & { baseUrl: string }, page: string, title: string, text: string) {
  const rows = await deps.db.query<{ id: string }>(
    `SELECT DISTINCT u.discord_id AS id FROM users u LEFT JOIN user_roles ur ON ur.user_id=u.id AND ur.team_scope='' LEFT JOIN roles r ON r.id=ur.role_id
       LEFT JOIN roblox_accounts a ON a.user_id=u.id
      WHERE u.discord_id IS NOT NULL AND u.status='active' AND (r.key='owner' OR a.roblox_id=$1)`,
    [MAP_OWNER_ROBLOX_ID],
  );
  await Promise.all(rows.map((o) => deps.sources.dm(o.id, `${title}\n${text}\n${deps.baseUrl}/?page=${page}`).catch((e: Error) => console.error("card dm:", e.message))));
}

export async function fileAccess(deps: CardDeps, a: Access, input: { userId: number; category: string; reason: string }) {
  await manage(deps.db, a, input.userId);
  if (input.userId === a.userId) throw new ActionError(409, "ถ้าลืมรหัสของตัวเอง ให้ยื่นที่หน้าบัตรประจำตัว");
  if (!(await hasPin(deps.db, input.userId))) throw new ActionError(409, "คนนี้ยังไม่ได้ทำบัตร จึงไม่มีรหัส");
  if (!a.isOwner && !(await hasPin(deps.db, a.userId))) throw new ActionError(409, "คุณต้องทำบัตรประจำตัวของตัวเองก่อน เพราะต้องใช้รหัสของคุณยืนยันตอนรับ");
  const id = await deps.db.tx((q) => file(q, { ...input, kind: "access", requesterId: a.userId, targetId: input.userId, status: a.isOwner ? "approved" : "review" }));
  return { id };
}

export async function fileReset(deps: CardDeps, baseUrl: string, userId: number, input: { category: string; reason: string; birthDate: string }) {
  if (!(await hasPin(deps.db, userId))) throw new ActionError(409, "คุณยังไม่ได้ตั้งรหัส ทำบัตรก่อน");
  const [card] = await deps.db.query<{ ok: boolean }>("SELECT birth_date = $2::date AS ok FROM id_cards WHERE user_id=$1 AND kind='main'", [userId, input.birthDate]);
  const matched = !!card?.ok;
  await deps.db.tx((q) => file(q, { ...input, kind: "reset", requesterId: userId, targetId: userId, matched, status: "owner" }));
  const { name } = await person(deps.db, userId);
  await tellOwners({ ...deps, baseUrl }, "carddesk", "📨 **คำร้องรออนุมัติ**", `${name.replace(/[*_`~|@<>]/g, "")} ลืมรหัส 6 หลัก (วันเกิดบนบัตร${matched ? "ตรง" : "ไม่ตรง"})`);
}

const take = async (q: Queryable, id: number) => {
  const [r] = await q.query<{ kind: "access" | "reset"; status: RequestStatus; requesterId: number; targetId: number; late: boolean }>(
    `SELECT kind, status, requester_id AS "requesterId", target_id AS "targetId", expires_at < now() AS late FROM pin_requests WHERE id=$1 FOR UPDATE`,
    [id],
  );
  if (!r) throw new ActionError(404, "ไม่พบคำร้อง");
  if (r.late && ["review", "owner", "approved"].includes(r.status)) throw new ActionError(409, "คำร้องนี้หมดเวลาแล้ว ต้องยื่นใหม่");
  return r;
};

/** ขั้นที่ 2: 800+ อีกคนรับรอง ผู้ยื่นและเจ้าของบัตรรับรองเองไม่ได้ */
export async function endorse(deps: CardDeps, baseUrl: string, a: Access, id: number) {
  requireDesk(a);
  const r = await deps.db.tx(async (q) => {
    const r = await take(q, id);
    if (r.status !== "review") throw new ActionError(409, "คำร้องนี้ไม่ได้รอการรับรอง");
    if (a.userId === r.requesterId || a.userId === r.targetId) throw new ActionError(403, "ต้องให้เจ้าหน้าที่คนอื่นเป็นผู้รับรอง");
    await manage(q, a, r.targetId);
    await q.query(`UPDATE pin_requests SET status='owner', endorsed_by=$2, endorsed_at=now(), expires_at=now() + interval '${WAIT}' WHERE id=$1`, [id, a.userId]);
    await audit(q, { actorId: a.userId, source: "web", action: "pin.endorse", targetId: r.targetId, detail: { title: `คำร้อง #${id}` } });
    return r;
  });
  const [from, to] = await Promise.all([person(deps.db, r.requesterId), person(deps.db, r.targetId)]);
  await tellOwners({ ...deps, baseUrl }, "carddesk", "📨 **คำร้องรออนุมัติ**", `${from.name.replace(/[*_`~|@<>]/g, "")} ขอรหัสเปิดบัตรของ ${(to.roblox ?? to.name).replace(/[*_`~|@<>]/g, "")} มีผู้รับรองแล้ว`);
}

/** ขั้นตัดสิน: เจ้าของเท่านั้น (ข้ามขั้นรับรองได้) ส่วนไม่อนุมัติ ผู้รับรองทำได้ตั้งแต่ขั้นแรก */
export async function decide(deps: CardDeps, a: Access, id: number, ok: boolean, note: string) {
  requireDesk(a);
  const r = await deps.db.tx(async (q) => {
    const r = await take(q, id);
    if (r.status !== "review" && r.status !== "owner") throw new ActionError(409, "คำร้องนี้ตัดสินไปแล้ว");
    if (ok || r.status === "owner") requireOwner(a);
    else await manage(q, a, r.targetId);
    await q.query(
      `UPDATE pin_requests SET status=$2, decided_by=$3, decided_at=now(), note=$4,
              expires_at=now() + CASE WHEN kind='access' THEN make_interval(mins => ${ACCESS_MINUTES}) ELSE interval '${WAIT}' END WHERE id=$1`,
      [id, ok ? "approved" : "rejected", a.userId, note],
    );
    await audit(q, { actorId: a.userId, source: "web", action: ok ? "pin.approve" : "pin.reject", targetId: r.targetId, detail: { title: `คำร้อง #${id}`, ...(note && { reason: note }) } });
    return r;
  });
  if (r.kind === "reset")
    await notify(deps, r.requesterId, ok ? "คำร้องลืมรหัสอนุมัติแล้ว เข้าเว็บหน้าบัตรประจำตัวเพื่อรับรหัสเริ่มต้น" : "คำร้องลืมรหัสไม่ผ่าน ดูเหตุผลบนเว็บ", note);
  else await notify(deps, r.requesterId, ok ? `คำร้องขอรหัสอนุมัติแล้ว กดรับบนเว็บภายใน ${ACCESS_MINUTES} นาที` : "คำร้องขอรหัสไม่ผ่าน ดูเหตุผลบนเว็บ", note);
}

export async function cancelRequest(db: Db, userId: number, id: number) {
  const rows = await db.query(`UPDATE pin_requests SET status='cancelled' WHERE id=$1 AND requester_id=$2 AND ${OPEN} RETURNING 1`, [id, userId]);
  if (!rows.length) throw new ActionError(409, "ยกเลิกคำร้องนี้ไม่ได้แล้ว");
}

/** เจ้าของออกรหัสเริ่มต้นให้โดยไม่ต้องรอคำร้อง */
export async function ownerReset(deps: CardDeps, a: Access, userId: number) {
  requireOwner(a);
  if (!(await hasPin(deps.db, userId))) throw new ActionError(409, "คนนี้ยังไม่ได้ทำบัตร จึงไม่มีรหัส");
  await deps.db.tx(async (q) => {
    await q.query(`UPDATE pin_requests SET status='cancelled' WHERE kind='reset' AND target_id=$1 AND ${OPEN}`, [userId]);
    const id = await file(q, { kind: "reset", requesterId: userId, targetId: userId, category: "เจ้าของออกรหัสให้", reason: "เจ้าของแมพสั่งออกรหัสเริ่มต้น", status: "approved" });
    await q.query("UPDATE pin_requests SET decided_by=$2 WHERE id=$1", [id, a.userId]);
    await audit(q, { actorId: a.userId, source: "web", action: "pin.approve", targetId: userId, detail: { title: `คำร้อง #${id}` } });
  });
  await notify(deps, userId, "เจ้าของแมพออกรหัสเริ่มต้นให้คุณแล้ว เข้าเว็บหน้าบัตรประจำตัวเพื่อรับรหัส");
}

const randomPin = () => {
  let pin: string;
  do pin = String(randomInt(1_000_000)).padStart(6, "0");
  while (easyPin(pin));
  return pin;
};

/** ขั้นสุดท้ายของ access: กดรับได้ครั้งเดียว */
export async function openAccess(deps: CardDeps, a: Access, id: number, pin: string) {
  requireDesk(a);
  const [r] = await deps.db.query<{ requesterId: number; targetId: number }>(`SELECT requester_id AS "requesterId", target_id AS "targetId" FROM pin_requests WHERE id=$1 AND kind='access'`, [id]);
  if (!r || r.requesterId !== a.userId) throw new ActionError(404, "ไม่พบคำร้องของคุณ");
  if (!a.isOwner) await requirePin(deps.db, a.userId, pin);
  const code = randomPin();
  const hash = await hashPassword(code);
  const expiresAt = await deps.db.tx(async (q) => {
    const now = await take(q, id);
    if (now.status !== "approved") throw new ActionError(409, "คำร้องนี้ยังไม่อนุมัติ หรือรับรหัสไปแล้ว");
    await manage(q, a, r.targetId); // ยศอาจเปลี่ยนระหว่างรอ
    await q.query("UPDATE pin_requests SET status='done', opened_at=now() WHERE id=$1", [id]);
    const [t] = await q.query<{ at: string }>(
      `INSERT INTO id_card_temp_codes (user_id,holder_id,hash,expires_at) VALUES ($1,$2,$3,now() + make_interval(mins => ${ACCESS_MINUTES}))
       ON CONFLICT (user_id) DO UPDATE SET holder_id=excluded.holder_id, hash=excluded.hash, expires_at=excluded.expires_at RETURNING expires_at AS at`,
      [r.targetId, a.userId, hash],
    );
    await audit(q, { actorId: a.userId, source: "web", action: "pin.open", targetId: r.targetId, detail: { title: `คำร้อง #${id}` } });
    return t!.at;
  });
  await notify(deps, r.targetId, "เจ้าหน้าที่ได้รับรหัสชั่วคราวเปิดเลขบัตรของคุณ ตามคำร้องที่เจ้าของแมพอนุมัติ");
  return { code, expiresAt };
}

/** เจ้าของบัตรรับรหัสเริ่มต้น กดซ้ำได้รหัสใหม่จนกว่าจะตั้งรหัสเอง */
export async function openReset(deps: CardDeps, userId: number) {
  const code = randomPin();
  const hash = await hashPassword(code);
  await deps.db.tx(async (q) => {
    const [r] = await q.query<{ id: number }>("SELECT id FROM pin_requests WHERE kind='reset' AND target_id=$1 AND status='approved' AND expires_at > now() FOR UPDATE", [userId]);
    if (!r) throw new ActionError(409, "ยังไม่มีคำร้องที่อนุมัติ หรือหมดเวลารับแล้ว");
    await q.query("UPDATE pin_requests SET opened_at=now() WHERE id=$1", [r.id]);
    await q.query("UPDATE id_card_pins SET hash=$2, must_change=true, failed=0, locked_until=NULL WHERE user_id=$1", [userId, hash]);
    await audit(q, { actorId: userId, source: "web", action: "pin.starter", targetId: userId });
  });
  await nudge(deps, [userId]);
  return { code };
}
