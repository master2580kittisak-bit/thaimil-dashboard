import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { can, loadAccess } from "../src/server/services/access.js";
import { robloxApi } from "../src/server/services/roblox.js";
import { seed } from "../src/server/services/permissions.js";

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

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, cookies: { sid }, headers: { origin: config.BASE_URL } });
  const me = (await call("GET", "/api/me")).json();
  return { call, id: me.user.id as number, me };
}

const roleId = async (key: string) => (await db.query<{ id: number }>("SELECT id FROM roles WHERE key=$1", [key]))[0]!.id;

describe("ล็อกอินและสิทธิ์", () => {
  let owner: Awaited<ReturnType<typeof login>>;
  let board: Awaited<ReturnType<typeof login>>;
  let board2: Awaited<ReturnType<typeof login>>;
  let member: Awaited<ReturnType<typeof login>>;

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    await migrate(db); // รันซ้ำต้องไม่พัง
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: robloxApi("", "1"),
      // Discord ปลอม: code = Discord ID ของคนที่ล็อกอิน
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    owner = await login(config.OWNER_DISCORD_ID);
    board = await login("100000000000000002");
    board2 = await login("100000000000000003");
    member = await login("100000000000000004");
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("คนตาม OWNER_DISCORD_ID เป็นเจ้าของ คนอื่นรอเปิดใช้งาน", () => {
    expect(owner.me.isOwner).toBe(true);
    expect(owner.me.user.status).toBe("active");
    expect(member.me.user.status).toBe("pending");
    expect(member.me.permissions).toEqual(["page.profile"]);
  });

  it("state ไม่ตรงล็อกอินไม่ได้", async () => {
    const res = await app.inject({ url: "/auth/discord/callback?code=1&state=a", cookies: { oauth_state: "b" } });
    expect(res.headers.location).toBe("/?error=login");
    expect(res.cookies.find((c) => c.name === "sid")).toBeUndefined();
  });

  it("ไม่ล็อกอิน / สมาชิกธรรมดา เข้าหลังบ้านไม่ได้", async () => {
    expect((await app.inject("/api/me")).statusCode).toBe(401);
    expect((await member.call("GET", "/api/members")).statusCode).toBe(403);
    expect((await member.call("GET", "/api/logs")).statusCode).toBe(403);
    const self = await member.call("POST", `/api/members/${member.id}/roles`, { roleId: await roleId("owner") });
    expect(self.statusCode).toBe(403);
  });

  it("ต้นทางอื่นยิงคำสั่งแก้ข้อมูลไม่ได้", async () => {
    const res = await app.inject({ method: "POST", url: "/auth/logout", headers: { origin: "https://evil.test" } });
    expect(res.statusCode).toBe(403);
  });

  it("เจ้าของตั้งบอร์ดได้ บอร์ดแตะเจ้าของ/บอร์ดด้วยกันไม่ได้", async () => {
    const boardRole = await roleId("board");
    for (const u of [board, board2]) {
      expect((await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" })).statusCode).toBe(200);
      expect((await owner.call("POST", `/api/members/${u.id}/roles`, { roleId: boardRole })).statusCode).toBe(200);
    }
    expect((await board.call("PATCH", `/api/members/${owner.id}/status`, { status: "suspended" })).statusCode).toBe(403);
    expect((await board.call("DELETE", `/api/members/${board2.id}/roles/${boardRole}`)).statusCode).toBe(403);
    expect((await board.call("POST", `/api/members/${member.id}/roles`, { roleId: boardRole })).statusCode).toBe(403);
    expect((await board.call("PATCH", `/api/members/${member.id}/status`, { status: "active" })).statusCode).toBe(200);
  });

  it("ถอดเจ้าของคนสุดท้ายไม่ได้", async () => {
    const res = await owner.call("DELETE", `/api/members/${owner.id}/roles/${await roleId("owner")}`);
    expect(res.statusCode).toBe(409);
  });

  it("บทบาทจำกัดสังกัดไม่ให้สิทธิ์ทั่วระบบ", async () => {
    await db.query("INSERT INTO user_roles (user_id,role_id,team_scope) VALUES ($1,$2,'กองทัพบก')", [member.id, await roleId("board")]);
    const access = (await loadAccess(db, member.id))!;
    expect(can(access, "team.unlock", "กองทัพบก")).toBe(true);
    expect(can(access, "team.unlock", "ทหารราบ")).toBe(false);
    expect(can(access, "team.unlock")).toBe(false);
    expect(access.level).toBe(0);
  });

  it("ระงับแล้วหมดสิทธิ์ทันที และมี Log", async () => {
    expect((await owner.call("PATCH", `/api/members/${board2.id}/status`, { status: "suspended" })).statusCode).toBe(200);
    expect((await board2.call("GET", "/api/members")).statusCode).toBe(403);
    const logs = (await owner.call("GET", "/api/logs")).json().logs;
    expect(logs[0]).toMatchObject({ action: "member.status", detail: { from: "active", to: "suspended" } });
  });

  it("ค้นหาสมาชิกได้ และตัวอักษรพิเศษไม่กลายเป็น wildcard", async () => {
    expect((await owner.call("GET", "/api/members?q=user2")).json().members).toHaveLength(1);
    expect((await owner.call("GET", "/api/members?q=%25")).json().members).toHaveLength(0);
    expect((await owner.call("GET", "/api/roles")).json().roles).toHaveLength(13);
  });

  it("ออกจากระบบแล้ว session ใช้ไม่ได้", async () => {
    expect((await member.call("POST", "/auth/logout")).statusCode).toBe(200);
    expect((await member.call("GET", "/api/me")).statusCode).toBe(401);
  });
});
