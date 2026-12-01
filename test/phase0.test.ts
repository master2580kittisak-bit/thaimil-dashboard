/** เฟส 0: ช่องทางเกม <-> เว็บ และหน้าตรวจระบบ */
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import { pingGame, pruneGameEvents } from "../src/server/services/gameLink.js";
import { sameRankKey } from "../src/server/services/group.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";
import { BOT_PERMISSIONS, botInviteUrl, createSystemCheck, discordRankKey, type Check } from "../src/server/services/systemCheck.js";

const OWNER = "100000000000000001";
const GUILD = "900000000000000009";
const SECRET = "game-link-secret-for-tests-0123456789";
const PATH = "/api/game-link/events";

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
  ROBLOX_API_KEY: "MAP-KEY",
  ROBLOX_UNIVERSE_ID: "555",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "GROUP-KEY",
};

const group: GroupApi = {
  listRoles: async () => [{ id: "10", name: "[OR-1] Private | พลทหาร", rank: 1 }],
  getMembership: async () => null,
  listMemberships: async () => [],
  assignRole: vi.fn(async () => {}),
  unassignRole: vi.fn(async () => {}),
};

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let owner: number;
let soldier: number;
let sid: { owner: string; soldier: string };

const build = (over: Partial<Config> = {}) =>
  buildApp({
    db,
    config: { ...config, ...over },
    roblox: robloxApi("", "555"),
    groupApi: group,
    systemCheck: createSystemCheck(db, { ...config, ...over }, group, { publish: async () => {} } as never, { pollMs: 1, polls: 1 }),
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });

const event = (over: object = {}) => ({
  id: randomUUID(),
  sentAt: Math.floor(Date.now() / 1000),
  universeId: "555",
  placeId: "1",
  jobId: "job",
  type: "hello",
  data: [],
  ...over,
});
const send = (payload: object, authorization = `Bearer ${SECRET}`, target = app) =>
  target.inject({ method: "POST", url: PATH, payload, headers: { authorization } });

beforeAll(async () => {
  db = await openDb("");
  await migrate(db);
  await seed(db);
  app = await build();
  owner = await upsertMember(db, { id: OWNER, name: "owner", avatar: null }, OWNER);
  soldier = await upsertMember(db, { id: "100000000000000002", name: "soldier", avatar: null }, OWNER);
  sid = { owner: await createSession(db, owner), soldier: await createSession(db, soldier) };
  await db.query("INSERT INTO group_roles (id,name,rank,ladder) VALUES ('10','[OR-1] Private | พลทหาร',1,true)");
});
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await app.close();
  await db.close();
});

describe("เกม -> เว็บ", () => {
  it("รับข้อมูลที่กุญแจถูกต้อง และส่งซ้ำด้วย id เดิมนับครั้งเดียว", async () => {
    const e = event();
    expect((await send(e)).json()).toEqual({ ok: true, duplicate: false });
    expect((await send(e)).json()).toEqual({ ok: true, duplicate: true });
    const [row] = await db.query("SELECT count(*)::int AS n FROM game_events WHERE id=$1", [e.id]);
    expect(row!.n).toBe(1);
  });

  it("กุญแจผิดหรือไม่มีถูกปฏิเสธก่อนอ่านเนื้อหา", async () => {
    expect((await send(event(), "Bearer wrong")).statusCode).toBe(401);
    expect((await send(event(), "")).statusCode).toBe(401);
    // เนื้อหาใหญ่เกินกำหนดและกุญแจผิด ต้องได้ 401 ไม่ใช่ 413
    expect((await send({ big: "x".repeat(40_000) }, "Bearer wrong")).statusCode).toBe(401);
    expect((await send({ big: "x".repeat(40_000) })).statusCode).toBe(413);
  });

  it("ปฏิเสธข้อมูลเก่า เกมอื่น และชนิดที่ไม่รู้จัก", async () => {
    const now = Math.floor(Date.now() / 1000);
    expect((await send(event({ sentAt: now - 301 }))).statusCode).toBe(409);
    expect((await send(event({ sentAt: now + 310 }))).statusCode).toBe(409);
    expect((await send(event({ universeId: "999" }))).statusCode).toBe(403);
    expect((await send(event({ type: "points.add" }))).statusCode).toBe(400);
    expect((await send(event({ type: "pong", data: { nonce: "x" } }))).statusCode).toBe(400);
  });

  it("ไม่ตั้งกุญแจ = ปิดช่องทาง และเส้นทางอื่นยังกัน CSRF อยู่", async () => {
    const closed = await build({ GAME_LINK_SECRET: "" });
    expect((await send(event(), "Bearer ", closed)).statusCode).toBe(503);
    await closed.close();
    const res = await app.inject({ method: "POST", url: "/api/system-check", cookies: { sid: sid.owner }, headers: { authorization: `Bearer ${SECRET}` } });
    expect(res.statusCode).toBe(403);
  });

  it("ลบข้อมูลเก่าเกิน 2 วัน", async () => {
    const e = event();
    await send(e);
    await db.query("UPDATE game_events SET received_at=now() - interval '3 days' WHERE id=$1", [e.id]);
    await pruneGameEvents(db);
    expect(await db.query("SELECT 1 FROM game_events WHERE id=$1", [e.id])).toHaveLength(0);
  });
});

describe("เว็บ -> เกม -> เว็บ", () => {
  it("ผ่านเฉพาะเมื่อเกมตอบ nonce เดียวกันกลับมา", async () => {
    const reply = async (topic: string, message: object) => {
      expect(topic).toBe("WebLink");
      const { nonce } = message as { nonce: string };
      expect((await send(event({ type: "pong", data: { nonce } }))).statusCode).toBe(200);
    };
    expect(await pingGame(db, { publish: reply }, { pollMs: 1, polls: 2 })).toBe(true);
    expect(await pingGame(db, { publish: async () => {} }, { pollMs: 1, polls: 2 })).toBe(false);
  });
});

describe("ตรวจระบบ", () => {
  const ALL = BOT_PERMISSIONS.reduce((n, [bit]) => n | bit, 0n);
  function external({ bot = ALL, botPosition = 5, scopes = [{ name: "group", operations: ["read", "write"] }] as object[] } = {}) {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith("/introspect")) return Response.json({ enabled: true, expired: false, scopes });
      if (url.endsWith("/users/@me")) return Response.json({ id: "42" });
      if (url.endsWith("/members/42")) return Response.json({ roles: ["r-bot"] });
      if (url.endsWith("/roles"))
        return Response.json([
          { id: GUILD, name: "@everyone", position: 0, permissions: "0", managed: false },
          { id: "r-bot", name: "bot", position: botPosition, permissions: String(bot), managed: true },
          { id: "r-1", name: "· พลทหาร · OR-1", position: 3, permissions: "0", managed: false },
        ]);
      throw new Error(`unexpected ${url}`);
    });
  }
  async function run() {
    const res = await app.inject({
      method: "POST",
      url: "/api/system-check",
      cookies: { sid: sid.owner },
      headers: { origin: config.BASE_URL },
    });
    expect(res.statusCode).toBe(200);
    for (const secret of [SECRET, "BOT-TOKEN", "MAP-KEY", "GROUP-KEY"]) expect(res.body).not.toContain(secret);
    const checks = res.json().checks as Check[];
    return (id: string) => checks.find((c) => c.id === id)!;
  }

  it("เฉพาะเจ้าของเว็บ", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/system-check",
      cookies: { sid: sid.soldier },
      headers: { origin: config.BASE_URL },
    });
    expect(res.statusCode).toBe(403);
  });

  it("บอทสิทธิ์ครบและอยู่เหนือ role ยศ; ปรับยศจริงยังไม่ยืนยันจนกว่าจะมีบันทึก และไม่แตะยศใคร", async () => {
    external();
    const first = await run();
    expect(first("discord.permissions").status).toBe("ok");
    expect(first("discord.hierarchy").status).toBe("ok");
    expect(first("group.write").status).toBe("warn");
    await db.query("INSERT INTO audit_logs (actor_id,source,action,detail) VALUES ($1,'web','group.rank','{}')", [owner]);
    expect((await run())("group.write").status).toBe("ok");
    expect(group.assignRole).not.toHaveBeenCalled();
    expect(group.unassignRole).not.toHaveBeenCalled();
  });

  it("บอกสิทธิ์ที่ขาด, role บอทต่ำไป และคีย์ที่ไม่มี group:write", async () => {
    external({ bot: ALL & ~(1n << 28n), botPosition: 3, scopes: [{ name: "group", operations: ["read"] }] });
    const get = await run();
    expect(get("discord.permissions")).toMatchObject({ status: "fail", detail: "ขาดสิทธิ์: Manage Roles" });
    expect(get("discord.hierarchy")).toMatchObject({ status: "fail" });
    expect(get("discord.hierarchy").detail).toContain("พลทหาร");
    expect(get("group.write").status).toBe("fail");
  });

  it("จับคู่ role Discord ด้วยชื่อไทย ไม่ใช้รหัส และไม่จับ role หน่วย", () => {
    expect(discordRankKey("❖ จอมพล · OF-10")).toBe(sameRankKey("[OF-10] Field Marshal | จอมพล"));
    expect(discordRankKey("─ ร้อยเอก · OF-3")).toBe(sameRankKey("[OF-3] Colonel | ร้อeเอก"));
    // รหัสเดียวกัน (OR-9) แต่คนละยศ
    expect(discordRankKey("· จ่าสิบเอก · OR-9")).toBe(sameRankKey("[OR-8] Master Sergeant | จ่าสิบเอก"));
    expect(discordRankKey("· จ่าสิบเอก · OR-9")).not.toBe(sameRankKey("[OR-9] First Sergeant | จ่าสิบเอกพิเศษ"));
    expect(discordRankKey("· สิบตรีกองประจำการ · OR-2")).not.toBe(sameRankKey("สิบตรี"));
    expect(discordRankKey("〖 ทหารราบ · Inf Bn 〗")).not.toBe(sameRankKey("พลทหาร"));
  });

  it("ลิงก์เชิญขอเฉพาะสิทธิ์ที่ต้องใช้ ไม่ขอ Administrator", () => {
    const url = new URL(botInviteUrl("777", GUILD));
    const bits = BigInt(url.searchParams.get("permissions")!);
    expect(bits).toBe(ALL);
    expect(bits & 8n).toBe(0n);
    expect(url.searchParams.get("guild_id")).toBe(GUILD);
  });
});
