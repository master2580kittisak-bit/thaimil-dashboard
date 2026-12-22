/**
 * ช่องทางเกม <-> เว็บ
 * เกม -> เว็บ: POST /api/game-link/events พร้อมหัว Authorization: Bearer <GAME_LINK_SECRET>
 *   ใช้กุญแจในหัวแทนลายเซ็น HMAC เพราะสคริปต์ Roblox อ่านค่าใน Secrets store ไม่ได้ (ใส่ได้แค่หัวกับ URL)
 *   เวลาส่ง (sentAt) กันคำขอเก่า และ id กันนับซ้ำ
 * เว็บ -> เกม: MessagingService หัวข้อ "WebLink"
 */
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import type { Db, Queryable } from "../db/index.js";
import { loadAccess } from "./access.js";
import { ActionError } from "./errors.js";
import { feedSchema, saveFeed } from "./gameFeed.js";
import { saveScoutRun, scoutRunSchema } from "./scout.js";
import type { OpenCloud } from "./openCloud.js";

export const GAME_LINK_PATH = "/api/game-link/events";
export const GAME_LINK_TOPIC = "WebLink";
export const GAME_PERMISSION_PATH = "/api/game-link/permission";
export const GAME_RANK1_PATH = "/api/roblox/ensure-rank1";
export const rank1Schema = z.object({ userId: z.union([z.number().int().positive(), z.string().regex(/^\d{1,20}$/)]).transform(String) });
export const permissionSchema = z.object({ universeId: z.string().regex(/^\d{1,20}$/), robloxId: z.string().regex(/^\d{1,20}$/) });
/** ลำดับบทบาทบนเว็บที่ใช้คำสั่งดูแลในเกมได้ (เช่น เปิดอมตะ) */
export const GAME_STAFF_LEVEL = 800;

/** เกมถามว่าผู้เล่นคนนี้มีลำดับ 800+ ไหม (เฉพาะบัญชีที่ยืนยันกับเว็บแล้ว บทบาทจำกัดกรมไม่นับ) */
export async function gamePermission(q: Queryable, universeId: string, body: z.infer<typeof permissionSchema>) {
  if (body.universeId !== universeId) throw new ActionError(403, "ไม่ใช่เกมที่อนุญาต");
  const [row] = await q.query<{ user_id: number }>("SELECT user_id FROM roblox_accounts WHERE roblox_id=$1", [body.robloxId]);
  const access = row ? await loadAccess(q, row.user_id) : null;
  return { commander: !!access && access.level >= GAME_STAFF_LEVEL };
}
const MAX_SKEW_SECONDS = 300;
/** ต้องนานกว่า MAX_SKEW_SECONDS มาก ไม่เช่นนั้นข้อมูลเดิมจะถูกรับซ้ำได้ */
const KEEP_DAYS = 2;

const envelope = {
  id: z.guid(),
  sentAt: z.number().int(),
  universeId: z.string().regex(/^\d{1,20}$/),
  placeId: z.string().regex(/^\d{1,20}$/),
  jobId: z.string().min(1).max(64),
};
// JSONEncode ของ Roblox แปลงตารางว่างเป็น [] ไม่ใช่ {}
const empty = z.union([z.object({}), z.tuple([])]).transform(() => ({}));

// เฟสถัดไปเพิ่มชนิดข้อมูลที่นี่ ชนิดที่ไม่รู้จักจะถูกปฏิเสธ
export const gameEventSchema = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("hello"), data: empty }),
  z.object({ ...envelope, type: z.literal("pong"), data: z.object({ nonce: z.guid() }) }),
  z.object({ ...envelope, type: z.literal("scout_run"), data: scoutRunSchema }),
  z.object({ ...envelope, type: z.literal("feed"), data: feedSchema }),
]);
export type GameEvent = z.infer<typeof gameEventSchema>;

const digest = (s: string) => createHash("sha256").update(s).digest();

/** ตรวจหัว Authorization (เทียบแบบเวลาคงที่) */
export function checkGameAuth(secret: string, authorization: string | undefined): void {
  if (!secret) throw new ActionError(503, "ยังไม่ได้ตั้ง GAME_LINK_SECRET");
  if (!timingSafeEqual(digest(authorization ?? ""), digest(`Bearer ${secret}`))) throw new ActionError(401, "unauthorized");
}

/** เก็บข้อมูลหนึ่งรายการ คืน false ถ้าเคยรับ id นี้แล้ว */
export async function receiveGameEvent(q: Queryable, universeId: string, e: GameEvent, now = Date.now()): Promise<boolean> {
  if (e.universeId !== universeId) throw new ActionError(403, "ไม่ใช่เกมที่อนุญาต");
  if (Math.abs(now / 1000 - e.sentAt) > MAX_SKEW_SECONDS) throw new ActionError(409, "ข้อมูลหมดอายุ");
  const rows = await q.query(
    `INSERT INTO game_events (id,type,place_id,job_id,data) VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [e.id, e.type, e.placeId, e.jobId, JSON.stringify(e.data)],
  );
  if (rows.length && e.type === "scout_run") await saveScoutRun(q, e.id, e.data);
  if (rows.length && e.type === "feed") await saveFeed(q, e.id, e.placeId, e.jobId, e.data, now);
  return rows.length > 0;
}

export const pruneGameEvents = (q: Queryable) =>
  q.query("DELETE FROM game_events WHERE received_at < now() - make_interval(days => $1)", [KEEP_DAYS]);

/** ส่ง ping เข้าเกมแล้วรอ pong กลับทางเว็บ: ผ่าน = ใช้ได้ทั้งสองทิศทาง */
export async function pingGame(db: Db, cloud: Pick<OpenCloud, "publish">, { pollMs = 1000, polls = 12 } = {}): Promise<boolean> {
  const nonce = randomUUID();
  await cloud.publish(GAME_LINK_TOPIC, { type: "ping", nonce });
  for (let i = 0; i < polls; i++) {
    await new Promise((r) => setTimeout(r, pollMs));
    const found = await db.query("SELECT 1 FROM game_events WHERE type='pong' AND data->>'nonce'=$1 LIMIT 1", [nonce]);
    if (found.length) return true;
  }
  return false;
}
