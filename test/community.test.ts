import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";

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
  GAME_LINK_SECRET: "",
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

const post = (title: string, extra: object = {}) => ({ title, body: "<script>x</script>", category: "news", pinned: false, ...extra });

describe("ประกาศและทำเนียบ", () => {
  let owner: User, member: User, pending: User, suspended: User;

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: robloxApi("", "1"),
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: code.endsWith("1") ? "abc" : null }),
      },
    });
    owner = await login(config.OWNER_DISCORD_ID);
    member = await login("100000000000000002");
    pending = await login("100000000000000003");
    suspended = await login("100000000000000004");
    await owner.call("PATCH", `/api/members/${member.id}/status`, { status: "active" });
    await owner.call("PATCH", `/api/members/${suspended.id}/status`, { status: "suspended" });
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("เฉพาะผู้มีสิทธิ์โพสต์/แก้/ลบได้ และข้อมูลต้องถูกรูปแบบ", async () => {
    expect((await member.call("POST", "/api/announcements", post("x"))).statusCode).toBe(403);
    expect((await owner.call("POST", "/api/announcements", post(""))).statusCode).toBe(400);
    expect((await owner.call("POST", "/api/announcements", post("x", { category: "spam" }))).statusCode).toBe(400);
    expect((await owner.call("POST", "/api/announcements", post("x", { eventAt: "พรุ่งนี้" }))).statusCode).toBe(400);
    const first = (await owner.call("POST", "/api/announcements", post("เก่า", { pinned: true }))).json().id;
    await owner.call("POST", "/api/announcements", post("ใหม่", { category: "event", eventAt: "2026-12-05T12:00:00.000Z" }));
    expect((await member.call("DELETE", `/api/announcements/${first}`)).statusCode).toBe(403);
    expect((await member.call("PUT", `/api/announcements/${first}`, post("แก้"))).statusCode).toBe(403);
    expect((await owner.call("PUT", "/api/announcements/9999", post("แก้"))).statusCode).toBe(404);
  });

  it("ปักหมุดอยู่บนสุด คนรอเปิดใช้งานอ่านได้ คนถูกระงับอ่านไม่ได้", async () => {
    const list = (await pending.call("GET", "/api/announcements")).json().announcements;
    expect(list.map((a: any) => a.title)).toEqual(["เก่า", "ใหม่"]);
    expect(list[1].eventAt).toContain("2026-12-05");
    expect((await pending.call("GET", "/api/handbook")).json().ranks[0].name).toBe("พลเอก");
    expect((await suspended.call("GET", "/api/announcements")).statusCode).toBe(403);
    expect((await app.inject("/api/announcements")).statusCode).toBe(401);
  });

  it("ทำเนียบ: เรียงยศสูงไปต่ำ เฉพาะคนใช้งานได้ ไม่มีข้อมูลหลังบ้าน", async () => {
    expect((await pending.call("GET", "/api/roster")).statusCode).toBe(403);
    await owner.call("PATCH", `/api/members/${member.id}/rank`, { rankId: 16 });
    const res = await member.call("GET", "/api/roster");
    expect(res.statusCode).toBe(200);
    const roster = res.json().roster;
    expect(roster.map((p: any) => [p.id, p.rank])).toEqual([[member.id, "พลเอก"], [owner.id, "พลทหาร"]]);
    expect(Object.keys(roster[0]).sort()).toEqual(
      ["avatarUrl", "effect", "frame", "id", "images", "layout", "name", "primaryTeam", "rank", "rankOrder", "rankTier", "robloxId", "robloxName", "roles", "student", "trainingDone", "unlockedTeams"],
    );
    expect(roster[1].avatarUrl).toContain("/100000000000000001/abc.png");
  });

  it("ฐานข้อมูลเดิมได้สิทธิ์ใหม่จาก migration", async () => {
    const old = await openDb("");
    await migrate(old);
    // จำลองบทบาทที่มีอยู่ก่อน แล้วรันส่วนเพิ่มสิทธิ์ของ 005 ซ้ำ
    await old.query("INSERT INTO roles (key,name,level,is_system) VALUES ('board','b',900,true), ('member','m',0,true)");
    const { readFile } = await import("node:fs/promises");
    const sql = await readFile(new URL("../migrations/005_community.sql", import.meta.url), "utf8");
    await old.exec(sql.slice(sql.indexOf("INSERT INTO permissions")));
    const rows = await old.query<{ key: string; permission_key: string }>(
      "SELECT r.key, rp.permission_key FROM role_permissions rp JOIN roles r ON r.id=rp.role_id ORDER BY 1,2",
    );
    expect(rows.map((r) => `${r.key}:${r.permission_key}`)).toEqual(["board:announcement.manage", "board:page.roster", "member:page.roster"]);
    await old.close();
  });
});
