import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { MAP_OWNER_ROBLOX_ID } from "../src/server/services/access.js";
import type { GameControl } from "../src/server/services/gameControl.js";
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
let gameOk = true;
const ran: unknown[] = [];
const game = {
  run: async (_actor: number, command: unknown) => {
    ran.push(command);
    return { ok: gameOk, msg: gameOk ? "สำเร็จ" : "ไม่มีเซิร์ฟเวอร์เกมตอบรับ" };
  },
} as unknown as GameControl;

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
const title = { text: "ลูกเสือดีเด่น", bg: "#445522", fg: "#ffffff", reason: "มอบให้ผู้ผ่านค่ายดีเด่น" };

describe("บอร์ดบริหาร เจ้าของแมพ และคำขอของผู้บัญชาการลูกเสือ", () => {
  let owner: User, board: User, chief: User, plain: User, mapOwner: User;

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      game,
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
    [owner, board, chief, plain, mapOwner] = users as [User, User, User, User, User];
    for (const u of [board, chief, plain]) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
    await owner.call("POST", `/api/members/${board.id}/roles`, { roleId: await roleId("board") });
    await owner.call("POST", `/api/members/${chief.id}/roles`, { roleId: await roleId("scoutchief") });
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("เจ้าของแมพได้สิทธิ์เท่าเจ้าของเมื่อเชื่อมบัญชีแล้ว และคนอื่นจัดการเจ้าของแมพไม่ได้", async () => {
    expect((await mapOwner.call("GET", "/api/me")).json().isOwner).toBe(false);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,'m','m')", [mapOwner.id, MAP_OWNER_ROBLOX_ID]);
    const me = (await mapOwner.call("GET", "/api/me")).json();
    expect(me).toMatchObject({ isOwner: true, level: 1000 });
    expect(me.permissions).toContain("system.settings");
    expect((await board.call("PATCH", `/api/members/${mapOwner.id}/status`, { status: "suspended" })).statusCode).toBe(403);
  });

  it("บอร์ดบริหารมีสิทธิ์ครบ แต่มอบตำแหน่งเจ้าของไม่ได้", async () => {
    const me = (await board.call("GET", "/api/me")).json();
    expect(me.permissions).toEqual(expect.arrayContaining(["system.settings", "scout.review", "unit.approve", "title.request"]));
    expect(me.isOwner).toBe(false);
    expect((await board.call("POST", `/api/members/${plain.id}/roles`, { roleId: await roleId("owner") })).statusCode).toBe(403);
    expect((await board.call("PUT", "/api/scout-training/rule", { enforced: false })).statusCode).toBe(200);
  });

  it("ผู้บัญชาการลูกเสือขอตั้งหน่วยได้ และบอร์ดอนุมัติ", async () => {
    expect((await chief.call("GET", "/api/units")).json()).toMatchObject({ canCreate: true, canApprove: false });
    expect((await plain.call("GET", "/api/units")).json().canCreate).toBe(false);
    const body = { name: "กองลูกเสือจู่โจม", en: "SCOUT UNIT", description: "หน่วยย่อยของค่ายลูกเสือ", color: "#556b2f" };
    expect((await plain.call("POST", "/api/units", body)).statusCode).toBe(403);
    const made = await chief.call("POST", "/api/units", body);
    expect(made.statusCode).toBe(200);
    expect((await chief.call("POST", `/api/units/${made.json().id}/decision`, { approve: false })).statusCode).toBe(403);
    expect((await board.call("POST", `/api/units/${made.json().id}/decision`, { approve: false, reason: "ทดสอบ" })).statusCode).toBe(200);
  });

  it("คำขอ Title เข้าคิว บอร์ดหรือเจ้าของแมพอนุมัติ แล้วจึงบันทึกเข้าเกม", async () => {
    expect((await plain.call("GET", "/api/title-requests")).statusCode).toBe(403);
    expect((await plain.call("POST", "/api/title-requests", title)).statusCode).toBe(403);
    const first = (await chief.call("POST", "/api/title-requests", title)).json().id as number;
    expect((await chief.call("POST", `/api/title-requests/${first}/decision`, { approve: true })).statusCode).toBe(403);
    expect(ran).toEqual([]);
    expect((await board.call("GET", "/api/title-requests")).json()).toMatchObject({ canDecide: true, items: [{ status: "pending", text: title.text }] });

    gameOk = false;
    expect((await board.call("POST", `/api/title-requests/${first}/decision`, { approve: true })).statusCode).toBe(502);
    expect((await chief.call("GET", "/api/title-requests")).json().items[0].status).toBe("pending");

    gameOk = true;
    expect((await mapOwner.call("POST", `/api/title-requests/${first}/decision`, { approve: true })).statusCode).toBe(200);
    expect(ran.at(-1)).toMatchObject({ cmd: "def.save", kind: "title", id: null, text: title.text });
    expect((await chief.call("GET", "/api/title-requests")).json().items[0].status).toBe("approved");
    expect((await board.call("POST", `/api/title-requests/${first}/decision`, { approve: true })).statusCode).toBe(404);

    const second = (await chief.call("POST", "/api/title-requests", title)).json().id as number;
    expect((await board.call("POST", `/api/title-requests/${second}/decision`, { approve: false })).statusCode).toBe(400);
    expect((await board.call("POST", `/api/title-requests/${second}/decision`, { approve: false, note: "ซ้ำ" })).statusCode).toBe(200);
    expect(ran).toHaveLength(2);
  });
});
