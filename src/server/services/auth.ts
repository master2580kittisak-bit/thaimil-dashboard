import { createHash, randomBytes } from "node:crypto";
import type { Db } from "../db/index.js";
import { audit } from "./audit.js";

export interface DiscordProfile {
  id: string;
  name: string;
  avatar: string | null;
  /** undefined/null = ไม่ได้ตรวจหรือตรวจไม่สำเร็จ */
  inGuild?: boolean | null;
}

/** แยกเป็น interface เพื่อให้เทสต์ใส่ของปลอมได้โดยไม่ต้องยิง Discord จริง */
export interface DiscordOAuth {
  authorizeUrl(state: string): string;
  exchange(code: string): Promise<DiscordProfile>;
}

export function discordOAuth(clientId: string, clientSecret: string, redirectUri: string, guildId = ""): DiscordOAuth {
  async function checkGuild(accessToken: string): Promise<boolean | null> {
    if (!guildId) return null;
    const res = await fetch(`https://discord.com/api/v10/users/@me/guilds/${guildId}/member`, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (res?.ok) return true;
    if (res?.status === 404) return false;
    console.error(`Discord guild check: HTTP ${res?.status ?? "network"}`);
    return null; // คงค่าเดิมไว้
  }

  return {
    authorizeUrl: (state) =>
      "https://discord.com/oauth2/authorize?" +
      new URLSearchParams({ client_id: clientId, response_type: "code", redirect_uri: redirectUri, scope: guildId ? "identify guilds.members.read" : "identify", state }),
    async exchange(code) {
      const tokenRes = await fetch("https://discord.com/api/v10/oauth2/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          grant_type: "authorization_code",
          code,
          redirect_uri: redirectUri,
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!tokenRes.ok) throw new Error(`Discord token: HTTP ${tokenRes.status}`);
      const { access_token } = (await tokenRes.json()) as { access_token: string };
      const meRes = await fetch("https://discord.com/api/v10/users/@me", {
        headers: { authorization: `Bearer ${access_token}` },
        signal: AbortSignal.timeout(10_000),
      });
      if (!meRes.ok) throw new Error(`Discord user: HTTP ${meRes.status}`);
      const me = (await meRes.json()) as { id: string; username: string; global_name: string | null; avatar: string | null };
      return { id: me.id, name: me.global_name || me.username, avatar: me.avatar, inGuild: await checkGuild(access_token) };
    },
  };
}

export const SESSION_DAYS = 7;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** สร้าง/อัปเดตสมาชิกจาก Discord และตั้ง Owner คนแรก */
export function upsertMember(db: Db, p: DiscordProfile, ownerDiscordId: string): Promise<number> {
  return db.tx(async (q) => {
    const [user] = await q.query<{ id: number; inserted: boolean }>(
      `INSERT INTO users (discord_id,discord_name,avatar,rank_id)
       VALUES ($1,$2,$3,(SELECT id FROM ranks ORDER BY sort_order LIMIT 1))
       ON CONFLICT (discord_id) DO UPDATE SET discord_name=excluded.discord_name, avatar=excluded.avatar, last_login_at=now()
       RETURNING id, (xmax = 0) AS inserted`,
      [p.id, p.name, p.avatar],
    );
    const id = user!.id;
    if (p.inGuild != null) await q.query("UPDATE users SET in_guild=$2 WHERE id=$1", [id, p.inGuild]);
    await q.query(
      "INSERT INTO user_roles (user_id,role_id) SELECT $1,id FROM roles WHERE key='member' ON CONFLICT DO NOTHING",
      [id],
    );
    if (user!.inserted) await audit(q, { actorId: id, source: "web", action: "member.register", targetId: id });

    if (p.id === ownerDiscordId) {
      await q.query("SELECT id FROM roles WHERE key='owner' FOR UPDATE");
      const owners = await q.query(
        "SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE r.key='owner' LIMIT 1",
      );
      if (!owners.length) {
        await q.query("UPDATE users SET status='active' WHERE id=$1", [id]);
        await q.query("INSERT INTO user_roles (user_id,role_id) SELECT $1,id FROM roles WHERE key='owner'", [id]);
        await audit(q, { actorId: null, source: "system", action: "owner.bootstrap", targetId: id });
      }
    }
    return id;
  });
}

export async function createSession(db: Db, userId: number): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await db.query("DELETE FROM sessions WHERE expires_at < now()");
  await db.query(
    "INSERT INTO sessions (token_hash,user_id,expires_at) VALUES ($1,$2, now() + make_interval(days => $3))",
    [hash(token), userId, SESSION_DAYS],
  );
  return token;
}

/** เข้าสู่ระบบมาแล้วกี่นาที (null = ไม่มีเซสชัน) */
export async function sessionAge(db: Db, token: string): Promise<number | null> {
  const [row] = await db.query<{ age: number }>(
    "SELECT (extract(epoch FROM now() - (expires_at - make_interval(days => $2))) / 60)::float8 AS age FROM sessions WHERE token_hash=$1 AND expires_at > now()",
    [hash(token), SESSION_DAYS],
  );
  return row?.age ?? null;
}

export async function sessionUser(db: Db, token: string): Promise<number | null> {
  const [row] = await db.query<{ user_id: number }>(
    "SELECT user_id FROM sessions WHERE token_hash=$1 AND expires_at > now()",
    [hash(token)],
  );
  return row?.user_id ?? null;
}

export async function endSession(db: Db, token: string): Promise<void> {
  await db.query("DELETE FROM sessions WHERE token_hash=$1", [hash(token)]);
}
