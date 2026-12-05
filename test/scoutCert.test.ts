import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import type { GroupApi, Membership } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import { needsScoutCert, SCOUT_BLOCKED } from "../src/server/services/scoutRankRule.js";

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
  CRON_SECRET: "cron",
  GAME_LINK_SECRET: "",
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

const ROLES = [
  { id: "10", name: "[OR-1] Private | พลทหาร", rank: 1 },
  { id: "20", name: "[OR-2] PFC | สิบตรีกองประจำการ", rank: 2 },
  { id: "30", name: "[OR-3] LCpl | สิบตรี", rank: 3 },
  { id: "40", name: "[OR-4] Cpl | สิบโท", rank: 4 },
  { id: "170", name: "[OF-7] MG | พลตรี", rank: 17 },
  { id: "180", name: "[OF-8] LG | พลโท", rank: 18 },
];
const memberships = new Map<string, Membership>();
const find = (id: string) => [...memberships.values()].find((m) => m.id === id)!;
const group: GroupApi = {
  listRoles: async () => ROLES,
  getMembership: async (u) => structuredClone(memberships.get(u) ?? null),
  listMemberships: async () => structuredClone([...memberships.values()]),
  assignRole: async (m, r) => void find(m).roleIds.push(r),
  unassignRole: async (m, r) => void (find(m).roleIds = find(m).roleIds.filter((x) => x !== r)),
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
  const upload = (url: string, body: Buffer) =>
    app.inject({ method: "POST", url, payload: body, cookies: { sid }, headers: { origin: config.BASE_URL, "content-type": "image/png" } });
  return { call, upload, id: (await call("GET", "/api/me")).json().user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

const base = "/api/scout-training";
const status = async (u: User) => (await u.call("GET", `${base}/me`)).json().status;
const setRank = (who: User, target: User, roleId: string) => who.call("PUT", `/api/members/${target.id}/group-rank`, { roleId });
const rolesOf = (robloxId: string) => memberships.get(robloxId)!.roleIds;
const cron = () => app.inject({ url: "/api/cron", headers: { authorization: "Bearer cron" } });
const expire = (u: User) => db.query("UPDATE scout_deadlines SET deadline=now() - interval '1 minute', lease_until='-infinity' WHERE user_id=$1", [u.id]);
let png: Buffer;

async function submit(u: User) {
  const draft = await u.call("PUT", `${base}/draft`, { detail: "ฝึกฐานผจญภัยครบ 12 ฐานแล้ว", trainedOn: "1 ธ.ค.", trainer: "ครูหนึ่ง" });
  const id = draft.json().id as number;
  expect((await u.upload(`${base}/${id}/images`, png)).statusCode).toBe(200);
  expect((await u.call("POST", `${base}/${id}/send`)).statusCode).toBe(200);
  return id;
}

describe("ยืนยันอบรมค่ายลูกเสือและกฎยศ", () => {
  let owner: User, chief: User, corporal: User, soldier: User, general: User, bigGeneral: User;

  beforeAll(async () => {
    png = await sharp({ create: { width: 40, height: 40, channels: 3, background: "#556b2f" } }).png().toBuffer();
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      groupApi: group,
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
    for (let i = 1; i <= 6; i++) users.push(await login(`10000000000000000${i}`));
    [owner, chief, corporal, soldier, general, bigGeneral] = users as [User, User, User, User, User, User];
    for (const u of users.slice(1)) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
    const held = ["180", "30", "30", "20", "170", "180"];
    for (const [i, u] of users.entries()) {
      const robloxId = String(i + 1);
      memberships.set(robloxId, { id: `m${robloxId}`, userId: robloxId, roleIds: [held[i]!] });
      await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,'s')", [u.id, robloxId, `rb${robloxId}`]);
    }
    expect((await owner.call("POST", "/api/group/refresh")).statusCode).toBe(200);
    const [role] = await db.query<{ id: number }>("SELECT id FROM roles WHERE key='scoutchief'");
    expect((await owner.call("POST", `/api/members/${chief.id}/roles`, { roleId: role!.id })).statusCode).toBe(200);
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("ช่วงยศที่เข้าข่ายคือ OR-3 ถึง OF-7", () => {
    expect(ROLES.map((r) => needsScoutCert(r.name))).toEqual([false, false, true, true, true, false]);
    expect(needsScoutCert("[OF-D] | ว่าที่ร้อยตรี")).toBe(true);
  });

  it("ค่าเริ่มต้นปิดอยู่: ไม่เตือนและให้ยศได้ เปิดได้เฉพาะเจ้าของเว็บ", async () => {
    expect(await status(corporal)).toMatchObject({ enforced: false, required: false });
    expect((await setRank(owner, soldier, "30")).statusCode).toBe(200);
    expect((await setRank(owner, soldier, "20")).statusCode).toBe(200);
    expect((await chief.call("PUT", `${base}/rule`, { enforced: true })).statusCode).toBe(403);
    expect((await owner.call("PUT", `${base}/rule`, { enforced: true })).statusCode).toBe(200);
  });

  it("เมื่อเปิดแล้ว ให้ยศสิบตรีขึ้นไปกับคนไม่ผ่านอบรมไม่ได้ ส่วนยศนอกช่วงให้ได้", async () => {
    const blocked = await setRank(owner, soldier, "30");
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json().error).toBe(SCOUT_BLOCKED);
    expect(rolesOf("4")).toEqual(["20"]);
    expect((await setRank(owner, soldier, "10")).statusCode).toBe(200);
    expect((await setRank(owner, soldier, "20")).statusCode).toBe(200);
  });

  it("เส้นตายเริ่มเมื่อเห็นคำเตือน เรียกซ้ำไม่เลื่อน คนที่ไม่เข้าข่ายไม่มีเส้นตาย", async () => {
    expect(await status(corporal)).toMatchObject({ required: true, deadline: null });
    const first = (await corporal.call("POST", `${base}/seen`)).json().status.deadline as string;
    const days = (new Date(first).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(days).toBeLessThanOrEqual(7);
    expect((await corporal.call("POST", `${base}/seen`)).json().status.deadline).toBe(first);
    for (const u of [soldier, bigGeneral]) {
      expect((await u.call("POST", `${base}/seen`)).json().status).toMatchObject({ required: false, deadline: null });
    }
  });

  it("ส่งหลักฐานต้องมีรูป ผู้ตรวจเท่านั้นอนุมัติ และอนุมัติตัวเองไม่ได้", async () => {
    const draft = (await soldier.call("PUT", `${base}/draft`, { detail: "ฝึกแล้วขอรับการตรวจครับ" })).json().id;
    expect((await soldier.call("POST", `${base}/${draft}/send`)).statusCode).toBe(400);
    expect((await corporal.upload(`${base}/${draft}/images`, png)).statusCode).toBe(404);

    const mine = await submit(corporal);
    expect((await corporal.call("PUT", `${base}/draft`, { detail: "ส่งซ้ำอีกรอบหนึ่งครับ" })).statusCode).toBe(409);
    expect((await soldier.call("GET", `${base}/queue`)).statusCode).toBe(403);
    expect((await soldier.call("POST", `${base}/${mine}/review`, { approve: true })).statusCode).toBe(403);
    const queue = (await chief.call("GET", `${base}/queue`)).json().items;
    expect(queue.map((q: { userId: number }) => q.userId)).toEqual([corporal.id]);
    const image = queue[0].images[0];
    expect((await chief.call("GET", `${base}/images/${image}`)).statusCode).toBe(200);
    expect((await soldier.call("GET", `${base}/images/${image}`)).statusCode).toBe(404);

    const own = await submit(chief);
    expect((await chief.call("POST", `${base}/${own}/review`, { approve: true })).statusCode).toBe(403);
    expect((await chief.call("POST", `${base}/${mine}/review`, { approve: false })).statusCode).toBe(400);
    expect((await chief.call("POST", `${base}/${mine}/review`, { approve: true })).statusCode).toBe(200);
    expect((await chief.call("POST", `${base}/${mine}/review`, { approve: true })).statusCode).toBe(409);

    expect(await status(corporal)).toMatchObject({ certified: true, required: false, deadline: null });
    expect((await soldier.call("GET", `${base}/certified`)).json().ids).toEqual([corporal.id]);
    expect((await setRank(owner, corporal, "40")).statusCode).toBe(200);
  });

  it("ครบกำหนดแล้วยังไม่ผ่าน ลดเป็นสิบตรีกองประจำการ แม้หลักฐานจะรอตรวจ", async () => {
    await general.call("POST", `${base}/seen`);
    await submit(general);
    await cron();
    expect(rolesOf("5")).toEqual(["170"]); // ยังไม่ครบกำหนด
    await expire(general);
    expect((await cron()).statusCode).toBe(200);
    expect(rolesOf("5")).toEqual(["20"]);
    expect(await status(general)).toMatchObject({ certified: false, required: false, demoted: { from: "[OF-7] MG | พลตรี" } });
    const logs = await db.query("SELECT 1 FROM audit_logs WHERE action='scout.demote' AND target_user_id=$1", [general.id]);
    expect(logs).toHaveLength(1);
    expect((await setRank(owner, general, "170")).statusCode).toBe(409);
  });

  it("คนที่ผ่านแล้วหรือออกจากช่วงยศไม่ถูกลด และถอนการรับรองได้", async () => {
    await db.query("INSERT INTO scout_deadlines (user_id,roblox_id,deadline) VALUES ($1,'3',now())", [corporal.id]);
    await db.query("INSERT INTO scout_deadlines (user_id,roblox_id,deadline) VALUES ($1,'6',now())", [bigGeneral.id]);
    await expire(corporal);
    await expire(bigGeneral);
    await cron();
    expect(rolesOf("3")).toEqual(["40"]);
    expect(rolesOf("6")).toEqual(["180"]);
    expect((await soldier.call("POST", `${base}/members/${corporal.id}/revoke`, { reason: "ทดสอบ" })).statusCode).toBe(403);
    expect((await chief.call("POST", `${base}/members/${corporal.id}/revoke`, { reason: "อนุมัติผิดคน" })).statusCode).toBe(200);
    expect(await status(corporal)).toMatchObject({ certified: false, required: true });
  });

  it("เปลี่ยนบัญชี Roblox แล้วการรับรองไม่ตามไป และปิดกฎแล้วยกเลิกการนับถอยหลัง", async () => {
    await db.query("INSERT INTO scout_certifications (user_id,roblox_id) VALUES ($1,'999')", [corporal.id]);
    expect(await status(corporal)).toMatchObject({ certified: false });
    await corporal.call("POST", `${base}/seen`);
    expect((await owner.call("PUT", `${base}/rule`, { enforced: false })).statusCode).toBe(200);
    expect(await status(corporal)).toMatchObject({ required: false, deadline: null });
    expect((await setRank(owner, general, "170")).statusCode).toBe(200);
  });
});
