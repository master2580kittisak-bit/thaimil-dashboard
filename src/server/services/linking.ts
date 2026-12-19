import { randomInt } from "node:crypto";
import type { Db, Queryable } from "../db/index.js";
import { can, loadAccess, outranks } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import type { RobloxApi } from "./roblox.js";

export const CODE_MINUTES = 15;

// ใช้คำธรรมดาแทนตัวเลข/อักษรสุ่ม เพราะตัวกรองข้อความของ Roblox มักเปลี่ยนเป็น ####
const WORDS = (
  "apple banana cherry mango melon lemon grape peach river ocean forest meadow valley island cloud rain " +
  "sunny winter summer spring autumn breeze thunder rainbow tiger rabbit turtle dolphin panda koala eagle parrot " +
  "butterfly elephant giraffe penguin kitten puppy pony zebra garden flower tulip bamboo maple cactus clover daisy " +
  "pencil window basket candle ladder bottle button blanket pillow bicycle kite drum piano violin guitar rocket"
).split(" ");

export const makeCode = () => Array.from({ length: 5 }, () => WORDS[randomInt(WORDS.length)]).join(" ");
const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, " ");
export const aboutHasCode = (about: string, code: string) => normalize(about).includes(code);

const taken = () => new ActionError(409, "บัญชี Roblox นี้ถูกเชื่อมกับสมาชิกอื่นแล้ว กรุณาติดต่อทีมงาน");
const alreadyLinked = () => new ActionError(409, "คุณเชื่อมบัญชี Roblox แล้ว หากต้องการเปลี่ยนให้ติดต่อทีมงาน");

export async function startLink(db: Db, roblox: RobloxApi, userId: number, username: string) {
  if ((await db.query("SELECT 1 FROM roblox_accounts WHERE user_id=$1", [userId])).length) throw alreadyLinked();
  const found = await roblox.findUser(username);
  if (!found) throw new ActionError(404, "ไม่พบชื่อผู้ใช้ Roblox นี้ (ใช้ Username ไม่ใช่ Display Name)");
  if ((await db.query("SELECT 1 FROM roblox_accounts WHERE roblox_id=$1", [found.id])).length) throw taken();
  const code = makeCode();
  await db.query(
    `INSERT INTO roblox_link_codes (user_id,roblox_id,username,code,expires_at)
     VALUES ($1,$2,$3,$4, now() + make_interval(mins => $5))
     ON CONFLICT (user_id) DO UPDATE SET roblox_id=excluded.roblox_id, username=excluded.username,
       code=excluded.code, expires_at=excluded.expires_at`,
    [userId, found.id, found.name, code, CODE_MINUTES],
  );
}

export async function verifyLink(db: Db, roblox: RobloxApi, userId: number): Promise<void> {
  const [pending] = await db.query<{ roblox_id: string; username: string; code: string }>(
    "SELECT roblox_id,username,code FROM roblox_link_codes WHERE user_id=$1 AND expires_at > now()",
    [userId],
  );
  if (!pending) throw new ActionError(409, "รหัสหมดอายุแล้ว กรุณาขอรหัสใหม่");

  const about = await roblox.getAbout(pending.roblox_id);
  if (!aboutHasCode(about, pending.code))
    throw new ActionError(409, "ยังไม่พบรหัสในช่อง About กด Save ในหน้าโปรไฟล์ Roblox แล้วลองอีกครั้ง");

  const user = await roblox.findUser(pending.username);
  await db.tx(async (q) => {
    // ลบรหัสก่อน: ถ้ากดยืนยันซ้อนกัน มีแค่คำขอเดียวที่ได้ไปต่อ
    const used = await q.query("DELETE FROM roblox_link_codes WHERE user_id=$1 AND code=$2 RETURNING 1", [userId, pending.code]);
    if (!used.length) throw new ActionError(409, "รหัสนี้ถูกใช้ไปแล้ว");
    const added = await q.query(
      `INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,$4)
       ON CONFLICT DO NOTHING RETURNING 1`,
      [userId, pending.roblox_id, pending.username, user?.displayName ?? pending.username],
    );
    if (!added.length) throw taken();
    await audit(q, { actorId: userId, source: "web", action: "roblox.link", targetId: userId, detail: { roblox: pending.username } });
  });
}

/** เปิดใช้งานบัญชีที่รออยู่เมื่อครบเงื่อนไข: ฝึกจบ และ (ถ้าตั้งค่าไว้) อยู่ในเซิร์ฟเวอร์ Discord */
export async function activateIfEligible(q: Queryable, userId: number, requireGuild: boolean): Promise<void> {
  const activated = await q.query(
    `UPDATE users SET status='active'
      WHERE id=$1 AND status='pending' AND ($2::boolean = false OR in_guild IS TRUE)
        AND EXISTS (SELECT 1 FROM roblox_accounts WHERE user_id=$1 AND training_done)
      RETURNING 1`,
    [userId, requireGuild],
  );
  if (activated.length)
    await audit(q, { actorId: null, source: "system", action: "member.status", targetId: userId, detail: { from: "pending", to: "active" } });
}

/** อ่านสถานะจากแมพ ถ้าฝึกจบแล้วเปิดใช้งานบัญชีที่ยังรออยู่ (ไม่ปลดระงับให้) */
export async function syncPlayer(db: Db, roblox: RobloxApi, userId: number, requireGuild = false): Promise<void> {
  const [account] = await db.query<{ roblox_id: string }>("SELECT roblox_id FROM roblox_accounts WHERE user_id=$1", [userId]);
  if (!account) throw new ActionError(409, "ยังไม่ได้เชื่อมบัญชี Roblox");
  const state = await roblox.readPlayerState(account.roblox_id);
  await db.tx(async (q) => {
    const updated = await q.query(
      `UPDATE roblox_accounts SET training_done=$3, unlocked_teams=$4, synced_at=now()
        WHERE user_id=$1 AND roblox_id=$2 RETURNING 1`,
      [userId, account.roblox_id, state.trainingDone, JSON.stringify(state.unlockedTeams)],
    );
    if (updated.length) await activateIfEligible(q, userId, requireGuild);
  });
}

export function unlink(db: Db, actorId: number, targetId: number) {
  return db.tx(async (q) => {
    const actor = await loadAccess(q, actorId);
    const target = await loadAccess(q, targetId);
    if (!target) throw new ActionError(404, "ไม่พบสมาชิก");
    if (!actor || !can(actor, "member.suspend")) throw new ActionError(403, "คุณไม่มีสิทธิ์ทำคำสั่งนี้");
    if (!outranks(actor, target)) throw new ActionError(403, "จัดการได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");
    // คนที่เข้าด้วย Roblox อย่างเดียว ถอดแล้วจะเข้าเว็บไม่ได้อีกเลย
    if ((await q.query("SELECT 1 FROM users WHERE id=$1 AND discord_id IS NULL", [targetId])).length)
      throw new ActionError(409, "สมาชิกคนนี้เข้าเว็บด้วย Roblox อย่างเดียว ต้องเชื่อม Discord ก่อนจึงถอดได้ (หรือใช้ระงับบัญชี)");
    await q.query("DELETE FROM roblox_credentials WHERE user_id=$1", [targetId]);
    const [removed] = await q.query<{ username: string }>(
      "DELETE FROM roblox_accounts WHERE user_id=$1 RETURNING username",
      [targetId],
    );
    if (removed)
      await audit(q, { actorId, source: "web", action: "roblox.unlink", targetId, detail: { roblox: removed.username } });
  });
}
