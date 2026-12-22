/**
 * เชื่อมบัตรทั้งสองใบกับ Discord และออกชุดเอกสาร
 *   เว็บออกรหัสเชื่อม > แนบรูปบัตรสองใบในดิส ระบบอ่าน QR > กดยืนยัน > เอกสารพร้อมบนเว็บ > ลงลายมือชื่อ + รหัส 6 หลัก
 */
import { randomInt } from "node:crypto";
import jsqrModule from "jsqr";
import sharp from "sharp";
import type { Db, Queryable } from "../db/index.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import { cardsOf, notify, requirePin, type CardDeps, type CardKind } from "./idCards.js";

// แพ็กเกจเป็น CommonJS: ตัวฟังก์ชันอยู่ใต้ default อีกชั้นเมื่อโหลดจาก ESM
const jsQR = ((jsqrModule as unknown as { default?: unknown }).default ?? jsqrModule) as typeof import("jsqr").default;

export const LINK_MINUTES = 30;
const TRIES = 8;
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // ไม่มีตัวที่สับสนกัน
const newCode = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join("");

export interface LinkDoc {
  no: string;
  firstName: string;
  lastName: string;
  birthDate: string | null;
  gender: string;
  blood: string;
  province: string;
  rank: string | null;
  team: string | null;
  roblox: string | null;
  discordName: string;
  memberSince: string | null;
  mainIssued: string;
  mainExpires: string;
  discordIssued: string;
  discordExpires: string;
  scannedAt: string;
}
interface Row {
  doc: number;
  stage: "code" | "scanned" | "ready" | "signed";
  code: string;
  codeExpires: string;
  late: boolean;
  tries: number;
  data: LinkDoc | null;
  readyAt: string | null;
  signedAt: string | null;
  /** บัตรถูกทำใหม่หลังสแกน: เอกสารชุดเดิมใช้ไม่ได้ */
  stale: boolean;
}
const rowOf = async (q: Queryable, userId: number, lock = false) =>
  (
    await q.query<Row>(
      `SELECT l.doc, l.stage, l.code, l.code_expires AS "codeExpires", l.code_expires < now() AS late, l.tries, l.data, l.ready_at AS "readyAt", l.signed_at AS "signedAt",
              l.main_qr IS NOT NULL AND (SELECT count(*) FROM id_cards c WHERE c.user_id=l.user_id AND c.qr IN (l.main_qr,l.discord_qr)) < 2 AS stale
         FROM id_links l WHERE l.user_id=$1 ${lock ? "FOR UPDATE" : ""}`,
      [userId],
    )
  )[0];

async function activeCards(q: Queryable, userId: number) {
  const cards = await cardsOf(q, userId);
  const get = (k: CardKind) => cards.find((c) => c.kind === k && c.status === "active");
  return { main: get("main"), discord: get("discord") };
}
const needBoth = "ต้องมีบัตรหลักและบัตรดิสคอร์ดที่ใช้งานได้ครบทั้งสองใบ";

export async function linkState(db: Db, userId: number) {
  const [row, cards] = await Promise.all([rowOf(db, userId), activeCards(db, userId)]);
  const base = { eligible: !!(cards.main && cards.discord), stage: "none" as "none" | Row["stage"], minutes: LINK_MINUTES };
  if (!row || row.stale || (row.late && (row.stage === "code" || row.stage === "scanned"))) return base;
  return {
    ...base,
    stage: row.stage,
    ...((row.stage === "code" || row.stage === "scanned") && { code: row.code, codeExpires: row.codeExpires }),
    ...((row.stage === "ready" || row.stage === "signed") && { doc: row.data, readyAt: row.readyAt, signedAt: row.signedAt }),
  };
}

export async function startLink(db: Db, userId: number) {
  await db.tx(async (q) => {
    await q.query("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [userId]);
    const { main, discord } = await activeCards(q, userId);
    if (!main || !discord) throw new ActionError(409, needBoth);
    const old = await rowOf(q, userId, true);
    if (old && !old.stale && (old.stage === "ready" || old.stage === "signed")) throw new ActionError(409, "เชื่อมบัตรแล้ว เปิดเอกสารได้เลย");
    await q.query(
      `INSERT INTO id_links (user_id,stage,code,code_expires) VALUES ($1,'code',$2,now() + make_interval(mins => $3))
       ON CONFLICT (user_id) DO UPDATE SET stage='code', code=excluded.code, code_expires=excluded.code_expires, tries=0,
         main_qr=NULL, discord_qr=NULL, data=NULL, signature=NULL, scanned_at=NULL, ready_at=NULL, signed_at=NULL`,
      [userId, newCode(), LINK_MINUTES],
    );
  });
}

/** อ่าน QR จากรูปบัตร ลองหลายขนาดเพราะ Discord หรือมือถืออาจย่อรูป */
export async function readQr(image: Buffer): Promise<string | null> {
  for (const size of [1400, 900, 2000]) {
    let raw;
    try {
      raw = await sharp(image, { limitInputPixels: 40_000_000 }).rotate().resize(size, size, { fit: "inside", withoutEnlargement: size !== 1400 }).flatten({ background: "#fff" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    } catch {
      throw new ActionError(400, "ไฟล์ที่แนบไม่ใช่รูปที่เปิดได้");
    }
    const found = jsQR(new Uint8ClampedArray(raw.data), raw.info.width, raw.info.height);
    if (found?.data) return found.data;
  }
  return null;
}
/** ค่าใน QR คือลิงก์ตรวจบัตร ใช้เฉพาะรหัสท้ายลิงก์ */
const tokenOf = (text: string | null) => /[?&]card=([0-9a-f]{32})$/.exec(text ?? "")?.[1] ?? null;

export async function scanCards(deps: CardDeps, userId: number, code: string, urls: string[]) {
  const { db } = deps;
  // นับครั้งก่อนอ่านรูป กันเดารหัสและกันส่งรูปรัว
  const [row] = await db.query<{ code: string }>(
    "UPDATE id_links SET tries=tries+1 WHERE user_id=$1 AND stage IN ('code','scanned') AND code_expires > now() AND tries < $2 RETURNING code",
    [userId, TRIES],
  );
  if (!row) throw new ActionError(409, "ยังไม่มีรหัสเชื่อมที่ใช้ได้ เปิดเว็บหน้าบัตรประจำตัว กด \"เริ่มเชื่อม Discord\" เพื่อรับรหัสใหม่");
  if (row.code !== code.trim().toUpperCase()) throw new ActionError(403, "รหัสเชื่อมไม่ตรงกับบนเว็บ");
  if (urls.length !== 2) throw new ActionError(400, "แนบรูปบัตรให้ครบ 2 ใบ (บัตรหลักและบัตรดิสคอร์ด)");
  const tokens: (string | null)[] = [];
  for (const url of urls) tokens.push(tokenOf(await readQr(await deps.sources.attachment(url))));
  const cards = await db.query<{ kind: CardKind; qr: string; active: boolean }>(
    `SELECT kind, qr, revoked_at IS NULL AND frozen_at IS NULL AND ready_at <= now() AND expires_at > now() AS active FROM id_cards WHERE user_id=$1`,
    [userId],
  );
  const read = tokens.map((t) => cards.find((c) => c.qr === t));
  const blurry = tokens.findIndex((t) => !t);
  if (blurry >= 0) throw new ActionError(422, `อ่าน QR ในรูปที่ ${blurry + 1} ไม่ได้ ใช้รูปที่กดดาวน์โหลดจากเว็บ อย่าครอปหรือแคปหน้าจอ`);
  if (read.some((c) => !c)) throw new ActionError(403, "มีบัตรที่ไม่ใช่ของคุณ หรือเป็นรูปบัตรใบเก่า ดาวน์โหลดรูปใหม่จากเว็บ");
  const main = read.find((c) => c!.kind === "main"), discord = read.find((c) => c!.kind === "discord");
  if (!main || !discord) throw new ActionError(400, "แนบบัตรใบเดียวกันซ้ำ ต้องเป็นบัตรหลัก 1 ใบ และบัตรดิสคอร์ด 1 ใบ");
  if (!main.active || !discord.active) throw new ActionError(409, needBoth);
  await db.query("UPDATE id_links SET stage='scanned', main_qr=$2, discord_qr=$3, scanned_at=now() WHERE user_id=$1 AND stage IN ('code','scanned')", [userId, main.qr, discord.qr]);
  return activeCards(db, userId);
}

export async function confirmLink(deps: CardDeps, userId: number) {
  await deps.db.tx(async (q) => {
    const row = await rowOf(q, userId, true);
    if (row?.stage === "ready" || row?.stage === "signed") throw new ActionError(409, "ยืนยันไปแล้ว เปิดเอกสารบนเว็บได้เลย");
    if (!row || row.stage !== "scanned" || row.late || row.stale) throw new ActionError(409, "หมดเวลาหรือบัตรเปลี่ยนไป เริ่มเชื่อมใหม่บนเว็บ");
    const { main, discord } = await activeCards(q, userId);
    if (!main || !discord) throw new ActionError(409, needBoth);
    const data: LinkDoc = {
      no: `RTA-${new Date().getFullYear() + 543}-${String(row.doc).padStart(6, "0")}`,
      firstName: main.firstName, lastName: main.lastName, birthDate: main.birthDate, gender: main.gender, blood: main.blood, province: main.province,
      rank: main.rank, team: main.team, roblox: main.roblox, discordName: discord.discordName, memberSince: discord.memberSince,
      mainIssued: main.requestedAt, mainExpires: main.expiresAt, discordIssued: discord.requestedAt, discordExpires: discord.expiresAt, scannedAt: new Date().toISOString(),
    };
    await q.query("UPDATE id_links SET stage='ready', data=$2, ready_at=now() WHERE user_id=$1", [userId, JSON.stringify(data)]);
    await audit(q, { actorId: userId, source: "bot", action: "idcard.scan", targetId: userId, detail: { title: data.no } });
  });
  await notify(deps, userId, "สแกนบัตรผ่านแล้ว เอกสารรออยู่บนเว็บ เข้าไปลงลายมือชื่อเพื่อรับเอกสาร");
}

export async function signLink(deps: CardDeps, userId: number, pin: string, dataUrl: string) {
  const row = await rowOf(deps.db, userId);
  if (!row || row.stage !== "ready" || row.stale) throw new ActionError(409, row?.stage === "signed" ? "ลงลายมือชื่อไปแล้ว" : "ยังไม่มีเอกสารรอลงลายมือชื่อ");
  const base64 = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)?.[1];
  if (!base64) throw new ActionError(400, "ลายมือชื่อไม่ถูกต้อง");
  let png: Buffer;
  try {
    const img = sharp(Buffer.from(base64, "base64"), { limitInputPixels: 4_000_000 });
    // ช่องโปร่งใสทั้งใบ = ยังไม่ได้เซ็น
    if ((await img.stats()).channels[3]?.max === 0) throw new ActionError(400, "ลงลายมือชื่อในช่องก่อน");
    png = await img.resize(900, 300, { fit: "inside", withoutEnlargement: true }).png({ compressionLevel: 9 }).toBuffer();
  } catch (err) {
    throw err instanceof ActionError ? err : new ActionError(400, "ลายมือชื่อไม่ถูกต้อง");
  }
  await requirePin(deps.db, userId, pin);
  await deps.db.tx(async (q) => {
    const done = await q.query("UPDATE id_links SET stage='signed', signature=$2, signed_at=now() WHERE user_id=$1 AND stage='ready' RETURNING 1", [userId, png]);
    if (!done.length) throw new ActionError(409, "ลงลายมือชื่อไปแล้ว");
    await audit(q, { actorId: userId, source: "web", action: "idcard.sign", targetId: userId, detail: { title: row.data!.no } });
  });
  await notify(deps, userId, "ยื่นรับเอกสารเรียบร้อย บัตรทั้งสองใบเชื่อมกับ Discord แล้ว");
}

export async function signature(q: Queryable, userId: number) {
  const [r] = await q.query<{ signature: Uint8Array | null }>("SELECT signature FROM id_links WHERE user_id=$1", [userId]);
  return r?.signature ? Buffer.from(r.signature) : null;
}

/** คนนอกสแกน QR บนบัตร: รู้แค่ว่าเป็นบัตรจริงของใครและยังใช้ได้ไหม */
export async function scanToken(q: Queryable, token: string) {
  const [c] = await q.query<{ id: number; userId: number; photo: Uint8Array }>(`SELECT id, user_id AS "userId", photo FROM id_cards WHERE qr=$1`, [token]);
  if (!c) throw new ActionError(404, "ไม่พบบัตรนี้ อาจเป็นบัตรใบเก่าที่ทำใหม่ไปแล้ว");
  const v = (await cardsOf(q, c.userId)).find((x) => x.id === c.id)!;
  return {
    card: { kind: v.kind, status: v.status, name: v.kind === "main" ? `${v.firstName} ${v.lastName}` : v.discordName, rank: v.rank, roblox: v.roblox, expiresAt: v.expiresAt, verified: v.verified },
    photo: Buffer.from(c.photo),
  };
}
