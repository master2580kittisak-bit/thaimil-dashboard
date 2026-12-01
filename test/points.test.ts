import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import type { GroupApi, Membership } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import { discordAlerter, type Alert } from "../src/server/services/points.js";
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
  CRON_SECRET: "cron",
  GAME_LINK_SECRET: "",
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

const ROLES = [
  { id: "1", name: "สมาชิก", rank: 1 },
  { id: "10", name: "[OR-1] Private | พลทหาร", rank: 1 },
  { id: "20", name: "[OR-2] PFC | สิบตรีกองประจำการ", rank: 2 },
  { id: "30", name: "[OR-3] Lance Corporal | สิบตรี", rank: 3 },
  { id: "90", name: "[OR-9] First Sergeant | จ่าสิบเอกพิเศษ", rank: 9 },
  { id: "100", name: "[OF-1A] 2nd Lieutenant | ร้อยตรี", rank: 11 },
  { id: "99", name: "[FOUNDER] ผู้ก่อตั้ง", rank: 255 },
];
const memberships = new Map<string, Membership>();
let down = false;
const calls: string[] = [];
const join = (robloxId: string, ...roleIds: string[]) => memberships.set(robloxId, { id: `m${robloxId}`, userId: robloxId, roleIds: ["1", ...roleIds] });
const find = (id: string) => [...memberships.values()].find((m) => m.id === id)!;
const group: GroupApi = {
  listRoles: async () => ROLES,
  getMembership: async (u) => structuredClone(memberships.get(u) ?? null),
  listMemberships: async () => structuredClone([...memberships.values()]),
  assignRole: async (m, r) => {
    if (down) throw new Error("down");
    calls.push(`+${r}`);
    find(m).roleIds.push(r);
  },
  unassignRole: async (m, r) => {
    calls.push(`-${r}`);
    find(m).roleIds = find(m).roleIds.filter((x) => x !== r);
  },
};
const alerts: Alert[] = [];

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let image: Buffer;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object, remoteAddress?: string) =>
    app.inject({ method, url, payload, remoteAddress, cookies: { sid }, headers: { origin: config.BASE_URL } });
  const upload = (url: string, body: Buffer) =>
    app.inject({ method: "POST", url, payload: body, cookies: { sid }, headers: { origin: config.BASE_URL, "content-type": "image/png" } });
  return { call, upload, id: (await call("GET", "/api/me")).json().user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

describe("คะแนน เลื่อนยศอัตโนมัติ และความประพฤติ", () => {
  let owner: User, board: User, chief: User, chief2: User, soldier: User, other: User;
  const award = (who: User, to: User, amount: number) => who.call("POST", `/api/points/${to.id}`, { amount, reason: "ภารกิจฝึก" });
  const score = async (u: User) => (await u.call("GET", "/api/points/me")).json().score;
  const deduct = (who: User, to: User, amount: number) => who.upload(`/api/conduct/${to.id}?amount=${amount}&reason=${encodeURIComponent("มาสาย")}`, image);
  const link = (u: User, robloxId: string) =>
    db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,$3)", [u.id, robloxId, `rb${robloxId}`]);

  // ปุ่มรีเฟรชจำกัดความถี่ต่อ IP จึงใช้ IP ต่างกันในแต่ละครั้ง
  let ip = 0;
  const refresh = async () => {
    const res = await owner.call("POST", "/api/group/refresh", undefined, `10.0.0.${++ip}`);
    expect(res.statusCode).toBe(200);
  };

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: robloxApi("", "1"),
      groupApi: group,
      alert: async (a) => {
        alerts.push(a);
        return true;
      },
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    image = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#123456" } }).png().toBuffer();
    const users = [];
    for (let i = 1; i <= 6; i++) users.push(await login(`10000000000000000${i}`));
    [owner, board, chief, chief2, soldier, other] = users as [User, User, User, User, User, User];
    for (const u of users) await db.query("UPDATE users SET status='active' WHERE id=$1", [u.id]);
    const grant = (u: User, key: string, scope = "") =>
      db.query("INSERT INTO user_roles (user_id,role_id,team_scope) SELECT $1,id,$3 FROM roles WHERE key=$2", [u.id, key, scope]);
    await grant(board, "board");
    await grant(chief, "chief", "กองทัพบก");
    await grant(chief2, "chief", "กรมทหารพราน");
    await link(soldier, "5");
    await link(other, "6");
    join("5", "10");
    join("6", "90");
    await refresh();
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("ค่าตั้งต้น 120 ต่อขั้น และบอกขั้นต่อไป", async () => {
    expect(await score(soldier)).toMatchObject({ points: 0, conduct: 100, inGroup: true, next: { name: "[OR-2] PFC | สิบตรีกองประจำการ", required: 120 } });
    expect((await score(other)).next).toBeNull(); // OR-9: ขั้นต่อไปเป็นนายทหาร ไม่เลื่อนอัตโนมัติ
  });

  it("สิทธิ์: ต้อง 500+ (เจ้ากรมนับ) ห้ามตัวเอง ห้ามคนระดับเดียวกันหรือสูงกว่า", async () => {
    expect((await award(soldier, other, 10)).statusCode).toBe(403);
    expect((await award(chief, chief, 10)).statusCode).toBe(403);
    expect((await award(chief, chief2, 10)).statusCode).toBe(403);
    expect((await award(chief, board, 10)).statusCode).toBe(403);
    expect((await award(chief, soldier, -10)).statusCode).toBe(403);
    expect((await award(chief, soldier, 501)).statusCode).toBe(400);
    expect((await deduct(soldier, other, 10)).statusCode).toBe(403);
    expect(calls).toEqual([]);
  });

  it("ครบเกณฑ์เลื่อนยศในกลุ่มทันที แล้วเริ่มนับใหม่ ไม่ยกยอด", async () => {
    expect((await award(chief, soldier, 100)).json()).toEqual({ promoted: null, error: null });
    expect(calls).toEqual([]);
    const res = await award(chief, soldier, 50);
    expect(res.json().promoted).toContain("สิบตรีกองประจำการ");
    expect(calls).toEqual(["+20", "-10"]);
    expect(await score(soldier)).toMatchObject({ points: 0, next: { required: 240 } });
    expect(alerts.at(-1)!.title).toContain("เลื่อนยศ");
    const detail = (await soldier.call("GET", "/api/points/me")).json();
    expect(detail.history.map((h: any) => h.current)).toEqual([false, false]);
  });

  it("ปรับยศทางอื่นในกลุ่มก็รีเซ็ต ออกจากกลุ่มแล้วกลับยศเดิมไม่รีเซ็ต", async () => {
    await award(chief, soldier, 100);
    const membership = memberships.get("5")!;
    memberships.delete("5");
    await refresh();
    expect((await score(soldier)).inGroup).toBe(false);
    memberships.set("5", membership);
    await refresh();
    expect((await score(soldier)).points).toBe(100);
    join("5", "30");
    await refresh();
    expect((await score(soldier)).points).toBe(0);
    join("5", "20");
    await refresh();
  });

  it("ความประพฤติ: หักต้องมีรูป แจ้ง Discord ต่ำกว่า 50 หยุดเลื่อน และคืนคะแนนแล้วเลื่อนต่อ", async () => {
    expect((await chief.call("POST", `/api/conduct/${soldier.id}?amount=10&reason=abc`)).statusCode).toBeGreaterThanOrEqual(400);
    expect((await chief.upload(`/api/conduct/${soldier.id}?amount=10&reason=abc`, Buffer.from("not an image"))).statusCode).toBe(400);
    const res = await deduct(chief, soldier, 60);
    expect(res.json()).toEqual({ conduct: 40, notified: true });
    expect(alerts.at(-1)!.image!.length).toBeGreaterThan(0);

    calls.length = 0;
    expect((await award(chief, soldier, 300)).json()).toEqual({ promoted: null, error: null });
    expect(calls).toEqual([]);

    const entry = (await soldier.call("GET", "/api/points/me")).json().conduct[0];
    expect((await soldier.call("GET", `/api/conduct/entries/${entry.id}/image`)).headers["content-type"]).toBe("image/webp");
    expect((await other.call("GET", `/api/conduct/entries/${entry.id}/image`)).statusCode).toBe(404);
    expect((await chief.call("DELETE", `/api/conduct/entries/${entry.id}`)).statusCode).toBe(403);
    expect((await board.call("DELETE", `/api/conduct/entries/${entry.id}`)).statusCode).toBe(200);
    expect(calls).toEqual(["+30", "-20"]);
    expect((await score(soldier)).conduct).toBe(100);
  });

  it("หักของเดือนก่อนไม่นับ และเหลือ 0 ขึ้นให้ผู้บัญชาการเห็น", async () => {
    await deduct(chief, other, 100);
    expect((await board.call("GET", "/api/points/desk")).json().zeroConduct.map((z: any) => z.userId)).toEqual([other.id]);
    await db.query("UPDATE conduct_entries SET created_at = now() - interval '40 days' WHERE user_id=$1", [other.id]);
    expect((await score(other)).conduct).toBe(100);
  });

  it("Roblox ล่ม: คะแนนไม่หาย บันทึกสาเหตุ แล้วงานประจำวันเลื่อนให้", async () => {
    join("5", "10");
    await refresh();
    down = true;
    const res = await award(chief, soldier, 200);
    expect(res.json().promoted).toBeNull();
    expect(res.json().error).toBeTruthy();
    expect(await score(soldier)).toMatchObject({ points: 200, promoteError: expect.any(String) });
    down = false;
    calls.length = 0;
    await app.inject({ url: "/api/cron", headers: { authorization: "Bearer cron" } });
    expect(calls).toEqual(["+20", "-10"]);
    expect(await score(soldier)).toMatchObject({ points: 0, promoteError: null });
  });

  it("ใครก็ดูคะแนนคนอื่นได้ แต่เหตุผลเห็นเฉพาะเจ้าตัวกับครูฝึก", async () => {
    const view = (await other.call("GET", `/api/points/${soldier.id}`)).json();
    expect(view.score.points).toBe(0);
    expect(view.history).toBeNull();
    expect((await chief.call("GET", `/api/points/${soldier.id}`)).json().history.length).toBeGreaterThan(0);
    expect((await other.call("GET", "/api/points")).json().members.length).toBe(6);
  });

  it("หลังบ้านครูฝึก: บทบาทครูฝึก 500+ หรือกรมยุทธ และตั้งเกณฑ์ได้เฉพาะ 900+", async () => {
    const desk = (u: User) => u.call("GET", "/api/points/desk");
    expect((await desk(other)).statusCode).toBe(403);
    await db.query("UPDATE users SET primary_team='กรมยุทธศึกษาทหารบก' WHERE id=$1", [other.id]);
    expect((await desk(other)).json()).toMatchObject({ staff: false });
    await db.query("UPDATE users SET primary_team=NULL WHERE id=$1", [other.id]);
    await db.query("INSERT INTO user_roles (user_id,role_id) SELECT $1,id FROM roles WHERE key='trainer'", [other.id]);
    expect((await desk(other)).json().staff).toBe(false);
    expect((await award(other, soldier, 10)).statusCode).toBe(403);

    const step = (await desk(chief)).json().steps.find((s: any) => s.name.includes("สิบตรี") && s.required === 240);
    expect((await chief.call("PUT", `/api/points/steps/${step.rankId}`, { required: 5 })).statusCode).toBe(403);
    expect((await board.call("PUT", `/api/points/steps/${step.rankId}`, { required: 5 })).statusCode).toBe(200);
    calls.length = 0;
    await award(chief, soldier, 5);
    expect(calls).toEqual(["+30", "-20"]);
  });
});

describe("เกมถามสิทธิ์ 800+", () => {
  it("ต้องมีกุญแจ เกมต้องตรง และตอบ true เฉพาะบัญชีที่เชื่อมแล้วลำดับ 800 ขึ้นไป", async () => {
    const testDb = await openDb("");
    await migrate(testDb);
    await seed(testDb);
    const server = await buildApp({
      db: testDb,
      config: { ...config, GAME_LINK_SECRET: "k".repeat(40) },
      roblox: robloxApi("", "1"),
      discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
    });
    const ask = (robloxId: string, auth = `Bearer ${"k".repeat(40)}`, universeId = "1") =>
      server.inject({ method: "POST", url: "/api/game-link/permission", payload: { universeId, robloxId }, headers: { authorization: auth } });
    const add = async (n: number, key: string, scope = "", status = "active") => {
      const [u] = await testDb.query("INSERT INTO users (discord_id,discord_name,status) VALUES ($1,'x',$2) RETURNING id", [`2000000000000000${n}0`, status]);
      await testDb.query("INSERT INTO user_roles (user_id,role_id,team_scope) SELECT $1,id,$3 FROM roles WHERE key=$2", [u!.id, key, scope]);
      await testDb.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,'u','u')", [u!.id, String(n)]);
    };
    await add(1, "commander");
    await add(2, "board");
    await add(3, "chief", "กองทัพบก");
    await add(4, "member");
    await add(5, "commander", "", "suspended");
    const answers = [];
    for (const id of ["1", "2", "3", "4", "5", "99"]) answers.push((await ask(id)).json().commander);
    expect(answers).toEqual([true, true, false, false, false, false]);
    expect((await ask("1", "Bearer wrong")).statusCode).toBe(401);
    expect((await ask("1", undefined, "2")).statusCode).toBe(403);
    await server.close();
    await testDb.close();
  });
});

describe("แจ้งเตือน Discord", () => {
  it("ส่งเป็น embed พร้อมรูป กันจัดรูปแบบจากข้อความผู้ใช้ และไม่ล้มเมื่อ Discord ปฏิเสธ", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(new Response("", { status: 403 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const send = discordAlerter("TOKEN", "123");
    expect(await send({ title: "t", color: 1, fields: [["เหตุผล", "@everyone [x](http://a)"]], image: Buffer.from("x") })).toBe(true);
    const form = fetchMock.mock.calls[0]![1]!.body as FormData;
    const payload = JSON.parse(form.get("payload_json") as string);
    expect(payload.allowed_mentions).toEqual({ parse: [] });
    expect(payload.embeds[0].fields[0].value).not.toContain("[x](http");
    expect(form.get("files[0]")).toBeTruthy();
    expect(await send({ title: "t", color: 1, fields: [] })).toBe(false);
    expect(await discordAlerter("", "123")({ title: "t", color: 1, fields: [] })).toBe(false);
    vi.restoreAllMocks();
  });
});
