import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { ActionError } from "../src/server/services/errors.js";
import { isLadder, sameRankKey, tierOf } from "../src/server/services/group.js";
import { groupApi, type GroupApi, type Membership } from "../src/server/services/groupApi.js";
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

// กลุ่มปลอมที่มีรูปแบบชื่อเหมือนของจริง
const ROLES = [
  { id: "1", name: "สมาชิก", rank: 1 },
  { id: "2", name: "หมูเด้ง", rank: 1 },
  { id: "10", name: "[OR-1] Private | พลทหาร", rank: 1 },
  { id: "11", name: "[OF-10]  จอมพล รองผ.บกรมเเพทย์", rank: 1 },
  { id: "20", name: "[OR-3] Lance Corporal | สิบตรี", rank: 3 },
  { id: "30", name: "[OF-4] Major | พันตรี", rank: 14 },
  { id: "40", name: "[OF-7] Brigadier General | พลตรี", rank: 17 },
  { id: "50", name: "His Royal Highness | พระโอรส", rank: 55 },
  { id: "99", name: "[FOUNDER] Founder | ผู้ก่อตั้ง", rank: 255 },
  { id: "98", name: "[OF-11] Supreme | สูงสุด", rank: 255 },
];
const memberships = new Map<string, Membership>();
const calls: string[] = [];
let failUnassign = false;
const join = (userId: string, ...roleIds: string[]) => memberships.set(userId, { id: `m${userId}`, userId, roleIds: ["1", ...roleIds] });
const byId = (id: string) => [...memberships.values()].find((m) => m.id === id)!;
const group: GroupApi = {
  listRoles: async () => ROLES,
  getMembership: async (userId) => structuredClone(memberships.get(userId) ?? null),
  listMemberships: async () => structuredClone([...memberships.values()]),
  assignRole: async (m, r) => {
    calls.push(`+${r}`);
    byId(m).roleIds.push(r);
  },
  unassignRole: async (m, r) => {
    if (failUnassign) throw new Error("x");
    calls.push(`-${r}`);
    byId(m).roleIds = byId(m).roleIds.filter((x) => x !== r);
  },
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

const link = (u: User, robloxId: string) =>
  db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,$3)", [u.id, robloxId, `rb${robloxId}`]);
const set = (who: User, target: User, roleId: string) => who.call("PUT", `/api/members/${target.id}/group-rank`, { roleId });
const rankOf = async (u: User) =>
  (await db.query("SELECT r.name, u.rank_from_group FROM users u LEFT JOIN ranks r ON r.id=u.rank_id WHERE u.id=$1", [u.id]))[0]!;

describe("ยศในกลุ่ม Roblox", () => {
  let owner: User, board: User, soldier: User, peer: User, outsider: User, plain: User, low: User;

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: robloxApi("", "1"),
      groupApi: group,
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    const users = [];
    for (let i = 1; i <= 7; i++) users.push(await login(`10000000000000000${i}`));
    [owner, board, soldier, peer, outsider, plain, low] = users as [User, User, User, User, User, User, User];
    for (const u of users.slice(1)) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
    const roleId = async (key: string) => (await db.query<{ id: number }>("SELECT id FROM roles WHERE key=$1", [key]))[0]!.id;
    await owner.call("POST", `/api/members/${board.id}/roles`, { roleId: await roleId("board") });
    // บทบาทลำดับต่ำกว่า 800 ที่มีสิทธิ์ group.rank
    const [role] = await db.query("INSERT INTO roles (name,level,color) VALUES ('ต่ำกว่าเกณฑ์',799,'#000000') RETURNING id");
    await db.query("INSERT INTO role_permissions VALUES ($1,'group.rank'), ($1,'page.members')", [role!.id]);
    await owner.call("POST", `/api/members/${low.id}/roles`, { roleId: role!.id });
    await link(board, "2");
    await link(soldier, "3");
    await link(peer, "4");
    await link(outsider, "5");
    join("2", "30"); // พันตรี
    join("3", "10", "2"); // พลทหาร + บทบาทพิเศษที่ไม่ใช่ยศ
    join("4", "40"); // พลตรี สูงกว่าบอร์ด
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("จัดประเภทบทบาทถูกต้อง", () => {
    expect(ROLES.filter(isLadder).map((r) => r.id)).toEqual(["10", "20", "30", "40"]);
    expect(sameRankKey(ROLES.find((r) => r.id === "20")!.name)).toBe("สิบตรี");
    expect(sameRankKey("[OF-3] Colonel | ร้อeเอก")).toBe(sameRankKey("ร้อยเอก"));
    expect(["10", "20", "30", "40"].map((id) => tierOf(ROLES.find((r) => r.id === id)!.name))).toEqual(["private", "nco", "field", "general"]);
  });

  it("รีเฟรช: ตารางยศเว็บตรงกับกลุ่ม และยศสมาชิกมาจากกลุ่ม", async () => {
    expect((await plain.call("POST", "/api/group/refresh")).statusCode).toBe(403);
    expect((await owner.call("POST", "/api/group/refresh")).json()).toEqual({ linked: 4, inGroup: 3 });
    const ranks = (await owner.call("GET", "/api/ranks")).json().ranks.map((r: any) => r.name);
    expect(ranks).toEqual(["10", "20", "30", "40"].map((id) => ROLES.find((r) => r.id === id)!.name));
    expect(await rankOf(soldier)).toEqual({ name: "[OR-1] Private | พลทหาร", rank_from_group: true });
    expect((await rankOf(outsider)).rank_from_group).toBe(false);
    // ยศที่มาจากกลุ่มแก้แบบเว็บอย่างเดียวไม่ได้ ส่วนคนนอกกลุ่มยังแก้ได้
    const [any] = await db.query("SELECT id FROM ranks WHERE name LIKE '%พันตรี'");
    expect((await owner.call("PATCH", `/api/members/${soldier.id}/rank`, { rankId: any!.id })).statusCode).toBe(409);
    expect((await owner.call("PATCH", `/api/members/${outsider.id}/rank`, { rankId: any!.id })).statusCode).toBe(200);
  });

  it("สิทธิ์: ต้องเป็นเจ้าของ หรือมีสิทธิ์และลำดับ 800+", async () => {
    for (const who of [plain, low]) {
      const res = await set(who, soldier, "20");
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toContain("800");
    }
    expect(calls).toEqual([]);
  });

  it("ห้ามปรับคนที่เท่าหรือสูงกว่า ห้ามตั้งเกินยศตัวเอง ห้าม rank 255 และบทบาทที่ไม่ใช่ยศทหาร", async () => {
    expect((await set(board, peer, "20")).json().error).toContain("สูงกว่าหรือเท่ากับคุณ");
    expect((await set(board, soldier, "30")).json().error).toContain("ต่ำกว่ายศในกลุ่มของคุณ");
    expect((await set(board, owner, "20")).statusCode).toBe(403);
    expect((await set(board, board, "20")).json().error).toContain("ตัวเอง");
    for (const roleId of ["99", "98"]) expect((await set(owner, soldier, roleId)).json().error).toContain("255");
    for (const roleId of ["50", "1", "11"]) expect((await set(owner, soldier, roleId)).statusCode).toBe(403);
    // บทบาทสูงที่ไม่ใช่ยศทหาร (เช่น ราชวงศ์) ก็นับว่าสูงกว่า
    join("3", "10", "50");
    expect((await set(board, soldier, "20")).json().error).toContain("สูงกว่าหรือเท่ากับคุณ");
    join("3", "10", "2");
    join("4", "99");
    expect((await set(owner, peer, "20")).json().error).toContain("เจ้าของกลุ่ม");
    expect(calls).toEqual([]);
  });

  it("ยังไม่เข้ากลุ่ม หรือยังไม่เชื่อม Roblox แจ้งข้อความที่เข้าใจได้", async () => {
    expect((await set(owner, outsider, "20")).json().error).toContain("ยังไม่ได้เข้ากลุ่ม Roblox");
    expect((await set(owner, plain, "20")).json().error).toContain("ยังไม่ได้เชื่อมบัญชี Roblox");
    expect((await owner.call("GET", `/api/members/${outsider.id}/group`)).json()).toMatchObject({ linked: true, inGroup: false });
  });

  it("เลื่อนยศ: ให้ยศใหม่ก่อน ถอดยศทหารเดิม บทบาทอื่นคงอยู่ และมี Log", async () => {
    const res = await set(board, soldier, "20");
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ warning: null });
    expect(calls).toEqual(["+20", "-10"]);
    expect(memberships.get("3")!.roleIds.sort()).toEqual(["1", "2", "20"]);
    expect((await rankOf(soldier)).name).toBe("[OR-3] Lance Corporal | สิบตรี");
    const [log] = await db.query("SELECT detail FROM audit_logs WHERE action='group.rank' ORDER BY id DESC LIMIT 1");
    expect(log!.detail).toEqual({ from: "[OR-1] Private | พลทหาร", to: "[OR-3] Lance Corporal | สิบตรี", roblox: "rb3" });
    expect((await set(board, soldier, "20")).json().error).toContain("อยู่ยศนี้แล้ว");
  });

  it("ถอดยศเดิมไม่สำเร็จ: แจ้งเตือนและบันทึกไว้", async () => {
    failUnassign = true;
    const res = await set(owner, soldier, "10");
    failUnassign = false;
    expect(res.json().warning).toContain("ถอดยศเดิมไม่สำเร็จ");
    const [log] = await db.query("SELECT detail FROM audit_logs WHERE action='group.rank' ORDER BY id DESC LIMIT 1");
    expect(log!.detail.error).toContain("สิบตรี");
  });
});

describe("ข้อความผิดพลาดจาก Roblox ไปถึงผู้ใช้", () => {
  it("ActionError ระดับ 5xx ยังแสดงข้อความ ส่วนข้อผิดพลาดอื่นถูกปิดไว้", async () => {
    const testDb = await openDb("");
    await migrate(testDb);
    await seed(testDb);
    const broken = await buildApp({
      db: testDb,
      config,
      roblox: robloxApi("", "1"),
      discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
    });
    broken.get("/api/test-action", async () => {
      throw new ActionError(502, "Roblox ไม่อนุญาต");
    });
    broken.get("/api/test-crash", async () => {
      throw new Error("ความลับภายใน");
    });
    expect((await broken.inject("/api/test-action")).json()).toEqual({ error: "Roblox ไม่อนุญาต" });
    expect((await broken.inject("/api/test-crash")).json()).toEqual({ error: "เกิดข้อผิดพลาดในระบบ" });
    await broken.close();
    await testDb.close();
  });
});

describe("รูปแบบคำขอ Open Cloud v2 ของกลุ่ม", () => {
  it("แบ่งหน้า กรองด้วย user และใช้ assignRole/unassignRole โดยข้อความผิดพลาดไม่มีคีย์", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ groupRoles: [{ id: "10", displayName: "a", rank: 1 }], nextPageToken: "n" }))
      .mockResolvedValueOnce(Response.json({ groupRoles: [{ path: "groups/7/roles/20", displayName: "b", rank: 2 }] }))
      .mockResolvedValueOnce(
        Response.json({ groupMemberships: [{ path: "groups/7/memberships/abc", user: "users/5", role: "groups/7/roles/20", roles: ["groups/7/roles/1", "groups/7/roles/20"] }] }),
      )
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response("", { status: 403 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const real = groupApi("SECRET", "7");
    expect(await real.listRoles()).toEqual([{ id: "10", name: "a", rank: 1 }, { id: "20", name: "b", rank: 2 }]);
    expect(await real.getMembership("5")).toEqual({ id: "abc", userId: "5", roleIds: ["1", "20"] });
    expect(decodeURIComponent(fetchMock.mock.calls[2]![0] as string)).toContain("filter=user == 'users/5'");
    await real.assignRole("abc", "20");
    expect(fetchMock.mock.calls[3]![0]).toBe("https://apis.roblox.com/cloud/v2/groups/7/memberships/abc:assignRole");
    expect(JSON.parse(fetchMock.mock.calls[3]![1]!.body as string)).toEqual({ role: "groups/7/roles/20" });
    await expect(real.unassignRole("abc", "1")).rejects.toThrow(/^(?!.*SECRET).*สิทธิ์/);
    vi.restoreAllMocks();
  });
});
