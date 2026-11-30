import { randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Deps } from "../app.js";
import { logActivity, pruneActivity } from "../services/activity.js";
import { activateIfEligible } from "../services/linking.js";
import { createSession, endSession, SESSION_DAYS, sessionUser, upsertMember } from "../services/auth.js";

export const SESSION_COOKIE = "sid";
const STATE_COOKIE = "oauth_state";

export function authRoutes(app: FastifyInstance, { db, config, discord }: Deps) {
  const cookie = {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: config.BASE_URL.startsWith("https://"),
    path: "/",
  };
  const limit = { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } };

  app.get("/auth/discord", limit, async (_req, reply) => {
    const state = randomBytes(16).toString("base64url");
    reply.setCookie(STATE_COOKIE, state, { ...cookie, maxAge: 600 });
    return reply.redirect(discord.authorizeUrl(state));
  });

  app.get<{ Querystring: { code?: string; state?: string } }>("/auth/discord/callback", limit, async (req, reply) => {
    const { code, state } = req.query;
    const expected = req.cookies[STATE_COOKIE];
    reply.clearCookie(STATE_COOKIE, cookie);
    if (!code || !state || !expected || state !== expected) return reply.redirect("/?error=login");
    try {
      const profile = await discord.exchange(code);
      const userId = await upsertMember(db, profile, config.OWNER_DISCORD_ID);
      await db.tx((q) => activateIfEligible(q, userId, !!config.DISCORD_GUILD_ID));
      const token = await createSession(db, userId);
      await logActivity(db, userId, "auth.login");
      await pruneActivity(db);
      reply.setCookie(SESSION_COOKIE, token, { ...cookie, maxAge: SESSION_DAYS * 86400 });
      return reply.redirect("/");
    } catch (err) {
      req.log.error({ err: (err as Error).message }, "discord login failed");
      return reply.redirect("/?error=login");
    }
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
