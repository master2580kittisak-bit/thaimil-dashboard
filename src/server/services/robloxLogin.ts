/** เข้าเว็บด้วยชื่อ Roblox + รหัสผ่านของเว็บ (ไม่ใช่รหัสผ่าน Roblox) พิสูจน์เจ้าของบัญชีด้วยคำในช่อง About */
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Db, Queryable } from "../db/index.js";
import { audit } from "./audit.js";
import type { DiscordProfile } from "./auth.js";
import { ActionError } from "./errors.js";
import { activateIfEligible, aboutHasCode, CODE_MINUTES, makeCode } from "./linking.js";
import type { RobloxApi } from "./roblox.js";

export const PASSWORD_MIN = 8;
export const MAX_FAILED = 8;
export const LOCK_MINUTES = 15;

const sha = (token: string) => createHash("sha256").update(token).digest("hex");

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFKC"), salt, 32, { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key))),
  );

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString("base64url")}$${(await derive(password, salt)).toString("base64url")}`;
}

export async function checkPassword(password: string, stored: string): Promise<boolean> {
  const [, salt, hash] = stored.split("$");
  const expected = Buffer.from(hash!, "base64url");
  return timingSafeEqual(await derive(password, Buffer.from(salt!, "base64url")), expected);
}

// ใช้เมื่อไม่พบบัญชี เพื่อให้เวลาตอบใกล้เคียงกัน เดาไม่ได้ว่าชื่อไหนมีบัญชี
const DUMMY = `scrypt$${"A".repeat(22)}$${"A".repeat(43)}`;
const wrong = () =>
  new ActionError(401, `ชื่อหรือรหัสผ่านไม่ถูกต้อง ถ้ายังไม่เคยตั้งรหัสผ่านให้กด "สมัครหรือลืมรหัส" (ลองผิดหลายครั้งระบบจะพัก ${LOCK_MINUTES} นาที)`);

export async function passwordLogin(db: Db, username: string, password: string): Promise<number> {
  // จองสิทธิ์ลองก่อนตรวจ: ยิงพร้อมกันหลายคำขอก็นับครบทุกครั้ง
  const [cred] = await db.query<{ user_id: number; password_hash: string }>(
    `UPDATE roblox_credentials c SET
            failed = CASE WHEN c.locked_until IS NULL THEN c.failed + 1 ELSE 1 END,
            locked_until = CASE WHEN c.locked_until IS NULL AND c.failed + 1 >= $2 THEN now() + make_interval(mins => $3) END
       FROM roblox_accounts r
      WHERE r.user_id = c.user_id AND lower(r.username) = lower($1) AND (c.locked_until IS NULL OR c.locked_until < now())
      RETURNING c.user_id, c.password_hash`,
    [username, MAX_FAILED, LOCK_MINUTES],
  );
  const ok = await checkPassword(password, cred?.password_hash ?? DUMMY);
  if (!cred || !ok) throw wrong();
  await db.query("UPDATE roblox_credentials SET failed=0, locked_until=NULL WHERE user_id=$1", [cred.user_id]);
  await db.query("UPDATE users SET last_login_at=now() WHERE id=$1", [cred.user_id]);
  return cred.user_id;
}

/** ขอคำยืนยัน คืน token ให้เก็บใน cookie */
export async function startRobloxLogin(db: Db, roblox: RobloxApi, username: string) {
  const found = await roblox.findUser(username);
  if (!found) throw new ActionError(404, "ไม่พบชื่อผู้ใช้ Roblox นี้ (ใช้ Username ไม่ใช่ Display Name)");
  const token = randomBytes(32).toString("base64url");
  const code = makeCode();
  await db.query("DELETE FROM roblox_login_codes WHERE expires_at < now()");
  await db.query(
    `INSERT INTO roblox_login_codes (token_hash,roblox_id,username,code,expires_at)
     VALUES ($1,$2,$3,$4, now() + make_interval(mins => $5))`,
    [sha(token), found.id, found.name, code, CODE_MINUTES],
  );
  return { token, robloxId: found.id, username: found.name, code, expiresAt: new Date(Date.now() + CODE_MINUTES * 60_000).toISOString() };
}

const savePassword = async (q: Queryable, userId: number, hash: string) =>
  q.query(
    `INSERT INTO roblox_credentials (user_id,password_hash) VALUES ($1,$2)
     ON CONFLICT (user_id) DO UPDATE SET password_hash=excluded.password_hash, failed=0, locked_until=NULL, updated_at=now()`,
    [userId, hash],
  );

/** ตรวจคำใน About แล้วเข้าบัญชีเดิมที่เชื่อม Roblox นี้ไว้ หรือสมัครใหม่ พร้อมตั้งรหัสผ่าน */
export async function finishRobloxLogin(db: Db, roblox: RobloxApi, token: string, password: string): Promise<{ userId: number; isNew: boolean }> {
  const [pending] = await db.query<{ roblox_id: string; username: string; code: string }>(
    "SELECT roblox_id,username,code FROM roblox_login_codes WHERE token_hash=$1 AND expires_at > now()",
    [sha(token)],
  );
  if (!pending) throw new ActionError(409, "รหัสหมดอายุแล้ว กรุณาขอรหัสใหม่");
  if (!aboutHasCode(await roblox.getAbout(pending.roblox_id), pending.code))
    throw new ActionError(409, "ยังไม่พบรหัสในช่อง About กด Save ในหน้าโปรไฟล์ Roblox แล้วลองอีกครั้ง");
  const displayName = (await roblox.findUser(pending.username))?.displayName ?? pending.username;
  const hash = await hashPassword(password);

  return db.tx(async (q) => {
    const used = await q.query("DELETE FROM roblox_login_codes WHERE token_hash=$1 RETURNING 1", [sha(token)]);
    if (!used.length) throw new ActionError(409, "รหัสนี้ถูกใช้ไปแล้ว");
    const [linked] = await q.query<{ user_id: number }>(
      "UPDATE roblox_accounts SET username=$2, display_name=$3 WHERE roblox_id=$1 RETURNING user_id",
      [pending.roblox_id, pending.username, displayName],
    );
    let userId = linked?.user_id;
    if (!userId) {
      const [user] = await q.query<{ id: number }>(
        "INSERT INTO users (discord_name,rank_id) VALUES ($1,(SELECT id FROM ranks ORDER BY sort_order LIMIT 1)) RETURNING id",
        [pending.username],
      );
      userId = user!.id;
      await q.query("INSERT INTO user_roles (user_id,role_id) SELECT $1,id FROM roles WHERE key='member'", [userId]);
      const added = await q.query(
        "INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING 1",
        [userId, pending.roblox_id, pending.username, displayName],
      );
      if (!added.length) throw new ActionError(409, "บัญชี Roblox นี้เพิ่งถูกใช้สมัคร กรุณาลองเข้าสู่ระบบอีกครั้ง");
      await audit(q, { actorId: userId, source: "web", action: "member.register", targetId: userId });
      await audit(q, { actorId: userId, source: "web", action: "roblox.link", targetId: userId, detail: { roblox: pending.username } });
    }
    await savePassword(q, userId, hash);
    await audit(q, { actorId: userId, source: "web", action: "auth.password", targetId: userId });
    // ตั้งรหัสใหม่ = เตะทุกเครื่องที่เคยเข้าไว้ออก
    await q.query("DELETE FROM sessions WHERE user_id=$1", [userId]);
    await q.query("UPDATE users SET last_login_at=now() WHERE id=$1", [userId]);
    return { userId, isNew: !linked };
  });
}

/** สมาชิกที่เชื่อม Roblox แล้วตั้งรหัสครั้งแรกจากหน้าโปรไฟล์ (เปลี่ยนรหัสต้องยืนยันผ่าน About ใหม่) */
export async function setFirstPassword(db: Db, userId: number, password: string): Promise<void> {
  if (!(await db.query("SELECT 1 FROM roblox_accounts WHERE user_id=$1", [userId])).length)
    throw new ActionError(409, "เชื่อมบัญชี Roblox ก่อนจึงจะตั้งรหัสผ่านได้");
  const hash = await hashPassword(password);
  await db.tx(async (q) => {
    const added = await q.query(
      "INSERT INTO roblox_credentials (user_id,password_hash) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING 1",
      [userId, hash],
    );
    if (!added.length) throw new ActionError(409, 'ตั้งรหัสผ่านไว้แล้ว ถ้าลืมให้กด "สมัครหรือลืมรหัส" ในหน้าเข้าสู่ระบบ');
    await audit(q, { actorId: userId, source: "web", action: "auth.password", targetId: userId });
  });
}

/**
 * สมาชิกที่เข้าด้วย Roblox มาเชื่อม Discord ภายหลัง คืนบัญชีที่ใช้ต่อ
 * ถ้า Discord นั้นมีบัญชีอยู่แล้ว (ยังไม่เชื่อม Roblox) และบัญชี Roblox ยังรอเปิดใช้งาน จะรวมเข้าบัญชี Discord เดิม
 */
export function connectDiscord(db: Db, userId: number, p: DiscordProfile, requireGuild: boolean): Promise<number> {
  return db.tx(async (q) => {
    const [me] = await q.query<{ discord_id: string | null; status: string }>("SELECT discord_id,status FROM users WHERE id=$1 FOR UPDATE", [userId]);
    if (!me || me.status === "suspended") throw new ActionError(403, "บัญชีนี้เชื่อม Discord ไม่ได้");
    if (me.discord_id) throw new ActionError(409, "บัญชีนี้เชื่อม Discord แล้ว");
    const [other] = await q.query<{ id: number; linked: boolean }>(
      "SELECT id, EXISTS (SELECT 1 FROM roblox_accounts WHERE user_id=users.id) AS linked FROM users WHERE discord_id=$1 FOR UPDATE",
      [p.id],
    );
    let target = userId;
    if (other) {
      const roles = await q.query("SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=$1 AND r.key IS DISTINCT FROM 'member'", [userId]);
      if (other.linked || me.status !== "pending" || roles.length)
        throw new ActionError(409, "Discord นี้มีบัญชีในเว็บอยู่แล้ว กรุณาติดต่อทีมงานให้รวมบัญชี");
      target = other.id;
      await q.query("DELETE FROM roblox_link_codes WHERE user_id=$1", [target]);
      await q.query("UPDATE roblox_accounts SET user_id=$2 WHERE user_id=$1", [userId, target]);
      await q.query("UPDATE roblox_credentials SET user_id=$2 WHERE user_id=$1", [userId, target]);
      await q.query("DELETE FROM users WHERE id=$1", [userId]);
    }
    await q.query("UPDATE users SET discord_id=$2, discord_name=$3, avatar=$4, in_guild=COALESCE($5,in_guild), last_login_at=now() WHERE id=$1", [
      target, p.id, p.name, p.avatar, p.inGuild ?? null,
    ]);
    await audit(q, { actorId: target, source: "web", action: "discord.link", targetId: target });
    await activateIfEligible(q, target, requireGuild);
    return target;
  });
}
