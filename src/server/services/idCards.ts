/**
 * บัตรประจำตัวทหารสยาม (ของเล่นบทบาทในเกม ไม่ใช่บัตรราชการ)
 * เลขบัตร: ส่งออกจากเซิร์ฟเวอร์เมื่อใส่รหัสล็อกบัตรถูกต้อง หรือหลังบ้าน 800+ เปิดดู (cardDesk.ts บันทึกทุกครั้ง)
 * เวลาทำบัตร: ตัดสินจาก ready_at ในฐานข้อมูล ปิดเว็บระหว่างรอได้ ข้ามเวลาไม่ได้
 */
import { randomInt } from "node:crypto";
import { z } from "zod";
import type { Db, Queryable } from "../db/index.js";
import { loadAccess, outranks, type Access } from "./access.js";
import { logActivity } from "./activity.js";
import { audit } from "./audit.js";
import { account } from "./bank.js";
import { ActionError } from "./errors.js";
import { BLOODS, canCheckCards, CARD_MINUTES, CARD_REVOKE_LEVEL, GENDERS } from "./levels.js";
import type { OpenCloud } from "./openCloud.js";
import { processImage } from "./profile.js";
import { checkPassword, hashPassword } from "./robloxLogin.js";

export const GAME_IDCARD_PATH = "/api/game-link/idcard";
export const CARD_TOPIC = "IdCard";
export const PIN_TRIES = 5;
export const PIN_LOCK_MINUTES = 15;
/** เวลาหลังกด "เริ่มตรวจ" ที่ต้องเข้าแมพ */
const MAP_WINDOW = "30 minutes";
/** ตรวจผ่านแล้วใช้ได้นานเท่านี้ */
const MAP_VALID = "24 hours";
const PHOTO = { width: 480, height: 600 };

export type CardKind = "main" | "discord";
export const KIND_NAME: Record<CardKind, string> = { main: "บัตรประจำตัว (หลัก)", discord: "บัตรประจำตัวดิสคอร์ด" };

/** แหล่งข้อมูลภายนอก แยกไว้ให้เทสต์ใส่ของปลอมได้ */
export interface CardSources {
  /** รูปตัวละคร Roblox ครึ่งตัว */
  avatar(robloxId: string): Promise<Buffer>;
  /** สมาชิกในเซิร์ฟเวอร์ Discord ตอนนี้ (null = ไม่อยู่) */
  member(discordId: string): Promise<{ joinedAt: string; avatar: Buffer } | null>;
  /** ส่งข้อความส่วนตัว (คนปิดรับ DM จะส่งไม่ถึง ผู้เรียกต้องไม่พึ่งทางนี้ทางเดียว) */
  dm(discordId: string, content: string): Promise<void>;
  /** รูปที่แนบมากับข้อความ Discord */
  attachment(url: string): Promise<Buffer>;
}
export interface CardDeps {
  db: Db;
  cloud: Pick<OpenCloud, "readEntry" | "publish">;
  sources: CardSources;
}

// ---------- ข้อมูลที่กรอก ----------
const name = z.string().trim().regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]{0,29}$/u);
/** YYYY-MM-DD ที่มีอยู่จริง อายุตัวละคร 7 ถึง 100 ปี */
const birth = z.string().refine((s) => {
  const t = Date.parse(`${s}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(t) || !new Date(t).toISOString().startsWith(s)) return false;
  const years = (Date.now() - t) / 31_557_600_000;
  return years >= 7 && years <= 100;
});
export const cardDataSchema = z.object({ firstName: name, lastName: name, birthDate: birth, gender: z.enum(GENDERS), blood: z.enum(BLOODS), province: name });
export type CardData = z.infer<typeof cardDataSchema>;

export const pinSchema = z.string().regex(/^\d{6}$/);
export const easyPin = (pin: string) => /^(\d)\1{5}$/.test(pin) || "01234567890".includes(pin) || "09876543210".includes(pin);

// ---------- เลขบัตร ----------
/** หลักตรวจสอบแบบบัตรจริง */
const realCheck = (d12: string) => (11 - ([...d12].reduce((s, d, i) => s + Number(d) * (13 - i), 0) % 11)) % 10;
/**
 * 13 หลัก ขึ้นต้นด้วย 9 และหลักสุดท้ายเลื่อนจากสูตรจริง 5
 * จึงไม่มีทางตรงกับเลขบัตรประชาชนของคนจริง และยังตรวจได้ว่าพิมพ์ผิดหรือไม่
 */
export function makeNumber(kind: CardKind): string {
  const body = `9${kind === "main" ? 1 : 2}${String(randomInt(10 ** 10)).padStart(10, "0")}`;
  return body + ((realCheck(body) + 5) % 10);
}
export const validNumber = (n: string) => /^9[12]\d{11}$/.test(n) && Number(n[12]) === (realCheck(n.slice(0, 12)) + 5) % 10;

// ---------- รหัสล็อกบัตร ----------
export async function hasPin(q: Queryable, userId: number) {
  return (await q.query("SELECT 1 FROM id_card_pins WHERE user_id=$1", [userId])).length > 0;
}

/**
 * นับครั้งก่อนตรวจ ยิงพร้อมกันหลายคำขอก็ข้ามเพดานไม่ได้
 * starter = ยอมรับรหัสเริ่มต้นที่ระบบออกให้ (ใช้ตอนตั้งรหัสใหม่เท่านั้น)
 * viewerId = คนที่ถือรหัสชั่วคราวจากคำร้องที่อนุมัติแล้ว
 */
export async function requirePin(db: Db, userId: number, pin: string, opt: { starter?: boolean; viewerId?: number } = {}): Promise<void> {
  const [row] = await db.query<{ hash: string; must_change: boolean }>(
    `UPDATE id_card_pins SET
            failed = CASE WHEN locked_until IS NULL THEN failed + 1 ELSE 1 END,
            locked_until = CASE WHEN locked_until IS NULL AND failed + 1 >= $2 THEN now() + make_interval(mins => $3) END
      WHERE user_id=$1 AND (locked_until IS NULL OR locked_until < now()) RETURNING hash, must_change`,
    [userId, PIN_TRIES, PIN_LOCK_MINUTES],
  );
  if (!row) {
    if (await hasPin(db, userId)) throw new ActionError(429, `ใส่รหัสผิดหลายครั้ง บัตรล็อกชั่วคราว ลองใหม่ใน ${PIN_LOCK_MINUTES} นาที`);
    throw new ActionError(409, "ยังไม่ได้ตั้งรหัสล็อกบัตร");
  }
  const own = pinSchema.safeParse(pin).success && (await checkPassword(pin, row.hash));
  if (!own) {
    const [temp] = opt.viewerId
      ? await db.query<{ hash: string }>("SELECT hash FROM id_card_temp_codes WHERE user_id=$1 AND holder_id=$2 AND expires_at > now()", [userId, opt.viewerId])
      : [];
    if (!temp || !(await checkPassword(pin, temp.hash))) throw new ActionError(403, "รหัสล็อกบัตรไม่ถูกต้อง");
  }
  await db.query("UPDATE id_card_pins SET failed=0, locked_until=NULL WHERE user_id=$1", [userId]);
  if (own && row.must_change && !opt.starter) throw new ActionError(409, "นี่คือรหัสเริ่มต้น เข้าเว็บหน้าบัตรประจำตัว แล้วตั้งรหัสใหม่ของคุณเองก่อน");
}

const newPin = async (pin: string) => {
  if (!pinSchema.safeParse(pin).success) throw new ActionError(400, "รหัสล็อกบัตรต้องเป็นตัวเลข 6 หลัก");
  if (easyPin(pin)) throw new ActionError(400, "รหัสนี้เดาง่ายเกินไป อย่าใช้เลขเรียงหรือเลขซ้ำ");
  return hashPassword(pin);
};

/** เปลี่ยนด้วยรหัสเดิมหรือรหัสเริ่มต้น ลืมรหัสต้องยื่นคำร้อง (cardDesk.ts) */
export async function changePin(db: Db, userId: number, next: string, current: string): Promise<void> {
  if (next === current) throw new ActionError(400, "รหัสใหม่ต้องไม่ซ้ำรหัสเดิม");
  const hash = await newPin(next);
  await requirePin(db, userId, current, { starter: true });
  await db.tx(async (q) => {
    await q.query("UPDATE id_card_pins SET hash=$2, failed=0, locked_until=NULL, must_change=false WHERE user_id=$1", [userId, hash]);
    // ตั้งรหัสเองแล้ว คำร้องเดิมใช้ออกรหัสเริ่มต้นอีกไม่ได้
    await q.query("UPDATE pin_requests SET status='done' WHERE target_id=$1 AND kind='reset' AND status='approved'", [userId]);
    await audit(q, { actorId: userId, source: "web", action: "idcard.pin", targetId: userId });
  });
}

// ---------- ขั้นตอนก่อนทำบัตร ----------
export interface Step {
  key: "active" | "roblox" | "map" | "discord" | "main";
  label: string;
  ok: boolean;
  hint: string;
}
interface Person {
  status: string;
  discordId: string | null;
  inGuild: boolean | null;
  robloxId: string | null;
  username: string | null;
  mapAt: Date | null;
  checking: boolean;
  hasMain: boolean;
  photoAt: Date | null;
}
async function person(q: Queryable, userId: number): Promise<Person> {
  const [p] = await q.query<Person>(
    `SELECT u.status, u.discord_id AS "discordId", u.in_guild AS "inGuild", a.roblox_id AS "robloxId", a.username,
            CASE WHEN d.map_at > now() - interval '${MAP_VALID}' THEN d.map_at END AS "mapAt",
            COALESCE(d.started_at > now() - interval '${MAP_WINDOW}', false) AS checking, d.photo_at AS "photoAt",
            EXISTS (SELECT 1 FROM id_cards c WHERE c.user_id=u.id AND c.kind='main' AND c.revoked_at IS NULL AND c.frozen_at IS NULL AND c.ready_at <= now()) AS "hasMain"
       FROM users u LEFT JOIN roblox_accounts a ON a.user_id=u.id LEFT JOIN id_card_drafts d ON d.user_id=u.id WHERE u.id=$1`,
    [userId],
  );
  if (!p) throw new ActionError(404, "ไม่พบบัญชี");
  return p;
}

function stepsOf(p: Person): Record<CardKind, Step[]> {
  return {
    main: [
      { key: "active", label: "บัญชีเว็บเปิดใช้งานแล้ว", ok: p.status === "active", hint: "ทำขั้นตอนในหน้าโปรไฟล์ให้ครบก่อน" },
      { key: "roblox", label: "ผูกบัญชี Roblox", ok: !!p.robloxId, hint: "ผูกได้ที่หน้าโปรไฟล์" },
      { key: "map", label: "ยืนยันตัวในแมพทหารสยาม", ok: !!p.mapAt, hint: "กดเริ่มตรวจ แล้วเข้าแมพด้วยบัญชีที่ผูกไว้" },
    ],
    discord: [
      { key: "active", label: "บัญชีเว็บเปิดใช้งานแล้ว", ok: p.status === "active", hint: "ทำขั้นตอนในหน้าโปรไฟล์ให้ครบก่อน" },
      { key: "discord", label: "อยู่ในเซิร์ฟเวอร์ Discord ทหารสยาม", ok: !!p.discordId && p.inGuild !== false, hint: p.discordId ? "เข้าเซิร์ฟเวอร์ Discord ก่อน" : "เชื่อม Discord ที่หน้าโปรไฟล์ก่อน" },
      { key: "main", label: "มีบัตรประจำตัว (หลัก)", ok: p.hasMain, hint: "ทำบัตรหลักให้เสร็จก่อน" },
    ],
  };
}

export async function startMapCheck(db: Db, userId: number): Promise<void> {
  const p = await person(db, userId);
  if (p.status !== "active" || !p.robloxId) throw new ActionError(409, "ทำขั้นตอนก่อนหน้าให้ครบก่อน");
  await db.query(
    `INSERT INTO id_card_drafts (user_id,started_at) VALUES ($1,now())
     ON CONFLICT (user_id) DO UPDATE SET started_at=now()`,
    [userId],
  );
}

/** ดูว่าเข้าแมพจริงหรือยัง: จากบันทึกเข้าเกม หรือจากที่เซิร์ฟเวอร์เกมรายงานตัวผู้เล่น (gameCards) */
async function mapCheck(deps: CardDeps, userId: number, p: Person): Promise<Person> {
  if (p.mapAt || !p.checking || !p.robloxId) return p;
  const [feed] = await deps.db.query<{ joined: boolean; alive: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM game_feed f, id_card_drafts d WHERE d.user_id=$1 AND f.kind='join' AND f.actor_id=$2 AND f.occurred_at > d.started_at - interval '10 minutes') AS joined,
            EXISTS (SELECT 1 FROM game_feed WHERE kind='join' AND occurred_at > now() - interval '24 hours') AS alive`,
    [userId, p.robloxId],
  );
  // บันทึกเข้าเกมเงียบทั้งวัน (แมพรุ่นเก่าหรือเกมปิดอยู่): ใช้ข้อมูลที่แมพเคยบันทึกไว้แทน จะได้ไม่มีใครติดค้าง
  const ok = feed!.joined || (!feed!.alive && (await account(deps.db, deps.cloud, p.robloxId).then((a) => a.money !== null, () => false)));
  if (!ok) return p;
  await deps.db.query("UPDATE id_card_drafts SET map_at=now() WHERE user_id=$1", [userId]);
  return { ...p, mapAt: new Date() };
}

// ---------- อ่านบัตร ----------
export interface CardView {
  id: number;
  kind: CardKind;
  status: "making" | "active" | "expired" | "revoked" | "suspended" | "frozen";
  firstName: string;
  lastName: string;
  birthDate: string | null;
  gender: string;
  blood: string;
  province: string;
  rank: string | null;
  team: string | null;
  roblox: string | null;
  robloxId: string | null;
  discordName: string;
  memberSince: string | null;
  photo: number;
  requestedAt: string;
  readyAt: string;
  expiresAt: string;
  revokeNote: string;
  freezeNote: string;
  /** ลงลายมือชื่อรับเอกสารเชื่อม Discord แล้ว และบัตรยังเป็นใบเดียวกับที่สแกน */
  verified: boolean;
}
// ไม่มีเลขบัตรและรหัส QR ในชุดนี้โดยตั้งใจ
export const VIEW = `SELECT c.id, c.kind,
       CASE WHEN c.revoked_at IS NOT NULL THEN 'revoked' WHEN u.status='suspended' THEN 'suspended' WHEN c.frozen_at IS NOT NULL THEN 'frozen' WHEN c.ready_at > now() THEN 'making'
            WHEN c.expires_at < now() THEN 'expired' ELSE 'active' END AS status,
       c.first_name AS "firstName", c.last_name AS "lastName", to_char(c.birth_date,'YYYY-MM-DD') AS "birthDate", c.gender, c.blood, c.province,
       r.name AS rank, u.primary_team AS team, a.username AS roblox, a.roblox_id AS "robloxId", u.discord_name AS "discordName",
       c.member_since AS "memberSince", floor(extract(epoch FROM c.photo_at)*1000)::float8 AS photo,
       c.requested_at AS "requestedAt", c.ready_at AS "readyAt", c.expires_at AS "expiresAt", c.revoke_note AS "revokeNote", c.freeze_note AS "freezeNote",
       EXISTS (SELECT 1 FROM id_links l WHERE l.user_id=c.user_id AND l.stage='signed' AND c.qr IN (l.main_qr, l.discord_qr)) AS verified
  FROM id_cards c JOIN users u ON u.id=c.user_id LEFT JOIN ranks r ON r.id=u.rank_id LEFT JOIN roblox_accounts a ON a.user_id=u.id`;

export const cardsOf = (q: Queryable, userId: number) => q.query<CardView>(`${VIEW} WHERE c.user_id=$1 ORDER BY c.kind DESC`, [userId]);

export async function myCards(deps: CardDeps, userId: number) {
  await issueDue(deps);
  const p = await mapCheck(deps, userId, await person(deps.db, userId));
  const [cards, [pin], qrs, notices] = await Promise.all([
    cardsOf(deps.db, userId),
    deps.db.query<{ starter: boolean }>("SELECT must_change AS starter FROM id_card_pins WHERE user_id=$1", [userId]),
    deps.db.query<{ kind: CardKind; qr: string }>("SELECT kind, qr FROM id_cards WHERE user_id=$1", [userId]),
    unreadNotices(deps.db, userId),
  ]);
  return {
    steps: stepsOf(p),
    checking: p.checking && !p.mapAt,
    photo: p.photoAt ? new Date(p.photoAt).getTime() : null,
    hasPin: !!pin,
    /** ยังใช้รหัสเริ่มต้นที่ระบบออกให้ */
    starterPin: !!pin?.starter,
    qr: Object.fromEntries(qrs.map((r) => [r.kind, r.qr])) as Partial<Record<CardKind, string>>,
    notices,
    main: cards.find((c) => c.kind === "main") ?? null,
    discord: cards.find((c) => c.kind === "discord") ?? null,
    now: Date.now(),
  };
}

/** เลขของบัตรที่ใช้ได้ หรือหมดอายุแล้ว บัตรที่ถูกอายัดเปิดไม่ได้แม้รหัสถูก */
export async function revealNumber(db: Db, userId: number, kind: CardKind, pin: string, viewerId?: number): Promise<string> {
  const [card] = await db.query<{ number: string; frozen: boolean }>(
    "SELECT number, frozen_at IS NOT NULL AS frozen FROM id_cards WHERE user_id=$1 AND kind=$2 AND ready_at <= now()",
    [userId, kind],
  );
  if (!card) throw new ActionError(404, "ยังไม่มีบัตรนี้");
  if (card.frozen) throw new ActionError(423, "บัตรใบนี้ถูกอายัด เปิดดูเลขไม่ได้");
  await requirePin(db, userId, pin, { viewerId });
  return card.number;
}

/** เจ้าหน้าที่ 400+ เปิดเลขด้วยรหัสที่เจ้าของบัตรบอก หรือรหัสชั่วคราวจากคำร้อง */
export async function openNumber(db: Db, a: Access, id: number, pin: string): Promise<string> {
  requireChecker(a);
  const owner = await ownerOf(db, id);
  const number = await revealNumber(db, owner.userId, owner.kind, pin, a.userId);
  if (owner.userId !== a.userId) await audit(db, { actorId: a.userId, source: "web", action: "idcard.number", targetId: owner.userId, detail: { title: KIND_NAME[owner.kind], reason: "ใส่รหัสล็อกบัตรถูกต้อง" } });
  return number;
}

// ---------- แจ้งเตือนผู้เล่น (เว็บ เกม และ Discord) ----------
export interface PlayerNotice {
  id: number;
  text: string;
  detail: string;
  at: string;
}
const unreadNotices = (q: Queryable, userId: number) =>
  q.query<PlayerNotice>(`SELECT id, text, detail, created_at AS at FROM player_notices WHERE user_id=$1 AND read_at IS NULL ORDER BY id DESC LIMIT 10`, [userId]);
export const readNotices = (q: Queryable, userId: number, upTo: number) =>
  q.query("UPDATE player_notices SET read_at=now() WHERE user_id=$1 AND id <= $2 AND read_at IS NULL", [userId, upTo]);

/** text ไปแสดงในเกมด้วย จึงต้องเป็นข้อความของระบบ ส่วนที่คนพิมพ์ให้ใส่ใน detail */
export async function notify(deps: CardDeps, userId: number, text: string, detail = ""): Promise<void> {
  await deps.db.query("INSERT INTO player_notices (user_id,text,detail) VALUES ($1,$2,$3)", [userId, text, detail]);
  const [u] = await deps.db.query<{ id: string | null }>("SELECT discord_id AS id FROM users WHERE id=$1", [userId]);
  await Promise.all([
    nudge(deps, [userId]),
    u?.id && deps.sources.dm(u.id, `🪪 **ทหารสยาม | RTA**\n${text}${detail ? `\n> ${detail.replace(/\s+/g, " ")}` : ""}`).catch((e: Error) => console.error("card dm:", e.message)),
  ]);
}

// ---------- ทำบัตร ----------
export async function setPhoto(deps: CardDeps, userId: number, input: Buffer | "avatar"): Promise<void> {
  const p = await person(deps.db, userId);
  if (p.status !== "active") throw new ActionError(403, "บัญชียังไม่เปิดใช้งาน");
  if (input === "avatar" && !p.robloxId) throw new ActionError(409, "ผูกบัญชี Roblox ก่อน");
  const photo = await processImage(input === "avatar" ? await deps.sources.avatar(p.robloxId!) : input, PHOTO);
  await deps.db.query(
    `INSERT INTO id_card_drafts (user_id,photo,photo_at) VALUES ($1,$2,now())
     ON CONFLICT (user_id) DO UPDATE SET photo=excluded.photo, photo_at=now()`,
    [userId, photo],
  );
}
export async function draftPhoto(q: Queryable, userId: number): Promise<Buffer | null> {
  const [d] = await q.query<{ photo: Uint8Array | null }>("SELECT photo FROM id_card_drafts WHERE user_id=$1", [userId]);
  return d?.photo ? Buffer.from(d.photo) : null;
}

/** ส่งคำขอทำบัตร ตรวจทุกขั้นตอนใหม่ที่เซิร์ฟเวอร์ ไม่เชื่อหน้าเว็บ */
export async function requestCard(deps: CardDeps, userId: number, kind: CardKind, pin: string, data: CardData | null, source: "web" | "bot" = "web") {
  const { db } = deps;
  const p = await mapCheck(deps, userId, await person(db, userId));
  const missing = stepsOf(p)[kind].find((s) => !s.ok);
  if (missing) throw new ActionError(409, `ยังไม่ผ่าน: ${missing.label} (${missing.hint})`);

  // ตรวจว่าทำได้ก่อนใช้รหัส จะได้ไม่เปลืองครั้งที่ลอง
  const canMake = async (q: Queryable) => {
    const [old] = await q.query<{ id: number; making: boolean; recent: boolean; frozen: boolean }>(
      `SELECT id, frozen_at IS NOT NULL AS frozen, revoked_at IS NULL AND ready_at > now() AS making,
              revoked_at IS NULL AND expires_at > now() AND ready_at > now() - interval '24 hours' AS recent
         FROM id_cards WHERE user_id=$1 AND kind=$2`,
      [userId, kind],
    );
    if (old?.frozen) throw new ActionError(423, "บัตรใบนี้ถูกอายัด ทำใหม่ไม่ได้จนกว่าจะถอนอายัด");
    if (old?.making) throw new ActionError(409, "กำลังทำบัตรใบนี้อยู่แล้ว");
    if (old?.recent) throw new ActionError(409, "เพิ่งทำบัตรไป ทำใหม่ได้หลังครบ 24 ชั่วโมง");
    return old;
  };
  await canMake(db);

  let photo: Buffer | null;
  let since: string | null = null;
  if (kind === "main") {
    if (!data) throw new ActionError(400, "กรอกข้อมูลให้ครบ");
    photo = await draftPhoto(db, userId);
    if (!photo) throw new ActionError(409, "ใส่รูปตัวละครก่อน");
  } else {
    const m = await deps.sources.member(p.discordId!);
    await db.query("UPDATE users SET in_guild=$2 WHERE id=$1", [userId, !!m]);
    if (!m) throw new ActionError(409, "ไม่พบคุณในเซิร์ฟเวอร์ Discord ทหารสยาม เข้าเซิร์ฟเวอร์ก่อนแล้วลองใหม่");
    photo = await processImage(m.avatar, { width: 480, height: 480 });
    since = m.joinedAt;
  }

  const locked = await hasPin(db, userId);
  let hash: string | null = null;
  if (locked) await requirePin(db, userId, pin);
  else hash = await newPin(pin);

  await db.tx(async (q) => {
    await q.query("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [userId]); // กดซ้ำพร้อมกัน: ทำทีละคำขอ
    const old = await canMake(q);
    // มีรหัสถูกตั้งแทรกเข้ามา (ส่งสองคำขอพร้อมกัน): รหัสแรกเป็นตัวจริง
    if (hash && !(await q.query("INSERT INTO id_card_pins (user_id,hash) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1", [userId, hash])).length)
      throw new ActionError(409, "เพิ่งตั้งรหัสล็อกบัตรไป ใช้รหัสนั้นแล้วลองใหม่");
    const values = [userId, kind, data?.firstName ?? "", data?.lastName ?? "", data?.birthDate ?? null, data?.gender ?? "", data?.blood ?? "", data?.province ?? "", since, photo, CARD_MINUTES];
    if (old)
      await q.query(
        `UPDATE id_cards SET first_name=$3, last_name=$4, birth_date=$5, gender=$6, blood=$7, province=$8, member_since=$9, photo=$10, photo_at=now(),
                requested_at=now(), ready_at=now() + make_interval(mins => $11), issued_at=NULL, expires_at=now() + interval '1 year', revoked_at=NULL, revoke_note='', qr=DEFAULT
          WHERE user_id=$1 AND kind=$2`,
        values,
      );
    else {
      let done = false;
      for (let i = 0; i < 5 && !done; i++)
        done = (await q.query(
          `INSERT INTO id_cards (user_id,kind,first_name,last_name,birth_date,gender,blood,province,member_since,photo,ready_at,expires_at,number)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now() + make_interval(mins => $11),now() + interval '1 year',$12) ON CONFLICT (number) DO NOTHING RETURNING 1`,
          [...values, makeNumber(kind)],
        )).length > 0;
      if (!done) throw new ActionError(503, "ออกเลขบัตรไม่สำเร็จ ลองใหม่อีกครั้ง");
    }
    if (kind === "main") await q.query("UPDATE id_card_drafts SET photo=NULL, photo_at=NULL WHERE user_id=$1", [userId]);
    await audit(q, { actorId: userId, source, action: old ? "idcard.renew" : "idcard.request", targetId: userId, detail: { title: KIND_NAME[kind] } });
  });
}

/** บัตรที่ครบเวลา: ลงทะเบียนครั้งเดียว แล้วบอกทุกเซิร์ฟเวอร์เกม */
export async function issueDue({ db, cloud }: Pick<CardDeps, "db" | "cloud">): Promise<void> {
  const done = await db.tx(async (q) => {
    const rows = await q.query<{ user_id: number; kind: CardKind }>(
      "UPDATE id_cards SET issued_at=now() WHERE issued_at IS NULL AND ready_at <= now() AND revoked_at IS NULL RETURNING user_id, kind",
    );
    for (const r of rows) await audit(q, { actorId: null, source: "system", action: "idcard.issue", targetId: r.user_id, detail: { title: KIND_NAME[r.kind] } });
    return rows;
  });
  if (done.length) await nudge({ db, cloud }, done.map((r) => r.user_id));
}

/** สะกิดเกมให้มาดึงใหม่ พลาดก็ไม่เป็นไร เกมดึงเองเป็นระยะ */
export async function nudge({ db, cloud }: Pick<CardDeps, "db" | "cloud">, userIds: number[]) {
  const ids = await db.query<{ id: string }>("SELECT roblox_id AS id FROM roblox_accounts WHERE user_id = ANY($1)", [userIds]);
  if (ids.length) await cloud.publish(CARD_TOPIC, { users: ids.map((r) => r.id).slice(0, 50) }).catch(() => {});
}

// ---------- เจ้าหน้าที่ตรวจบัตร (400+) ----------
const requireChecker = (a: Access) => {
  if (!canCheckCards(a)) throw new ActionError(403, "ตรวจบัตรได้เฉพาะลำดับ 400 ขึ้นไป");
};
const PAGE = 24;

export async function searchCards(db: Db, a: Access, { q: text, kind, page }: { q: string; kind?: CardKind; page: number }) {
  requireChecker(a);
  const digits = text.replace(/[\s-]/g, "");
  const byNumber = /^\d{13}$/.test(digits);
  if (byNumber && !validNumber(digits)) throw new ActionError(400, "เลขบัตรนี้ไม่ถูกต้อง ตรวจว่าพิมพ์ครบและไม่สลับหลัก");
  const where = byNumber
    ? "c.number = $1"
    : "($1 = '' OR concat_ws(' ', c.first_name, c.last_name) ILIKE $1 OR a.username ILIKE $1 OR u.discord_name ILIKE $1)";
  const value = byNumber ? digits : text && `%${text.replace(/[\\%_]/g, "\\$&")}%`;
  const rows = await db.query<CardView>(`${VIEW} WHERE ${where} AND ($2::text IS NULL OR c.kind=$2) ORDER BY c.requested_at DESC, c.id DESC LIMIT ${PAGE + 1} OFFSET $3`, [
    value,
    kind ?? null,
    page * PAGE,
  ]);
  const [stats] = await db.query<{ main: number; discord: number; making: number }>(
    `SELECT count(*) FILTER (WHERE kind='main' AND ready_at<=now() AND revoked_at IS NULL)::int AS main,
            count(*) FILTER (WHERE kind='discord' AND ready_at<=now() AND revoked_at IS NULL)::int AS discord,
            count(*) FILTER (WHERE ready_at>now() AND revoked_at IS NULL)::int AS making FROM id_cards`,
  );
  return { items: rows.slice(0, PAGE), more: rows.length > PAGE, byNumber, stats: stats!, canRevoke: a.isOwner || a.level >= CARD_REVOKE_LEVEL };
}

export async function ownerOf(q: Queryable, id: number) {
  const [c] = await q.query<{ userId: number; kind: CardKind; name: string }>(
    `SELECT c.user_id AS "userId", c.kind, COALESCE(a.username, u.discord_name) AS name
       FROM id_cards c JOIN users u ON u.id=c.user_id LEFT JOIN roblox_accounts a ON a.user_id=u.id WHERE c.id=$1`,
    [id],
  );
  if (!c) throw new ActionError(404, "ไม่พบบัตรนี้");
  return c;
}

/** เปิดดูบัตรของคนอื่น บันทึกไว้เสมอว่าใครเปิด */
export async function openCard(db: Db, a: Access, id: number): Promise<CardView> {
  requireChecker(a);
  const owner = await ownerOf(db, id);
  if (owner.userId !== a.userId) await logActivity(db, a.userId, "idcard.view", { title: `${KIND_NAME[owner.kind]} ของ ${owner.name}` });
  return (await db.query<CardView>(`${VIEW} WHERE c.id=$1`, [id]))[0]!;
}

export async function cardPhoto(q: Queryable, a: Access, id: number): Promise<Buffer> {
  const owner = await ownerOf(q, id);
  if (owner.userId !== a.userId) requireChecker(a);
  const [c] = await q.query<{ photo: Uint8Array }>("SELECT photo FROM id_cards WHERE id=$1", [id]);
  return Buffer.from(c!.photo);
}

export async function revokeCard(deps: Pick<CardDeps, "db" | "cloud">, a: Access, id: number, note: string): Promise<void> {
  if (a.status !== "active" || !(a.isOwner || a.level >= CARD_REVOKE_LEVEL)) throw new ActionError(403, `ยกเลิกบัตรได้เฉพาะลำดับ ${CARD_REVOKE_LEVEL} ขึ้นไป`);
  const owner = await ownerOf(deps.db, id);
  const target = await loadAccess(deps.db, owner.userId);
  if (!target || !outranks(a, target)) throw new ActionError(403, "จัดการได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");
  await deps.db.tx(async (q) => {
    const rows = await q.query("UPDATE id_cards SET revoked_at=now(), revoke_note=$2 WHERE id=$1 AND revoked_at IS NULL RETURNING 1", [id, note]);
    if (!rows.length) throw new ActionError(409, "บัตรนี้ถูกยกเลิกไปแล้ว");
    await audit(q, { actorId: a.userId, source: "web", action: "idcard.revoke", targetId: owner.userId, detail: { title: KIND_NAME[owner.kind], reason: note } });
  });
  await nudge(deps, [owner.userId]);
}

// ---------- เกม ----------
const robloxId = z.string().regex(/^\d{1,20}$/);
export const gameCardSchema = z.object({
  universeId: robloxId,
  online: z.array(robloxId).max(100).default([]),
  reveal: z.object({ user: robloxId, kind: z.enum(["main", "discord"]), pin: pinSchema }).optional(),
});

const day = (v: Date | string | null) => (v ? new Date(v).toISOString().slice(0, 10) : null);
/** เฉพาะข้อมูลที่ผู้เล่นคนอื่นเห็นได้ ไม่มีเลขบัตร */
const forGame = (c: CardView) => ({
  status: c.status,
  readyAt: Math.floor(new Date(c.readyAt).getTime() / 1000),
  issued: day(c.requestedAt),
  expires: day(c.expiresAt),
  rank: c.rank,
  team: c.team,
  ...(c.kind === "main"
    ? { firstName: c.firstName, lastName: c.lastName, birthDate: c.birthDate, gender: c.gender, blood: c.blood, province: c.province }
    : { discordName: c.discordName, memberSince: day(c.memberSince) }),
});

export async function gameCards(deps: Pick<CardDeps, "db" | "cloud">, universeId: string, body: z.infer<typeof gameCardSchema>) {
  if (body.universeId !== universeId) throw new ActionError(403, "ไม่ใช่เกมที่อนุญาต");
  const { db } = deps;
  if (body.reveal) {
    const [owner] = await db.query<{ user_id: number }>("SELECT user_id FROM roblox_accounts WHERE roblox_id=$1", [body.reveal.user]);
    if (!owner) return { ok: false, reason: "ยังไม่มีบัตร" };
    try {
      return { ok: true, number: await revealNumber(db, owner.user_id, body.reveal.kind, body.reveal.pin) };
    } catch (err) {
      if (err instanceof ActionError) return { ok: false, reason: err.message };
      throw err;
    }
  }
  if (!body.online.length) return { ok: true, cards: {} };
  // เซิร์ฟเวอร์เกมยืนยันว่าคนเหล่านี้อยู่ในแมพ
  await db.query(
    `UPDATE id_card_drafts d SET map_at=now() FROM roblox_accounts a
      WHERE a.user_id=d.user_id AND a.roblox_id = ANY($1) AND d.started_at > now() - interval '${MAP_WINDOW}' AND (d.map_at IS NULL OR d.map_at < d.started_at)`,
    [body.online],
  );
  await issueDue(deps);
  const rows = await db.query<CardView>(`${VIEW} WHERE a.roblox_id = ANY($1)`, [body.online]);
  const cards: Record<string, Partial<Record<CardKind, ReturnType<typeof forGame>>> & { notice?: { id: number; text: string } }> = {};
  for (const c of rows) (cards[c.robloxId!] ??= {})[c.kind] = forGame(c);
  const notices = await db.query<{ robloxId: string; id: number; text: string }>(
    `SELECT DISTINCT ON (a.roblox_id) a.roblox_id AS "robloxId", n.id, n.text FROM player_notices n JOIN roblox_accounts a ON a.user_id=n.user_id
      WHERE a.roblox_id = ANY($1) AND n.read_at IS NULL AND n.created_at > now() - interval '7 days' ORDER BY a.roblox_id, n.id DESC`,
    [body.online],
  );
  for (const n of notices) (cards[n.robloxId] ??= {}).notice = { id: n.id, text: n.text };
  return { ok: true, cards };
}

/** คนอื่นเช็กว่ามีบัตรไหม (บอท): ข้อมูลเท่ากับที่เห็นในแมพ */
export async function publicCards(q: Queryable, robloxUserId: string) {
  const rows = await q.query<CardView>(`${VIEW} WHERE a.roblox_id=$1`, [robloxUserId]);
  return { main: rows.find((c) => c.kind === "main"), discord: rows.find((c) => c.kind === "discord") };
}

// ---------- รูปจาก Roblox และ Discord ----------
const MAX_IMAGE = 8 * 1024 * 1024;
export function cardSources(botToken: string, guildId: string): CardSources {
  const get = async (url: string, headers?: Record<string, string>) => {
    try {
      return await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new ActionError(502, "ดึงรูปไม่สำเร็จ ลองใหม่อีกครั้ง");
    }
  };
  /** ดาวน์โหลดเฉพาะจากที่เก็บรูปของ Roblox และ Discord */
  const image = async (url: string) => {
    const { protocol, hostname } = new URL(url);
    if (protocol !== "https:" || !(hostname.endsWith(".rbxcdn.com") || hostname === "cdn.discordapp.com" || hostname === "media.discordapp.net")) throw new ActionError(502, "ที่อยู่รูปไม่ถูกต้อง");
    const res = await get(url);
    if (!res.ok) throw new ActionError(502, "ดึงรูปไม่สำเร็จ ลองใหม่อีกครั้ง");
    if (Number(res.headers.get("content-length") ?? 0) > MAX_IMAGE) throw new ActionError(413, "รูปใหญ่เกิน 8 MB");
    const body = Buffer.from(await res.arrayBuffer());
    if (body.length > MAX_IMAGE) throw new ActionError(413, "รูปใหญ่เกิน 8 MB");
    return body;
  };
  const post = async (path: string, body: object) => {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      method: "POST", headers: { authorization: `Bot ${botToken}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as { id: string };
  };
  return {
    attachment: image,
    async dm(id, content) {
      if (!botToken) return;
      const channel = await post("/users/@me/channels", { recipient_id: id });
      await post(`/channels/${channel.id}/messages`, { content, allowed_mentions: { parse: [] } });
    },
    async avatar(id) {
      const res = await get(`https://thumbnails.roblox.com/v1/users/avatar-bust?userIds=${id}&size=420x420&format=Png`);
      const url = res.ok ? ((await res.json()) as { data?: { state: string; imageUrl: string }[] }).data?.[0] : undefined;
      if (url?.state !== "Completed") throw new ActionError(503, "Roblox ยังเตรียมรูปตัวละครไม่เสร็จ ลองใหม่อีกครั้ง หรืออัปรูปเอง");
      return image(url.imageUrl);
    },
    async member(id) {
      if (!botToken || !guildId) throw new ActionError(503, "ยังไม่ได้ตั้งบอท Discord");
      const res = await get(`https://discord.com/api/v10/guilds/${guildId}/members/${id}`, { authorization: `Bot ${botToken}` });
      if (res.status === 404) return null;
      if (!res.ok) throw new ActionError(502, `Discord ตอบกลับ HTTP ${res.status}`);
      const m = (await res.json()) as { joined_at: string; user: { avatar: string | null } };
      const url = m.user.avatar ? `avatars/${id}/${m.user.avatar}.png?size=512` : `embed/avatars/${(BigInt(id) >> 22n) % 6n}.png`;
      return { joinedAt: m.joined_at, avatar: await image(`https://cdn.discordapp.com/${url}`) };
    },
  };
}
