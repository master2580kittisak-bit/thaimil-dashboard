import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import { loadConfig, type Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";

const config: Config = {
  NODE_ENV: "production",
  PORT: 0,
  BASE_URL: "https://example.up.railway.app",
  DATABASE_URL: "postgresql://unused",
  DISCORD_CLIENT_ID: "x",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: "100000000000000001",
  DISCORD_BOT_TOKEN: "",
  DISCORD_LOG_CHANNEL_ID: "",
  DISCORD_GUILD_ID: "",
  DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "",
  CRON_SECRET: "",
  GAME_LINK_SECRET: "",
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

describe("โหมด production", () => {
  let db: Db;
  let app: Awaited<ReturnType<typeof buildApp>>;
  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: robloxApi("", "1"),
      discord: { authorizeUrl: (s) => `https://discord.test/?state=${s}`, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
    });
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  const hit = (ip: string) => app.inject({ url: "/auth/discord", headers: { "x-real-ip": ip } });

  it("cookie เป็น Secure และมีหัวความปลอดภัย", async () => {
    const res = await hit("10.0.0.9");
    expect(res.cookies[0]).toMatchObject({ secure: true, httpOnly: true, sameSite: "Lax" });
    expect(res.headers["strict-transport-security"]).toContain("max-age");
    expect(res.headers["content-security-policy"]).toContain("default-src 'self'");
  });

  it("จำกัดจำนวนคำขอแยกตาม X-Real-IP", async () => {
    for (let i = 0; i < 20; i++) expect((await hit("10.0.0.1")).statusCode).toBe(302);
    expect((await hit("10.0.0.1")).statusCode).toBe(429);
    expect((await hit("10.0.0.2")).statusCode).toBe(302);
  });

  it("ไม่ยอมเปิดถ้าไม่มีฐานข้อมูลหรือใช้ http", () => {
    const before = { ...process.env };
    const base = { NODE_ENV: "production", DISCORD_CLIENT_ID: "x", DISCORD_CLIENT_SECRET: "x", OWNER_DISCORD_ID: "100000000000000001" };
    try {
      Object.assign(process.env, base, { BASE_URL: "https://a.test", DATABASE_URL: "" });
      expect(() => loadConfig()).toThrow("DATABASE_URL");
      Object.assign(process.env, base, { BASE_URL: "http://a.test", DATABASE_URL: "postgresql://x" });
      expect(() => loadConfig()).toThrow("https");
    } finally {
      process.env = before;
    }
  });
});
