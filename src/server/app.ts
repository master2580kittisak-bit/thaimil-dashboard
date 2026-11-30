import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify from "fastify";
import { ZodError } from "zod";
import type { Config } from "./config.js";
import type { Db } from "./db/index.js";
import { apiRoutes } from "./routes/api.js";
import { authRoutes } from "./routes/auth.js";
import type { DiscordOAuth } from "./services/auth.js";
import type { GameControl } from "./services/gameControl.js";
import { openCloud, type OpenCloud } from "./services/openCloud.js";
import type { RobloxApi } from "./services/roblox.js";
import { createSyncer, type TeamSyncer } from "./services/teamSync.js";

export interface Deps {
  db: Db;
  config: Config;
  discord: DiscordOAuth;
  roblox: RobloxApi;
  syncer?: TeamSyncer;
  notify?: () => Promise<void>;
  cloud?: OpenCloud;
  processUnits?: () => Promise<void>;
  game?: GameControl;
}

export async function buildApp(deps: Deps) {
  const { config } = deps;
  const app = Fastify({
    // Railway อยู่หลัง proxy 1 ชั้น: เชื่อเฉพาะ hop แรก ผู้ใช้ปลอม X-Forwarded-For หลบ rate limit ไม่ได้
    trustProxy: config.NODE_ENV === "production" ? (_addr: string, hop: number) => hop === 0 : false,
    bodyLimit: 64 * 1024,
    logger:
      config.NODE_ENV === "test"
        ? false
        : { serializers: { req: (r) => ({ method: r.method, url: r.url.split("?")[0] }) } }, // ไม่ log OAuth code
  });

  await app.register(cookie);
  await app.register(rateLimit, {
    max: 300,
    timeWindow: "1 minute",
    // บน Railway IP จริงของผู้ใช้อยู่ใน X-Real-IP (ตัว proxy ของ Railway เป็นคนใส่)
    keyGenerator: (req) => (config.NODE_ENV === "production" && String(req.headers["x-real-ip"] ?? "")) || req.ip,
  });

  const origin = new URL(config.BASE_URL).origin;
  app.addHook("onRequest", async (req, reply) => {
    reply.headers({
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin",
      "content-security-policy":
        "default-src 'self'; img-src 'self' https://cdn.discordapp.com data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    });
    if (config.NODE_ENV === "production") reply.header("strict-transport-security", "max-age=31536000");
    if (req.url.startsWith("/api/") || req.url.startsWith("/auth/")) reply.header("cache-control", "no-store");
    // กัน CSRF: คำสั่งที่แก้ข้อมูลต้องมาจากหน้าเว็บของเราเท่านั้น
    if (!["GET", "HEAD", "OPTIONS"].includes(req.method) && req.headers.origin !== origin) {
      return reply.code(403).send({ error: "คำขอมาจากต้นทางที่ไม่อนุญาต" });
    }
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "ข้อมูลไม่ถูกต้อง" });
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    return reply.code(status).send({ error: status >= 500 ? "เกิดข้อผิดพลาดในระบบ" : err.message });
  });

  app.get("/healthz", async () => {
    await deps.db.query("SELECT 1");
    return { ok: true };
  });
  authRoutes(app, deps);
  apiRoutes(app, {
    ...deps,
    syncer: deps.syncer ?? createSyncer(deps.db, deps.roblox),
    cloud: deps.cloud ?? openCloud(config.ROBLOX_API_KEY, config.ROBLOX_UNIVERSE_ID),
  });

  const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));
  if (existsSync(webDir)) await app.register(fastifyStatic, { root: webDir });

  return app;
}
