/** แจกยศพลทหาร (OR-1) ให้สมาชิกกลุ่มที่ยังไม่มียศทหาร: ฝั่งเกมและปุ่มแอดมิน */
import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import { needsRank1 } from "../src/server/services/group.js";
import type { GroupApi, GroupRole, Membership } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";

const OWNER = "100000000000000001";
const SECRET = "s".repeat(40);
const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "x",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER,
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

const roles: GroupRole[] = [
  { id: "10", name: "สมาชิกเริ่มต้น", rank: 1 },
  { id: "11", name: "[OR-1] Private | พลทหาร", rank: 1 },
  { id: "12", name: "[OR-3] Lance Corporal | สิบตรี", rank: 3 },
  { id: "13", name: "หัวหน้าชมรม", rank: 40 },
  { id: "255", name: "Owner", rank: 255 },
];

function setup(members: Membership[]) {
  const calls: { assign: string[][]; unassign: string[][] } = { assign: [], unassign: [] };
  const api: GroupApi = {
    listRoles: async () => roles,
    getMembership: async (userId) => members.find((m) => m.userId === userId) ?? null,
    listMemberships: async () => members,
    assignRole: async (m, r) => void calls.assign.push([m, r]),
    unassignRole: async (m, r) => void calls.unassign.push([m, r]),
  };
  return { api, calls };
}

async function boot(members: Membership[]) {
  const { api, calls } = setup(members);
  const db = await openDb("");
  await migrate(db);
  await seed(db);
  const userId = await upsertMember(db, { id: OWNER, name: "o", avatar: null }, OWNER);
  const sid = await createSession(db, userId);
  const app = await buildApp({
    db,
    config,
    roblox: robloxApi("", "1"),
    groupApi: api,
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const ensure = (body: unknown, auth = `Bearer ${SECRET}`) =>
    app.inject({ method: "POST", url: "/api/roblox/ensure-rank1", headers: { authorization: auth }, payload: body as object });
  return { app, db, calls, sid, ensure, close: async () => { await app.close(); await db.close(); } };
}

const m = (id: string, userId: string, roleIds: string[]): Membership => ({ id, userId, roleIds });

describe("needsRank1", () => {
  it("เฉพาะคนที่ถือบทบาท rank 0-1 ที่ไม่ใช่ยศทหาร", () => {
    expect(needsRank1(m("a", "1", []), roles)).toBe(true);
    expect(needsRank1(m("a", "1", ["10"]), roles)).toBe(true);
    expect(needsRank1(m("a", "1", ["11"]), roles)).toBe(false);
    expect(needsRank1(m("a", "1", ["10", "12"]), roles)).toBe(false);
    expect(needsRank1(m("a", "1", ["13"]), roles)).toBe(false);
    expect(needsRank1(m("a", "1", ["255"]), roles)).toBe(false);
    expect(needsRank1(m("a", "1", ["999"]), roles)).toBe(false); // บทบาทที่ไม่รู้จัก ไม่แตะ
  });
});

describe("POST /api/roblox/ensure-rank1", () => {
  it("ปฏิเสธเมื่อกุญแจผิด", async () => {
    const t = await boot([]);
    expect((await t.ensure({ userId: 5 }, "Bearer wrong")).statusCode).toBe(401);
    expect((await t.ensure({ userId: 5 }, "")).statusCode).toBe(401);
    await t.close();
  });

  it("ให้พลทหารคนที่มีแต่สมาชิกเริ่มต้น และเพิ่มอย่างเดียวไม่ถอดอะไร", async () => {
    const t = await boot([m("m1", "101", ["10"])]);
    const res = await t.ensure({ userId: 101 });
    expect(res.json()).toEqual({ status: "granted" });
    expect(t.calls.assign).toEqual([["m1", "11"]]);
    expect(t.calls.unassign).toEqual([]);
    await t.close();
  });

  it("ไม่แตะคนที่มียศอื่นอยู่แล้ว และรายงานคนนอกกลุ่ม", async () => {
    const t = await boot([m("m1", "101", ["12"]), m("m2", "102", ["13"]), m("m3", "103", ["11"])]);
    for (const id of [101, 102, 103]) expect((await t.ensure({ userId: String(id) })).json()).toEqual({ status: "has_rank" });
    expect((await t.ensure({ userId: 999 })).json()).toEqual({ status: "not_in_group" });
    expect(t.calls.assign).toEqual([]);
    expect(t.calls.unassign).toEqual([]);
    await t.close();
  });

  it("ถามซ้ำคนเดิมถี่ ๆ ไม่ยิง Roblox ซ้ำ", async () => {
    const t = await boot([m("m1", "101", ["10"])]);
    await t.ensure({ userId: 101 });
    expect((await t.ensure({ userId: 101 })).json()).toEqual({ status: "cooldown" });
    expect(t.calls.assign).toHaveLength(1);
    await t.close();
  });

  it("userId ที่ไม่ถูกต้องถูกปฏิเสธ", async () => {
    const t = await boot([]);
    expect((await t.ensure({ userId: "abc" })).statusCode).toBe(400);
    expect((await t.ensure({})).statusCode).toBe(400);
    await t.close();
  });
});

describe("POST /api/admin/sync-rank1", () => {
  it("ให้เฉพาะคนที่ยังไม่มียศทหาร", async () => {
    const t = await boot([m("m1", "101", ["10"]), m("m2", "102", []), m("m3", "103", ["12"]), m("m4", "104", ["13"])]);
    const res = await t.app.inject({ method: "POST", url: "/api/admin/sync-rank1", headers: { origin: config.BASE_URL }, cookies: { sid: t.sid } });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ scanned: 4, needed: 2, granted: 2, failed: 0, remaining: 0 });
    expect(t.calls.assign).toEqual([["m1", "11"], ["m2", "11"]]);
    expect(t.calls.unassign).toEqual([]);
    await t.close();
  });

  it("ต้องล็อกอินและมีสิทธิ์", async () => {
    const t = await boot([m("m1", "101", ["10"])]);
    const res = await t.app.inject({ method: "POST", url: "/api/admin/sync-rank1", headers: { origin: config.BASE_URL } });
    expect(res.statusCode).toBe(401);
    expect(t.calls.assign).toEqual([]);
    await t.close();
  });
});
