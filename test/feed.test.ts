/** บันทึกในเกม: ฆ่า จับกุม เข้าออก -> เว็บ + Discord */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import { createFeedPoster, feedLine, setupFeedChannels } from "../src/server/services/gameFeed.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";

const OWNER = "100000000000000001";
const GUILD = "900000000000000009";
const SECRET = "game-link-secret-for-tests-0123456789";

const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "777",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER,
  DISCORD_BOT_TOKEN: "BOT-TOKEN",
  DISCORD_LOG_CHANNEL_ID: "",
  DISCORD_GUILD_ID: GUILD,
  DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "",
  CRON_SECRET: "",
  GAME_LINK_SECRET: SECRET,
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "555",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};
const group: GroupApi = {
  listRoles: async () => [],
  getMembership: async () => null,
  listMemberships: async () => [],
  assignRole: vi.fn(async () => {}),
  unassignRole: vi.fn(async () => {}),
};

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let sid: { owner: string; soldier: string };

const now = () => Math.floor(Date.now() / 1000);
const feed = (data: object, jobId = "job-abcdef") => ({
  id: randomUUID(),
  sentAt: now(),
  universeId: "555",
  placeId: "1",
  jobId,
  type: "feed",
  data,
});
const send = (payload: object) =>
  app.inject({ method: "POST", url: "/api/game-link/events", payload, headers: { authorization: `Bearer ${SECRET}` } });
const get = (url: string, who: keyof typeof sid = "soldier") => app.inject({ method: "GET", url, cookies: { sid: sid[who] } });

const alpha = { id: "11", name: "Alpha_1", team: "ทหารราบ" };
const bravo = { id: "22", name: "Bravo**2", team: "ตำรวจทหาร" };

beforeAll(async () => {
  db = await openDb("");
  await migrate(db);
  await seed(db);
  app = await buildApp({
    db,
    config,
    roblox: robloxApi("", "555"),
    groupApi: group,
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const owner = await upsertMember(db, { id: OWNER, name: "owner", avatar: null }, OWNER);
  const soldier = await upsertMember(db, { id: "100000000000000002", name: "soldier", avatar: null }, OWNER);
  await db.query("UPDATE users SET status='active' WHERE id=$1", [soldier]);
  sid = { owner: await createSession(db, owner), soldier: await createSession(db, soldier) };
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe("เกมส่งบันทึก", () => {
  it("เก็บฆ่า จับกุม ปล่อยตัว เข้าออก และรายชื่อคนออนไลน์ ส่งซ้ำไม่นับซ้ำ", async () => {
    const e = feed({
      items: [
        { kind: "join", at: now() - 50, actor: alpha },
        { kind: "kill", at: now() - 40, actor: alpha, target: bravo, weapon: "M4A1", distance: 31.6, headshot: true, area: "ลานฝึก" },
        { kind: "arrest", at: now() - 30, actor: bravo, target: alpha, weapon: "กุญแจมือ", area: "ประตูค่าย" },
        { kind: "release", at: now() - 10, actor: bravo, target: alpha, seconds: 20 },
        { kind: "leave", at: now(), actor: alpha, seconds: 3725 },
      ],
      online: [bravo],
    });
    expect((await send(e)).json()).toEqual({ ok: true, duplicate: false });
    expect((await send(e)).json()).toEqual({ ok: true, duplicate: true });
    const [n] = await db.query("SELECT count(*)::int AS n FROM game_feed");
    expect(n!.n).toBe(5);

    const list = (await get("/api/feed")).json();
    expect(list.items.map((i: { kind: string }) => i.kind)).toEqual(["leave", "release", "arrest", "kill", "join"]);
    expect(list.items[3].detail).toEqual({ weapon: "M4A1", distance: 32, headshot: true, area: "ลานฝึก" });
    expect((await get("/api/feed?kind=police")).json().items).toHaveLength(2);
    expect((await get("/api/feed?q=bravo")).json().items).toHaveLength(3);

    const o = (await get("/api/feed/overview")).json();
    expect(o.online).toBe(1);
    expect(o.today).toMatchObject({ kills: 1, arrests: 1, joins: 1 });
    expect(o.topKillers[0]).toMatchObject({ name: "Alpha_1", count: 1 });
    expect(o.activity24h).toHaveLength(24);
    expect(o.activity24h[23]).toBe(2);
    expect(o.discord).toMatchObject({ ready: false, canSetup: false });
  });

  it("รับชุดว่างเป็น heartbeat และปฏิเสธข้อมูลผิดรูปแบบ", async () => {
    expect((await send(feed({ items: [], online: [] }, "job-2"))).statusCode).toBe(200);
    expect((await send(feed({ items: [{ kind: "teleport", at: now() }] }))).statusCode).toBe(400);
    expect((await send(feed({ items: [{ kind: "kill", at: now(), actor: { id: "abc", name: "x" } }] }))).statusCode).toBe(400);
  });

  it("ต้องเข้าสู่ระบบจึงดูได้", async () => {
    expect((await app.inject({ method: "GET", url: "/api/feed" })).statusCode).toBe(401);
  });
});

describe("Discord", () => {
  it("ข้อความกันการจัดรูปแบบจากชื่อผู้เล่น", () => {
    const line = feedLine({
      id: 1, kind: "kill", job_id: "j", actor_name: "Alpha_1", actor_team: null, target_name: "Bravo**2", target_team: "ตำรวจทหาร",
      detail: { weapon: "M4", distance: 12 }, unix: 1700000000,
    });
    expect(line).toBe("<t:1700000000:T> ☠️ **Alpha\\_1** สังหาร **Bravo\\*\\*2** (ตำรวจทหาร) · 🔫 M4 · 12 ม.");
  });

  it("สร้างหมวดและห้องอ่านอย่างเดียว 3 ห้อง แล้วส่งบันทึกเข้าห้องตามชนิด", async () => {
    const calls: { url: string; method: string; body: any }[] = [];
    let next = 500;
    const http = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: u, method: init?.method ?? "GET", body });
      if (u.endsWith("/users/@me")) return Response.json({ id: "42" });
      if (u.endsWith(`/guilds/${GUILD}/channels`) && init?.method === "GET") return Response.json([]);
      return Response.json({ id: String(next++) });
    }) as unknown as typeof fetch;

    const ids = await setupFeedChannels(db, "BOT-TOKEN", GUILD, http);
    expect(ids).toEqual({ categoryId: "500", kill_id: "501", arrest_id: "502", presence_id: "503" });
    const created = calls.filter((c) => c.method === "POST");
    expect(created).toHaveLength(4);
    const everyone = created[1]!.body.permission_overwrites.find((o: { id: string }) => o.id === GUILD);
    expect(BigInt(everyone.deny) & (1n << 11n)).toBe(1n << 11n); // พิมพ์ไม่ได้
    expect(BigInt(everyone.allow) & (1n << 10n)).toBe(1n << 10n); // แต่มองเห็น
    const bot = created[1]!.body.permission_overwrites.find((o: { id: string }) => o.id === "42");
    expect(BigInt(bot.allow) & (1n << 11n)).toBe(1n << 11n);

    calls.length = 0;
    await createFeedPoster(db, "BOT-TOKEN", http)();
    const posts = calls.filter((c) => c.url.includes("/messages"));
    expect(posts.map((p) => p.url.split("/channels/")[1]!.split("/")[0])).toEqual(["501", "502", "503"]);
    expect(posts[1]!.body.embeds[0].description).toContain("ใส่กุญแจมือ");
    expect(posts[1]!.body.embeds[0].description).toContain("ถูกคุม 20 วินาที");
    expect(posts[2]!.body.embeds[0].description).toContain("อยู่ 1 ชม. 2 นาที");
    expect(posts[0]!.body.allowed_mentions).toEqual({ parse: [] });

    // ส่งแล้วไม่ส่งซ้ำ
    calls.length = 0;
    await createFeedPoster(db, "BOT-TOKEN", http)();
    expect(calls.filter((c) => c.url.includes("/messages"))).toHaveLength(0);

    // ตั้งซ้ำ: ใช้ห้องเดิม (แค่บังคับสิทธิ์อ่านอย่างเดียวซ้ำ)
    calls.length = 0;
    const again = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/users/@me")) return Response.json({ id: "42" });
      if (u.endsWith(`/guilds/${GUILD}/channels`)) return Response.json(["500", "501", "502", "503"].map((id) => ({ id, type: 0 })));
      calls.push({ url: u, method: init?.method ?? "GET", body: null });
      return Response.json({});
    }) as unknown as typeof fetch;
    expect(await setupFeedChannels(db, "BOT-TOKEN", GUILD, again)).toEqual(ids);
    expect(calls.every((c) => c.method === "PATCH")).toBe(true);
  });

  it("บอทไม่มีสิทธิ์ แจ้งให้เปิด Manage Channels", async () => {
    const denied = (async (url: string | URL | Request) =>
      String(url).endsWith("/users/@me") ? Response.json({ id: "42" }) : new Response("{}", { status: 403 })) as typeof fetch;
    await db.query("UPDATE game_feed_channels SET category_id=NULL, kill_id=NULL, arrest_id=NULL, presence_id=NULL");
    await expect(setupFeedChannels(db, "BOT-TOKEN", GUILD, denied)).rejects.toThrow("Manage Channels");
  });

  it("ปุ่มตั้งห้องเฉพาะผู้มีสิทธิ์ตั้งค่าระบบ", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/feed/discord-setup",
      cookies: { sid: sid.soldier },
      headers: { origin: "http://localhost:5173" },
    });
    expect(res.statusCode).toBe(403);
  });
});
