import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { seed } from "../src/server/services/permissions.js";
import { SCOUT_POSITIONS, SCOUT_TEAM } from "../src/server/services/scoutOptions.js";

const SECRET = "scout-secret-0123456789012345678901234567";
const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "x",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: "100000000000000001",
  DISCORD_BOT_TOKEN: "",
  DISCORD_LOG_CHANNEL_ID: "",
  DISCORD_GUILD_ID: "",
  DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "",
  CRON_SECRET: "",
  GAME_LINK_SECRET: SECRET,
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, cookies: { sid }, headers: { origin: config.BASE_URL } });
  return { call, id: (await call("GET", "/api/me")).json().user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

const roleId = async (key: string) => (await db.query<{ id: number }>("SELECT id FROM roles WHERE key=$1", [key]))[0]!.id;
const give = async (who: User, target: number, key: string, team?: string) =>
  who.call("POST", `/api/members/${target}/roles`, { roleId: await roleId(key), team });
const game = (url: string, payload: object, secret = SECRET) =>
  app.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${secret}` } });
const rights = async (robloxId: string) => (await game("/api/game-link/scout", { universeId: "1", robloxId })).json();

describe("ค่ายลูกเสือ", () => {
  let owner: User, director: User, assistant: User, patrol: User, camper: User;

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: {
        findUser: async () => null,
        getAbout: async () => "",
        readPlayerState: async () => ({ trainingDone: true, unlockedTeams: [] }),
        setTeam: async () => {},
        publishTeam: async () => {},
      },
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    const users = [];
    for (let i = 1; i <= 5; i++) users.push(await login(`10000000000000000${i}`));
    [owner, director, assistant, patrol, camper] = users as [User, User, User, User, User];
    for (const u of users.slice(1)) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
    for (const [i, u] of users.entries())
      await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,'s','s')", [u.id, String(i + 1)]);
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("มีตำแหน่ง 6 ตำแหน่ง ชื่อไม่เกิน 40 ตัวอักษร และหลักสูตรตั้งต้น 3 หลักสูตร", async () => {
    const roles = await db.query<{ name: string; level: number }>("SELECT name, level FROM roles WHERE starts_with(key, 'scout_') ORDER BY level DESC, id");
    expect(roles.map((r) => [r.name, r.level])).toEqual(SCOUT_POSITIONS.map((p) => [p.name, p.level]));
    for (const name of [SCOUT_TEAM, ...roles.map((r) => r.name)]) expect([...name].length).toBeLessThanOrEqual(40);
    const courses = await db.query<{ name: string }>("SELECT name FROM courses");
    expect(courses.map((c) => c.name).sort()).toEqual(
      ["เข้าค่ายพักแรม 3 วัน 2 คืน", "ฝึกฐานผจญภัย 12 ฐาน", "อบรมนายหมู่ลูกเสือ"].sort(),
    );
  });

  it("ตำแหน่งค่ายมอบได้เฉพาะสังกัดค่าย ผู้อำนวยการมีคนเดียว และไม่ให้ลำดับทั่วเว็บ", async () => {
    expect((await give(owner, director.id, "scout_director")).statusCode).toBe(409);
    expect((await give(owner, director.id, "scout_director", "กองทัพบก")).statusCode).toBe(409);
    expect((await give(owner, director.id, "scout_director", SCOUT_TEAM)).statusCode).toBe(200);
    expect((await give(owner, camper.id, "scout_director", SCOUT_TEAM)).statusCode).toBe(409);
    expect((await director.call("GET", "/api/me")).json().level).toBeFalsy();
    expect((await game("/api/game-link/permission", { universeId: "1", robloxId: "2" })).json()).toEqual({ commander: false });
  });

  it("แมพถามสิทธิ์ได้ตามตำแหน่ง", async () => {
    await give(owner, assistant.id, "scout_assistant", SCOUT_TEAM);
    await give(owner, patrol.id, "scout_patrol", SCOUT_TEAM);
    await give(owner, camper.id, "scout_camper", SCOUT_TEAM);
    expect(await rights("1")).toMatchObject({ staff: true, patrol: true });
    expect(await rights("2")).toEqual({ staff: true, patrol: true, position: "ผู้อำนวยการค่าย" });
    expect(await rights("3")).toEqual({ staff: true, patrol: true, position: "รองผู้กำกับ" });
    expect(await rights("4")).toEqual({ staff: false, patrol: true, position: "นายหมู่ลูกเสือ" });
    expect(await rights("5")).toEqual({ staff: false, patrol: false, position: "ลูกเสือผู้เข้าค่าย" });
    expect(await rights("999")).toEqual({ staff: false, patrol: false, position: null });
    await owner.call("PATCH", `/api/members/${assistant.id}/status`, { status: "suspended" });
    expect(await rights("3")).toMatchObject({ staff: false, patrol: false });
    expect((await game("/api/game-link/scout", { universeId: "1", robloxId: "2" }, "wrong")).statusCode).toBe(401);
    expect((await game("/api/game-link/scout", { universeId: "2", robloxId: "2" })).statusCode).toBe(403);
  });

  it("รับเวลาฐานผจญภัยจากแมพ และส่งซ้ำไม่นับสองครั้ง", async () => {
    const event = {
      id: randomUUID(),
      sentAt: Math.floor(Date.now() / 1000),
      universeId: "1",
      placeId: "2",
      jobId: "job",
      type: "scout_run",
      data: { robloxId: "5", seconds: 612.5, splits: [10, 20, 30] },
    };
    expect((await game("/api/game-link/events", event)).json()).toEqual({ ok: true, duplicate: false });
    expect((await game("/api/game-link/events", event)).json()).toEqual({ ok: true, duplicate: true });
    const rows = await db.query<{ roblox_id: string; seconds: number }>("SELECT roblox_id, seconds FROM scout_runs");
    expect(rows).toEqual([{ roblox_id: "5", seconds: 612.5 }]);
    const bad = { ...event, id: randomUUID(), data: { robloxId: "5", seconds: -1, splits: [] } };
    expect((await game("/api/game-link/events", bad)).statusCode).toBe(400);
  });
});
