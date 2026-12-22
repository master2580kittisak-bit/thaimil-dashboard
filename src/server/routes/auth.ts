import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { logActivity, pruneActivity } from "../services/activity.js";
import { ActionError } from "../services/errors.js";
import type { GroupService } from "../services/group.js";
import { activateIfEligible, CODE_MINUTES, syncPlayer } from "../services/linking.js";
import { createSession, endSession, SESSION_DAYS, sessionUser, upsertMember } from "../services/auth.js";
import { createPasskeys } from "../services/passkeys.js";
import { audit } from "../services/audit.js";
import { connectDiscord, finishRobloxLogin, passwordLogin, PASSWORD_MIN, startRobloxLogin } from "../services/robloxLogin.js";

export const SESSION_COOKIE = "sid";
const STATE_COOKIE = "oauth_state";
const CODE_COOKIE = "rb_code";
const PASSKEY_COOKIE = "pk_chal";

// คำตอบจากอุปกรณ์ ตรวจโครงสร้างคร่าว ๆ ที่นี่ ส่วนลายเซ็นตรวจใน @simplewebauthn/server
const credentialJson = z.looseObject({ id: z.string().min(1).max(1400), rawId: z.string().max(1400), type: z.literal("public-key"), response: z.looseObject({}) });

export const robloxName = z.string().trim().regex(/^[A-Za-z0-9_]{3,20}$/);
export const newPassword = z.string().min(PASSWORD_MIN).max(128);

export function authRoutes(app: FastifyInstance, { db, config, discord, roblox, group }: Deps & { group: GroupService }) {
  const cookie = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.BASE_URL.startsWith("https://"),
    path: "/",
  };
  const requireGuild = !!config.DISCORD_GUILD_ID;
  const limit = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };
  const strict = { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  async function signIn(reply: FastifyReply, userId: number) {
    await db.tx((q) => activateIfEligible(q, userId, requireGuild));
    const token = await createSession(db, userId);
    await logActivity(db, userId, "auth.login");
    await pruneActivity(db);
    reply.setCookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_DAYS * 86400 });
  }

  // ?link=1 = เชื่อม Discord เข้ากับบัญชีที่ล็อกอินอยู่ (จำเจตนาไว้ใน state ที่ตรวจกับ cookie)
  app.get<{ Querystring: { link?: string } }>("/auth/discord", limit, async (req, reply) => {
    const state = (req.query.link ? "link." : "") + randomBytes(16).toString("base64url");
    reply.setCookie(STATE_COOKIE, state, { ...cookie, maxAge: 600 });
    return reply.redirect(discord.authorizeUrl(state));
  });

  app.get<{ Querystring: { code?: string; state?: string } }>("/auth/discord/callback", limit, async (req, reply) => {
    const { code, state } = req.query;
    const expected = req.cookies[STATE_COOKIE];
    const linking = !!expected?.startsWith("link.");
    reply.clearCookie(STATE_COOKIE, cookie);
    if (!code || !state || !expected || state !== expected) return reply.redirect(linking ? "/?error=link" : "/?error=login");
    try {
      const profile = await discord.exchange(code);
      if (linking) {
        const sid = req.cookies[SESSION_COOKIE];
        const current = sid ? await sessionUser(db, sid) : null;
        if (!current) return reply.redirect("/?error=login");
        await signIn(reply, await connectDiscord(db, current, profile, requireGuild));
        await endSession(db, sid!);
        return reply.redirect("/?linked=1");
      }
      await signIn(reply, await upsertMember(db, profile, config.OWNER_DISCORD_ID));
      return reply.redirect("/?page=home");
    } catch (err) {
      req.log.error({ err: (err as Error).message }, "discord login failed");
      if (linking) return reply.redirect(err instanceof ActionError && err.statusCode === 409 ? "/?error=linktaken" : "/?error=link");
      return reply.redirect("/?error=login");
    }
  });

  app.post("/auth/roblox/login", strict, async (req, reply) => {
    const body = z.object({ username: robloxName, password: z.string().min(1).max(128) }).parse(req.body);
    await signIn(reply, await passwordLogin(db, body.username, body.password));
    return { ok: true };
  });

  app.post("/auth/roblox/start", strict, async (req, reply) => {
    const { username } = z.object({ username: robloxName }).parse(req.body);
    const { token, ...pending } = await startRobloxLogin(db, roblox, username);
    reply.setCookie(CODE_COOKIE, token, { ...cookie, maxAge: CODE_MINUTES * 60 });
    return pending;
  });

  app.post("/auth/roblox/finish", strict, async (req, reply) => {
    const { password } = z.object({ password: newPassword }).parse(req.body);
    const token = req.cookies[CODE_COOKIE];
    if (!token) throw new ActionError(409, "รหัสหมดอายุแล้ว กรุณาขอรหัสใหม่");
    const { userId, isNew } = await finishRobloxLogin(db, roblox, token, password);
    reply.clearCookie(CODE_COOKIE, cookie);
    // เข้าเว็บได้แล้ว ถ้าอ่านข้อมูลแมพหรือกลุ่มพลาดให้กดตรวจใหม่จากหน้าโปรไฟล์
    await syncPlayer(db, roblox, userId, requireGuild).catch((err) => req.log.warn(`roblox login sync: ${(err as Error).message}`));
    await group.syncMember(userId).catch((err) => req.log.warn(`group rank sync: ${(err as Error).message}`));
    await signIn(reply, userId);
    return { ok: true, isNew };
  });

  // ---------- Passkey (สแกนหน้า / ลายนิ้วมือ) ----------
  const passkeys = createPasskeys(db, config.BASE_URL);
  const pkCookie = { ...cookie, path: "/", maxAge: 300 };
  async function currentUser(req: FastifyRequest) {
    const sid = req.cookies[SESSION_COOKIE];
    const userId = sid ? await sessionUser(db, sid) : null;
    if (!userId) throw new ActionError(401, "กรุณาเข้าสู่ระบบ");
    return userId;
  }

  app.post("/auth/passkey/options", strict, async (_req, reply) => {
    const { options, token } = await passkeys.loginOptions();
    reply.setCookie(PASSKEY_COOKIE, token, pkCookie);
    return options;
  });

  app.post("/auth/passkey/verify", strict, async (req, reply) => {
    const { response } = z.object({ response: credentialJson }).parse(req.body);
    const token = req.cookies[PASSKEY_COOKIE];
    reply.clearCookie(PASSKEY_COOKIE, cookie);
    const userId = await passkeys.loginVerify(token, response as never);
    await signIn(reply, userId);
    return { ok: true };
  });

  app.get("/api/passkeys", async (req) => ({ items: await passkeys.list(await currentUser(req)) }));

  app.post("/api/passkeys/options", strict, async (req, reply) => {
    const { options, token } = await passkeys.registerOptions(await currentUser(req));
    reply.setCookie(PASSKEY_COOKIE, token, pkCookie);
    return options;
  });

  app.post("/api/passkeys", strict, async (req, reply) => {
    const userId = await currentUser(req);
    const body = z.object({ response: credentialJson, name: z.string().trim().min(1).max(40) }).parse(req.body);
    const token = req.cookies[PASSKEY_COOKIE];
    reply.clearCookie(PASSKEY_COOKIE, cookie);
    const id = await passkeys.registerVerify(userId, token, body.response as never, body.name);
    await audit(db, { actorId: userId, source: "web", action: "passkey.add", detail: { name: body.name } });
    return { id };
  });

  app.delete<{ Params: { id: string } }>("/api/passkeys/:id", strict, async (req) => {
    const userId = await currentUser(req);
    await passkeys.remove(userId, z.string().min(1).max(1400).parse(req.params.id));
    await audit(db, { actorId: userId, source: "web", action: "passkey.remove" });
    return { ok: true };
  });

  app.post("/auth/logout", async (req, reply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (token) {
      const userId = await sessionUser(db, token);
      if (userId) await logActivity(db, userId, "auth.logout");
      await endSession(db, token);
    }
    reply.clearCookie(SESSION_COOKIE, cookie);
    return { ok: true };
  });
}
