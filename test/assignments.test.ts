import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import type { GroupApi, Membership } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import type { Alert } from "../src/server/services/points.js";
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
];
const memberships = new Map<string, Membership>([["5", { id: "m5", userId: "5", roleIds: ["1", "10"] }]]);
const find = (id: string) => [...memberships.values()].find((m) => m.id === id)!;
const group: GroupApi = {
  listRoles: async () => ROLES,
  getMembership: async (u) => structuredClone(memberships.get(u) ?? null),
  listMemberships: async () => structuredClone([...memberships.values()]),
  assignRole: async (m, r) => void find(m).roleIds.push(r),
  unassignRole: async (m, r) => void (find(m).roleIds = find(m).roleIds.filter((x) => x !== r)),
};
const alerts: Alert[] = [];
let discordDown = false;

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let image: Buffer;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object, remoteAddress?: string) =>
    app.inject({ method, url, payload, remoteAddress, cookies: { sid }, headers: { origin: config.BASE_URL } });
  const upload = (url: string, body: Buffer) =>
    app.inject({ method: "POST", url, payload: body, cookies: { sid }, headers: { origin: config.BASE_URL, "content-type": "image/png" } });
  return { call, upload, id: (await call("GET", "/api/me")).json().user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

describe("งานที่มอบหมาย", () => {
  let owner: User, chief: User, trainer: User, soldier: User, other: User, outsider: User;

  const task = (audience: object, extra: object = {}) => ({
    title: "ตัดหญ้า",
    detail: "ตัดหญ้าหน้ากองพัน",
    points: 120,
    dueAt: new Date(Date.now() + 86_400_000).toISOString(),
    audience,
    ...extra,
  });
  // การสั่งงานจำกัดความถี่ต่อ IP จึงใช้ IP ต่างกันในแต่ละครั้ง
  let ip = 0;
  const create = (who: User, audience: object, extra?: object) => who.call("POST", "/api/assignments", task(audience, extra), `10.1.0.${++ip}`);
  const mine = async (u: User) => (await u.call("GET", "/api/assignments/mine")).json().items;
  const queue = async (u: User) => (await u.call("GET", "/api/assignments/review")).json().items;
  const submit = (u: User, workId: number) => u.call("POST", `/api/assignments/work/${workId}/submit`, { note: "ทำเสร็จแล้ว" });
  const review = (u: User, workId: number, approve: boolean, round: number, reason = "") =>
    u.call("POST", `/api/assignments/work/${workId}/review`, { approve, round, reason });
  const points = async (u: User) => (await u.call("GET", "/api/points/me")).json();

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
        return !discordDown;
      },
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    image = await sharp({ create: { width: 64, height: 64, channels: 3, background: "#123456" } }).png().toBuffer();
    const users = [];
    for (let i = 1; i <= 6; i++) users.push(await login(`10000000000000000${i}`));
    [owner, chief, trainer, soldier, other, outsider] = users as [User, User, User, User, User, User];
    for (const u of users) await db.query("UPDATE users SET status='active' WHERE id=$1", [u.id]);
    const grant = (u: User, key: string, scope = "") =>
      db.query("INSERT INTO user_roles (user_id,role_id,team_scope) SELECT $1,id,$3 FROM roles WHERE key=$2", [u.id, key, scope]);
    await grant(chief, "chief", "กองทัพบก");
    await grant(trainer, "trainer");
    await db.query("UPDATE users SET primary_team='กองทัพบก' WHERE id=$1", [soldier.id]);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'5','rb5','rb5')", [soldier.id]);
    expect((await owner.call("POST", "/api/group/refresh")).statusCode).toBe(200);
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("สั่งงาน: ครูฝึกและ 500+ เท่านั้น ได้เฉพาะคนลำดับต่ำกว่า", async () => {
    expect((await create(soldier, { mode: "all" })).statusCode).toBe(403);
    expect((await create(trainer, { mode: "users", userIds: [chief.id] })).statusCode).toBe(403);
    expect((await create(chief, { mode: "users", userIds: [chief.id] })).statusCode).toBe(403);
    expect((await create(chief, { mode: "all" }, { dueAt: new Date(Date.now() - 1000).toISOString() })).statusCode).toBe(400);
    expect((await create(chief, { mode: "all" }, { points: 501 })).statusCode).toBe(400);
    expect((await create(chief, { mode: "teams", teams: ["ไม่มีจริง"] })).statusCode).toBe(400);
    expect((await create(chief, { mode: "teams", teams: [] })).statusCode).toBe(400);
    const options = (await trainer.call("GET", "/api/assignments/options")).json();
    expect(options.members.map((m: any) => m.userId).sort()).toEqual([soldier.id, other.id, outsider.id].sort());
    expect(alerts).toEqual([]);
  });

  it("เลือกผู้รับตามสังกัด ยศ และยกเว้นรายชื่อ พร้อมแจ้ง Discord (ส่งไม่ได้ก็ยังสั่งงานสำเร็จ)", async () => {
    const byTeam = await create(chief, { mode: "teams", teams: ["กองทัพบก"] });
    expect(byTeam.json()).toMatchObject({ count: 1, notified: true });
    expect(alerts.at(-1)!.title).toContain("งานมอบหมายใหม่");

    const [row] = await db.query<{ rank_id: number }>("SELECT rank_id FROM users WHERE id=$1", [soldier.id]);
    // คนใหม่ได้ยศเริ่มต้นเหมือนกัน จึงย้าย outsider ไปยศอื่นเพื่อดูว่าถูกคัดออก
    await db.query("UPDATE users SET rank_id=(SELECT max(id) FROM ranks) WHERE id=$1", [outsider.id]);
    expect((await create(chief, { mode: "ranks", rankIds: [row!.rank_id], excludeIds: [trainer.id, other.id] })).json().count).toBe(1);

    discordDown = true;
    const rest = await create(trainer, { mode: "all", excludeIds: [outsider.id] }, { title: "เฝ้าเวร", points: 10 });
    expect(rest.json()).toMatchObject({ count: 2, notified: false });
    discordDown = false;
    expect((await mine(outsider)).length).toBe(0);
    expect((await mine(soldier)).map((t: any) => t.status)).toEqual(["pending", "pending", "pending"]);

    // ครูฝึกเห็นเฉพาะงานตัวเอง 500+ เห็นทั้งหมด
    expect((await trainer.call("GET", "/api/assignments")).json().items.length).toBe(1);
    expect((await chief.call("GET", "/api/assignments")).json().items.length).toBe(3);
    expect((await trainer.call("GET", `/api/assignments/${byTeam.json().id}`)).statusCode).toBe(404);
  });

  it("ส่งงานพร้อมรูป ตีกลับ ส่งใหม่ แล้วอนุมัติ: ได้คะแนนครั้งเดียวและเลื่อนยศทันที", async () => {
    const work = (await mine(soldier)).find((t: any) => t.points === 120);
    expect((await other.upload(`/api/assignments/work/${work.id}/images`, image)).statusCode).toBe(404);
    expect((await submit(other, work.id)).statusCode).toBe(404);
    expect((await soldier.upload(`/api/assignments/work/${work.id}/images`, Buffer.from("not an image"))).statusCode).toBe(400);
    for (let i = 0; i < 3; i++) expect((await soldier.upload(`/api/assignments/work/${work.id}/images`, image)).statusCode).toBe(200);
    expect((await soldier.upload(`/api/assignments/work/${work.id}/images`, image)).statusCode).toBe(400);

    const [first] = (await mine(soldier)).find((t: any) => t.id === work.id).images;
    expect((await chief.call("GET", `/api/assignments/images/${first}`)).headers["content-type"]).toBe("image/webp");
    expect((await other.call("GET", `/api/assignments/images/${first}`)).statusCode).toBe(404);
    expect((await trainer.call("GET", `/api/assignments/images/${first}`)).statusCode).toBe(404);

    expect((await submit(soldier, work.id)).statusCode).toBe(200);
    expect((await submit(soldier, work.id)).statusCode).toBe(409);
    expect((await soldier.call("DELETE", `/api/assignments/images/${first}`)).statusCode).toBe(409);

    expect((await trainer.call("GET", "/api/assignments/review")).statusCode).toBe(403);
    expect((await review(trainer, work.id, true, 1)).statusCode).toBe(403);
    expect((await queue(chief)).map((r: any) => r.id)).toEqual([work.id]);
    expect((await review(chief, work.id, false, 1)).statusCode).toBe(400);
    expect((await review(chief, work.id, false, 1, "รูปไม่ชัด")).statusCode).toBe(200);
    expect((await mine(soldier)).find((t: any) => t.id === work.id)).toMatchObject({ status: "returned", reviewNote: "รูปไม่ชัด" });
    expect((await points(soldier)).score.points).toBe(0);

    expect((await soldier.call("DELETE", `/api/assignments/images/${first}`)).statusCode).toBe(200);
    expect((await submit(soldier, work.id)).statusCode).toBe(200);
    expect((await review(chief, work.id, true, 1)).statusCode).toBe(409); // ฉบับเก่า
    const approved = await review(chief, work.id, true, 2);
    expect(approved.json()).toMatchObject({ promoted: expect.stringContaining("สิบตรีกองประจำการ"), notified: true });
    expect(memberships.get("5")!.roleIds).toContain("20");
    expect(alerts.slice(-2).map((a) => a.title)).toEqual([expect.stringContaining("อนุมัติงาน"), expect.stringContaining("เลื่อนยศ")]);
    expect((await review(chief, work.id, true, 2)).statusCode).toBe(409);

    const detail = await points(soldier);
    expect(detail.history).toEqual([expect.objectContaining({ amount: 120, reason: "งาน: ตัดหญ้า" })]);
    expect((await mine(soldier)).find((t: any) => t.id === work.id).status).toBe("approved");
  });

  it("ยกเลิกงานแล้วส่งและตรวจไม่ได้ ยกเลิกได้เฉพาะผู้สั่งหรือ 800+", async () => {
    const created = (await create(chief, { mode: "users", userIds: [other.id] }, { title: "ล้างรถ" })).json();
    const work = (await mine(other)).find((t: any) => t.title === "ล้างรถ");
    await submit(other, work.id);
    expect((await trainer.call("DELETE", `/api/assignments/${created.id}`)).statusCode).toBe(403);
    expect((await owner.call("DELETE", `/api/assignments/${created.id}`)).statusCode).toBe(200);
    expect((await queue(chief)).length).toBe(0);
    expect((await review(chief, work.id, true, 1)).statusCode).toBe(409);
    expect((await points(other)).score.points).toBe(0);
  });

  it("สมาชิกถูกระงับส่งงานไม่ได้", async () => {
    const work = (await mine(other)).find((t: any) => t.title === "เฝ้าเวร");
    await db.query("UPDATE users SET status='suspended' WHERE id=$1", [other.id]);
    expect((await submit(other, work.id)).statusCode).toBe(403);
    await db.query("UPDATE users SET status='active' WHERE id=$1", [other.id]);
  });
});
