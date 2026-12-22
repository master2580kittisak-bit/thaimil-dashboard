/**
 * Passkey: เข้าเว็บด้วยการสแกนหน้า (Face ID / Windows Hello) หรือลายนิ้วมือบนอุปกรณ์ของตัวเอง
 * การสแกนเกิดในเครื่องเท่านั้น เว็บได้แค่ลายเซ็นจากกุญแจที่อุปกรณ์สร้าง จึงไม่มีรูปหน้าหรือลายนิ้วมือมาที่เว็บ
 */
import { createHash, randomBytes } from "node:crypto";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type AuthenticatorTransport,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { Db } from "../db/index.js";
import { ActionError } from "./errors.js";

export const PASSKEY_MAX = 10;
const CHALLENGE_MINUTES = 5;
const RP_NAME = "ทหารสยาม | RTA";

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

export interface PasskeyRow {
  id: string;
  name: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

export function createPasskeys(db: Db, baseUrl: string) {
  const origin = new URL(baseUrl).origin;
  const rpID = new URL(baseUrl).hostname;

  async function saveChallenge(challenge: string, userId: number | null) {
    const token = randomBytes(24).toString("base64url");
    await db.query("DELETE FROM passkey_challenges WHERE expires_at < now()");
    await db.query(
      "INSERT INTO passkey_challenges (token_hash,challenge,user_id,expires_at) VALUES ($1,$2,$3, now() + make_interval(mins => $4))",
      [sha(token), challenge, userId, CHALLENGE_MINUTES],
    );
    return token;
  }

  // ใช้ได้ครั้งเดียว: ลบทิ้งทันทีที่อ่าน
  async function takeChallenge(token: string | undefined, userId: number | null) {
    if (!token) throw new ActionError(409, "หมดเวลายืนยันตัวตน กรุณาลองใหม่");
    const [row] = await db.query<{ challenge: string; user_id: number | null }>(
      "DELETE FROM passkey_challenges WHERE token_hash=$1 AND expires_at > now() RETURNING challenge, user_id",
      [sha(token)],
    );
    if (!row || row.user_id !== userId) throw new ActionError(409, "หมดเวลายืนยันตัวตน กรุณาลองใหม่");
    return row.challenge;
  }

  return {
    async list(userId: number): Promise<PasskeyRow[]> {
      return db.query<PasskeyRow>(
        `SELECT id, name, backed_up AS "backedUp", created_at AS "createdAt", last_used_at AS "lastUsedAt"
           FROM passkeys WHERE user_id=$1 ORDER BY created_at`,
        [userId],
      );
    },

    async registerOptions(userId: number) {
      const [user] = await db.query<{ discord_name: string }>("SELECT discord_name FROM users WHERE id=$1", [userId]);
      if (!user) throw new ActionError(404, "ไม่พบบัญชี");
      const existing = await db.query<{ id: string; transports: string[] }>("SELECT id, transports FROM passkeys WHERE user_id=$1", [userId]);
      if (existing.length >= PASSKEY_MAX) throw new ActionError(409, `เพิ่มได้สูงสุด ${PASSKEY_MAX} อุปกรณ์ ลบอันเก่าก่อน`);
      const options = await generateRegistrationOptions({
        rpName: RP_NAME,
        rpID,
        userID: new TextEncoder().encode(`rta-${userId}`),
        userName: user.discord_name,
        userDisplayName: user.discord_name,
        attestationType: "none",
        excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports as AuthenticatorTransport[] })),
        authenticatorSelection: { residentKey: "required", userVerification: "required" },
      });
      return { options, token: await saveChallenge(options.challenge, userId) };
    },

    async registerVerify(userId: number, token: string | undefined, response: RegistrationResponseJSON, name: string) {
      const expectedChallenge = await takeChallenge(token, userId);
      let result;
      try {
        result = await verifyRegistrationResponse({ response, expectedChallenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true });
      } catch {
        throw new ActionError(400, "ยืนยันอุปกรณ์ไม่สำเร็จ กรุณาลองใหม่");
      }
      if (!result.verified) throw new ActionError(400, "ยืนยันอุปกรณ์ไม่สำเร็จ กรุณาลองใหม่");
      const { credential, credentialBackedUp } = result.registrationInfo;
      const [count] = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM passkeys WHERE user_id=$1", [userId]);
      if ((count?.n ?? 0) >= PASSKEY_MAX) throw new ActionError(409, `เพิ่มได้สูงสุด ${PASSKEY_MAX} อุปกรณ์ ลบอันเก่าก่อน`);
      const rows = await db.query(
        `INSERT INTO passkeys (id,user_id,public_key,counter,transports,name,backed_up) VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (id) DO NOTHING RETURNING id`,
        [credential.id, userId, Buffer.from(credential.publicKey), credential.counter, credential.transports ?? [], name, credentialBackedUp],
      );
      if (!rows.length) throw new ActionError(409, "อุปกรณ์นี้ลงทะเบียนไว้แล้ว");
      return credential.id;
    },

    async remove(userId: number, id: string) {
      const rows = await db.query("DELETE FROM passkeys WHERE id=$1 AND user_id=$2 RETURNING id", [id, userId]);
      if (!rows.length) throw new ActionError(404, "ไม่พบอุปกรณ์นี้");
    },

    async loginOptions() {
      const options = await generateAuthenticationOptions({ rpID, userVerification: "required" });
      return { options, token: await saveChallenge(options.challenge, null) };
    },

    /** คืน userId ของเจ้าของ passkey เมื่อยืนยันผ่าน */
    async loginVerify(token: string | undefined, response: AuthenticationResponseJSON): Promise<number> {
      const expectedChallenge = await takeChallenge(token, null);
      const [row] = await db.query<{ id: string; user_id: number; public_key: Uint8Array; counter: string | number; transports: string[] }>(
        "SELECT id, user_id, public_key, counter, transports FROM passkeys WHERE id=$1",
        [response.id],
      );
      if (!row) throw new ActionError(401, "อุปกรณ์นี้ยังไม่ได้ลงทะเบียนกับเว็บ เข้าด้วยวิธีเดิมแล้วเพิ่มในหน้าโปรไฟล์ก่อน");
      let result;
      try {
        result = await verifyAuthenticationResponse({
          response,
          expectedChallenge,
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
          credential: { id: row.id, publicKey: new Uint8Array(row.public_key), counter: Number(row.counter), transports: row.transports as AuthenticatorTransport[] },
        });
      } catch {
        throw new ActionError(401, "ยืนยันตัวตนไม่สำเร็จ กรุณาลองใหม่");
      }
      if (!result.verified) throw new ActionError(401, "ยืนยันตัวตนไม่สำเร็จ กรุณาลองใหม่");
      await db.query("UPDATE passkeys SET counter=$1, last_used_at=now() WHERE id=$2", [result.authenticationInfo.newCounter, row.id]);
      return row.user_id;
    },
  };
}
export type Passkeys = ReturnType<typeof createPasskeys>;
