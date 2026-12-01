import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { ActionError } from "../src/server/services/errors.js";
import { seed } from "../src/server/services/permissions.js";
import { parsePlayerState, robloxApi } from "../src/server/services/roblox.js";

const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "x",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: "100000000000000001",
  ROBLOX_API_KEY: "",
  DISCORD_BOT_TOKEN: "",
  DISCORD_GUILD_ID: "",
  DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "",
  CRON_SECRET: "",
  GAME_LINK_SECRET: "",
  DISCORD_LOG_CHANNEL_ID: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

// Roblox ปลอม
const about: Record<string, string> = {};
const trained = new Set<string>();
let dataStoreDown = false;
const ids: Record<string, string> = { soldier: "11", other: "22" };

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, cookies: { sid }, headers: { origin: config.BASE_URL } });
  const me = async () => (await call("GET", "/api/me")).json();
  return { call, me, id: (await me()).user.id as number };
}

describe("เชื่อมบัญชี Roblox", () => {
  let owner: Awaited<ReturnType<typeof login>>;
  let a: Awaited<ReturnType<typeof login>>;
  let b: Awaited<ReturnType<typeof login>>;

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
      roblox: {
        setTeam: async () => {},
        publishTeam: async () => {},
        findUser: async (name) => (ids[name] ? { id: ids[name]!, name, displayName: name.toUpperCase() } : null),
        getAbout: async (id) => about[id] ?? "",
        readPlayerState: async (id) => {
          if (dataStoreDown) throw new ActionError(502, "ล่ม");
          return parsePlayerState(trained.has(id) ? { BasicTrainingDone: true, UnlockedTeams: { กองทัพบก: true } } : null);
        },
      },
    });
    owner = await login(config.OWNER_DISCORD_ID);
    a = await login("100000000000000002");
    b = await login("100000000000000003");
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("ชื่อที่ไม่มีจริงหรือรูปแบบผิดถูกปฏิเสธ", async () => {
    expect((await a.call("POST", "/api/me/roblox/start", { username: "nobody" })).statusCode).toBe(404);
    expect((await a.call("POST", "/api/me/roblox/start", { username: "a b/../c" })).statusCode).toBe(400);
    expect((await a.call("POST", "/api/me/roblox/verify")).statusCode).toBe(409);
  });

  it("ไม่มีรหัสใน About เชื่อมไม่ได้ ใส่แล้วเชื่อมได้ และยังไม่ฝึกยังไม่เปิดใช้งาน", async () => {
    await a.call("POST", "/api/me/roblox/start", { username: "soldier" });
    const { code } = (await a.me()).pendingLink;
    expect((await a.call("POST", "/api/me/roblox/verify")).statusCode).toBe(409);
    about["11"] = `สวัสดี\n${code.toUpperCase()}`;
    expect((await a.call("POST", "/api/me/roblox/verify")).statusCode).toBe(200);
    const me = await a.me();
    expect(me.roblox).toMatchObject({ robloxId: "11", trainingDone: false, unlockedTeams: [] });
    expect(me.pendingLink).toBeNull();
    expect(me.user.status).toBe("pending");
  });

  it("บัญชี Roblox เดียวใช้ซ้ำไม่ได้ และเชื่อมบัญชีที่สองไม่ได้", async () => {
    expect((await b.call("POST", "/api/me/roblox/start", { username: "soldier" })).statusCode).toBe(409);
    expect((await a.call("POST", "/api/me/roblox/start", { username: "other" })).statusCode).toBe(409);
  });

  it("ฝึกจบแล้วตรวจสถานะ -> เปิดใช้งานอัตโนมัติและบันทึก Log", async () => {
    trained.add("11");
    expect((await a.call("POST", "/api/me/roblox/sync")).statusCode).toBe(200);
    const me = await a.me();
    expect(me.user.status).toBe("active");
    expect(me.roblox.unlockedTeams).toEqual(["กองทัพบก"]);
    expect(me.history[0]).toMatchObject({ action: "member.status", source: "system" });
  });

  it("อ่าน DataStore ไม่ได้ ยังเชื่อมบัญชีได้พร้อมคำเตือน", async () => {
    await b.call("POST", "/api/me/roblox/start", { username: "other" });
    about["22"] = (await b.me()).pendingLink.code;
    dataStoreDown = true;
    const res = await b.call("POST", "/api/me/roblox/verify");
    dataStoreDown = false;
    expect(res.json().warning).toContain("ล่ม");
    expect((await b.me()).roblox.syncedAt).toBeNull();
  });

  it("เฉพาะผู้มีสิทธิ์ยกเลิกการเชื่อมได้", async () => {
    expect((await b.call("DELETE", `/api/members/${a.id}/roblox`)).statusCode).toBe(403);
    expect((await owner.call("DELETE", `/api/members/${a.id}/roblox`)).statusCode).toBe(200);
    expect((await a.me()).roblox).toBeNull();
  });

  it("บัญชีถูกระงับเชื่อมหรือตรวจไม่ได้", async () => {
    await db.query("UPDATE users SET status='suspended' WHERE id=$1", [b.id]);
    expect((await b.call("POST", "/api/me/roblox/sync")).statusCode).toBe(403);
  });
});

describe("อ่านข้อมูลจาก Open Cloud", () => {
  it("แปลงข้อมูล PlayerData", () => {
    expect(parsePlayerState({ BasicTrainingDone: true, UnlockedTeams: { ก: true, ข: false } })).toEqual({ trainingDone: true, unlockedTeams: ["ก"] });
    expect(parsePlayerState({ UnlockedTeams: [] })).toEqual({ trainingDone: false, unlockedTeams: [] });
  });

  it("เรียก endpoint ถูกต้อง, 404 = ยังไม่มีข้อมูล, 403 = แจ้งว่า key ใช้ไม่ได้", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetchMock.mockResolvedValueOnce(Response.json({ value: { BasicTrainingDone: true } }));
    expect((await robloxApi("k", "99").readPlayerState("5")).trainingDone).toBe(true);
    expect(fetchMock.mock.calls[0]![0]).toBe("https://apis.roblox.com/cloud/v2/universes/99/data-stores/PlayerData/entries/5");
    fetchMock.mockResolvedValueOnce(new Response("", { status: 404 }));
    expect((await robloxApi("k", "99").readPlayerState("5")).trainingDone).toBe(false);
    fetchMock.mockResolvedValueOnce(new Response("", { status: 403 }));
    await expect(robloxApi("k", "99").readPlayerState("5")).rejects.toThrow("API Key");
    await expect(robloxApi("", "99").readPlayerState("5")).rejects.toThrow("ROBLOX_API_KEY");
    vi.restoreAllMocks();
  });
});
