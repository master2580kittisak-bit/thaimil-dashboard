import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { discordOAuth } from "../src/server/services/auth.js";
import { seed } from "../src/server/services/permissions.js";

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
  DISCORD_GUILD_ID: "900000000000000009",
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

const inGuild = new Set<string>([config.OWNER_DISCORD_ID]);
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, cookies: { sid }, headers: { origin: config.BASE_URL } });
  const me = async () => (await call("GET", "/api/me")).json();
  return { call, me, id: (await me()).user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

const link = (userId: number, robloxId: string, trained = false) =>
  db.query(
    "INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name,training_done) VALUES ($1,$2,$2,$2,$3)",
    [userId, robloxId, trained],
  );
const roleId = async (key: string) => (await db.query<{ id: number }>("SELECT id FROM roles WHERE key=$1", [key]))[0]!.id;

describe("Phase 4", () => {
  let owner: User, board: User, commander: User, recruit: User;
  let commanderRole: number;
  const role = (name: string, level: number, permissions: string[]) => ({ name, level, color: "#112233", permissions });
  const unlock = (who: User, target: number, team: string) =>
    who.call("POST", `/api/members/${target}/teams`, { team, unlocked: true });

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
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null, inGuild: inGuild.has(code) }),
      },
    });
    owner = await login(config.OWNER_DISCORD_ID);
    board = await login("100000000000000002");
    commander = await login("100000000000000003");
    recruit = await login("100000000000000004");
    for (const u of [board, commander]) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
    await owner.call("POST", `/api/members/${board.id}/roles`, { roleId: await roleId("board") });
    await link(recruit.id, "44");
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("สร้างบทบาท: ต้องต่ำกว่าตัวเอง และใส่สิทธิ์ที่ตัวเองไม่มีไม่ได้", async () => {
    expect((await board.call("POST", "/api/roles", role("สูงเกิน", 900, []))).statusCode).toBe(403);
    // บอร์ดบริหารมีสิทธิ์เท่าเจ้าของแล้ว (คำสั่งเจ้าของ) จึงใส่สิทธิ์ตั้งค่าระบบได้
    expect((await board.call("POST", "/api/roles", role("ผู้ดูแลระบบ", 10, ["system.settings"]))).statusCode).toBe(200);
    expect((await recruit.call("POST", "/api/roles", role("x", 1, []))).statusCode).toBe(403);
    const res = await board.call("POST", "/api/roles", role("ผู้บังคับกรม", 100, ["page.members", "member.view", "team.unlock", "team.lock", "rank.change", "role.assign"]));
    expect(res.statusCode).toBe(200);
    commanderRole = res.json().id;
    expect((await board.call("POST", "/api/roles", role("ผู้บังคับกรม", 5, []))).statusCode).toBe(409);
  });

  it("บทบาทระบบ: บอร์ดแก้บอร์ด/เจ้าของ/สมาชิกไม่ได้ เจ้าของแก้สิทธิ์บอร์ดได้แต่เปลี่ยนลำดับไม่ได้", async () => {
    for (const key of ["owner", "board", "member"])
      expect((await board.call("PUT", `/api/roles/${await roleId(key)}`, role("x", 1, []))).statusCode).toBe(403);
    expect((await owner.call("PUT", `/api/roles/${await roleId("member")}`, role("x", 1, []))).statusCode).toBe(403);
    const boardId = await roleId("board");
    const perms = (await owner.call("GET", "/api/roles")).json().roles.find((r: any) => r.id === boardId).permissions;
    expect((await owner.call("PUT", `/api/roles/${boardId}`, role("เปลี่ยนชื่อ", 1, perms))).statusCode).toBe(200);
    expect((await db.query("SELECT name,level FROM roles WHERE id=$1", [boardId]))[0]).toEqual({ name: "บอร์ดบริหารเว็บ", level: 900 });
    expect((await owner.call("DELETE", `/api/roles/${boardId}`)).statusCode).toBe(403);
  });

  it("ผู้บังคับกรม: คุมได้เฉพาะกรมตัวเอง สิทธิ์อื่นในบทบาทไม่มีผล", async () => {
    expect((await board.call("POST", `/api/members/${commander.id}/roles`, { roleId: commanderRole, team: "กรมทหารพราน" })).statusCode).toBe(200);
    const me = await commander.me();
    expect(me.permissions.sort()).toEqual(["member.view", "page.members", "page.profile", "page.roster"]);
    expect(me.scoped["กรมทหารพราน"].sort()).toEqual(["rank.change", "team.lock", "team.unlock"]);

    expect((await commander.call("GET", "/api/members")).statusCode).toBe(200);
    expect((await unlock(commander, recruit.id, "กรมทหารพราน")).statusCode).toBe(200);
    expect((await unlock(commander, recruit.id, "สำนักพระราชวัง")).statusCode).toBe(403);
    expect((await unlock(commander, board.id, "กรมทหารพราน")).statusCode).toBe(403);
    expect((await commander.call("PATCH", `/api/members/${recruit.id}/rank`, { rankId: 2 })).statusCode).toBe(403);
    expect((await commander.call("POST", `/api/members/${recruit.id}/roles`, { roleId: commanderRole })).statusCode).toBe(403);
    expect((await commander.call("GET", "/api/overview")).statusCode).toBe(403);
    expect((await commander.call("GET", "/api/logs")).statusCode).toBe(403);
  });

  it("บทบาทระบบจำกัดสังกัดไม่ได้ และถอดบทบาทจำกัดสังกัดได้", async () => {
    const res = await owner.call("POST", `/api/members/${recruit.id}/roles`, { roleId: await roleId("board"), team: "กองทัพบก" });
    expect(res.statusCode).toBe(409);
    const team = encodeURIComponent("กรมทหารพราน");
    expect((await board.call("DELETE", `/api/members/${commander.id}/roles/${commanderRole}?team=${team}`)).statusCode).toBe(200);
    expect((await unlock(commander, recruit.id, "กรมทหารพราน")).statusCode).toBe(403);
  });

  it("เลื่อนยศ: บันทึกเหตุผล และเลื่อนตัวเองหรือคนระดับเดียวกันไม่ได้", async () => {
    expect((await board.call("PATCH", `/api/members/${recruit.id}/rank`, { rankId: 2, reason: "ผ่านภารกิจ" })).statusCode).toBe(200);
    expect((await board.call("PATCH", `/api/members/${board.id}/rank`, { rankId: 16 })).statusCode).toBe(403);
    expect((await board.call("PATCH", `/api/members/${owner.id}/rank`, { rankId: 1 })).statusCode).toBe(403);
    expect((await board.call("PATCH", `/api/members/${recruit.id}/rank`, { rankId: 999 })).statusCode).toBe(404);
    expect((await recruit.me()).history[0]).toMatchObject({ action: "rank.change", detail: { from: "พลทหาร", to: "สิบตรี", reason: "ผ่านภารกิจ" } });
  });

  it("ลบบทบาท และภาพรวม", async () => {
    expect((await board.call("DELETE", `/api/roles/${commanderRole}`)).statusCode).toBe(200);
    const data = (await board.call("GET", "/api/overview")).json();
    expect(data.counts).toMatchObject({ total: 4, linked: 1 });
  });

  it("ฝึกจบแต่ไม่อยู่ในเซิร์ฟเวอร์ Discord ยังไม่เปิดใช้งาน เข้าแล้วล็อกอินใหม่จึงเปิด", async () => {
    await recruit.call("POST", "/api/me/roblox/sync");
    expect((await recruit.me()).user.status).toBe("pending");
    inGuild.add("100000000000000004");
    const again = await login("100000000000000004");
    expect((await again.me()).user).toMatchObject({ status: "active", inGuild: true });
  });
});

describe("ตรวจเซิร์ฟเวอร์กับ Discord", () => {
  it("200 = อยู่, 404 = ไม่อยู่, ผิดพลาด = ไม่ทราบ และขอ scope เพิ่มเฉพาะเมื่อตั้ง Server ID", async () => {
    expect(discordOAuth("a", "b", "c").authorizeUrl("s")).not.toContain("guilds");
    const oauth = discordOAuth("a", "b", "c", "123");
    expect(oauth.authorizeUrl("s")).toContain("guilds.members.read");
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.spyOn(globalThis, "fetch");
    for (const [status, expected] of [[200, true], [404, false], [500, null]] as const) {
      fetchMock
        .mockResolvedValueOnce(Response.json({ access_token: "t" }))
        .mockResolvedValueOnce(Response.json({ id: "1", username: "u", global_name: null, avatar: null }))
        .mockResolvedValueOnce(new Response("{}", { status }));
      expect((await oauth.exchange("code")).inGuild).toBe(expected);
    }
    vi.restoreAllMocks();
  });
});
