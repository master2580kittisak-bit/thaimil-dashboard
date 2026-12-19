import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { ActionError } from "../src/server/services/errors.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import type { OpenCloud } from "../src/server/services/openCloud.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";
import type { StageState } from "../src/server/services/gameStage.js";

const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "https://web.test",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "777",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: "100000000000000001",
  DISCORD_BOT_TOKEN: "",
  DISCORD_LOG_CHANNEL_ID: "",
  DISCORD_GUILD_ID: "",
  DISCORD_PUBLIC_KEY: "",
  CRON_SECRET: "cron",
  GAME_LINK_SECRET: "",
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  DISCORD_TRAINING_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

const group: GroupApi = {
  listRoles: async () => [],
  getMembership: async () => null,
  listMemberships: async () => [],
  assignRole: async () => {},
  unassignRole: async () => {},
};

// Open Cloud ปลอม: เก็บสิ่งที่ส่งเข้าแมพ และสั่งให้ล่มได้
const writes: { key: string; value: StageState }[] = [];
const published: { topic: string; message: any }[] = [];
let down = false;
const fail = () => {
  if (down) throw new ActionError(502, "ติดต่อ Roblox ไม่ได้");
};
const cloud = {
  keyOwner: async () => "999",
  writeEntry: async (key: string, value: unknown) => {
    fail();
    writes.push({ key, value: structuredClone(value) as StageState });
  },
  publish: async (topic: string, message: object) => {
    fail();
    published.push({ topic, message });
  },
} as unknown as OpenCloud;

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let tasks: Promise<unknown>[] = [];
let ip = 0;

async function login(discordId: string) {
  const start = await app.inject({ url: "/auth/discord", remoteAddress: `10.9.0.${++ip}` });
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state }, remoteAddress: `10.9.0.${ip}` });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = async (method: "GET" | "POST", url: string, payload?: object) => {
    const out = await app.inject({ method, url, payload, remoteAddress: `10.${1 + (ip >> 8)}.0.${++ip % 256}`, cookies: { sid }, headers: { origin: config.BASE_URL } });
    // รองานเบื้องหลังให้จบ จะได้ตรวจสิ่งที่ส่งเข้าแมพได้แน่นอน
    await Promise.all(tasks);
    tasks = [];
    return out;
  };
  return { call, id: (await call("GET", "/api/me")).json().user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

describe("ในแมพ: ป้ายนักเรียน ล็อกโซน และประกาศ", () => {
  let owner: User, trainer: User, soldier: User, yutta: User, plain: User;
  let trainingId: number;
  const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
  const last = () => writes.at(-1)!.value;
  const link = (u: User, robloxId: string) =>
    db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,$3)", [u.id, robloxId, `rb${robloxId}`]);
  const lock = (u: User, zone = "front", extra: object = {}) => u.call("POST", `/api/stage/zones/${zone}/lock`, { minutes: 60, trainingId: null, ...extra });

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      cloud,
      roblox: robloxApi("", "1"),
      groupApi: group,
      background: (t) => void tasks.push(t),
      alert: async () => true,
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    const users = [];
    for (let i = 1; i <= 5; i++) users.push(await login(`10000000000000000${i}`));
    [owner, trainer, soldier, yutta, plain] = users as [User, User, User, User, User];
    for (const u of users) await db.query("UPDATE users SET status='active' WHERE id=$1", [u.id]);
    await db.query("INSERT INTO user_roles (user_id,role_id,team_scope) SELECT $1,id,'' FROM roles WHERE key='trainer'", [trainer.id]);
    await db.query("UPDATE users SET primary_team='กองทัพบก' WHERE id=$1", [soldier.id]);
    await db.query("UPDATE users SET primary_team='กรมยุทธศึกษาทหารบก' WHERE id=$1", [yutta.id]);
    await link(trainer, "22");
    await link(soldier, "33");
    await link(yutta, "44");
    await link(plain, "55");
    const [course] = await db.query<{ id: number }>("INSERT INTO courses (name,detail,points) VALUES ('หลักสูตรสิบตรี','x',10) RETURNING id");
    const made = await trainer.call("POST", "/api/trainings", {
      courseId: course!.id,
      title: "ฝึกรุ่น 1",
      detail: "รวมพล",
      startsAt: hours(0.2),
      endsAt: hours(2),
      capacity: 10,
      trainerIds: [trainer.id],
    });
    expect(made.statusCode).toBe(200);
    trainingId = made.json().id;
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("สิทธิ์: สมาชิกทั่วไปเข้าหน้าและสั่งไม่ได้ กรมยุทธล็อกโซนได้แต่ประกาศไม่ได้", async () => {
    expect((await plain.call("GET", "/api/stage")).statusCode).toBe(403);
    expect((await lock(plain)).statusCode).toBe(403);
    expect((await plain.call("POST", "/api/stage/announce", { text: "ทดสอบประกาศ" })).statusCode).toBe(403);
    expect((await plain.call("GET", "/api/me")).json().trainer.zone).toBe(false);
    expect((await yutta.call("GET", "/api/me")).json().trainer.zone).toBe(true);
    expect((await yutta.call("GET", "/api/stage")).json()).toMatchObject({ canZone: true, canAnnounce: false });
    expect((await yutta.call("POST", "/api/stage/announce", { text: "ทดสอบประกาศ" })).statusCode).toBe(403);
    expect(published.filter((p) => p.message.type === "announce")).toEqual([]);
  });

  it("ป้ายนักเรียน: สมัครแล้วส่งเข้าแมพ เช็กชื่อแล้วป้ายหาย", async () => {
    writes.length = 0;
    const answer = { reason: "อยากเลื่อนยศและช่วยงานกอง", experience: "", note: "" };
    expect((await soldier.call("POST", `/api/trainings/${trainingId}/apply`, answer)).statusCode).toBe(200);
    expect(writes.at(-1)!.key).toBe("GLOBAL_WEB_STAGE");
    expect(last().students["33"]).toMatchObject({ c: "หลักสูตรสิบตรี" });
    expect(last()).toMatchObject({ zones: {}, staff: [] });
    expect(published.at(-1)).toEqual({ topic: "WebStage", message: { type: "state" } });

    // สถานะไม่เปลี่ยน = ไม่เขียนซ้ำ
    const before = writes.length;
    await db.query("UPDATE trainings SET starts_at=now() + interval '5 minutes' WHERE id=$1", [trainingId]);
    expect((await owner.call("GET", "/api/stage")).json()).toMatchObject({ students: 1, sync: { pending: false, error: null } });
    expect(writes.length).toBe(before);

    const [application] = await db.query<{ id: number }>("SELECT id FROM training_applications WHERE user_id=$1", [soldier.id]);
    expect((await trainer.call("POST", `/api/trainings/applications/${application!.id}/attendance`, { attendance: "present" })).statusCode).toBe(200);
    expect(last().students).toEqual({});
  });

  it("ล็อกโซน: ผู้เข้าฝึก ครูคุมฝึก ครูฝึก และกรมยุทธเข้าได้ คนอื่นไม่อยู่ในรายชื่อ", async () => {
    expect((await lock(yutta, "front", { minutes: 7 })).statusCode).toBe(400);
    expect((await lock(yutta, "nowhere")).statusCode).toBe(404);
    expect((await lock(yutta)).json()).toEqual({ synced: true });
    expect(last().zones.front!.allow).toEqual(["22", "33"]);
    expect(last().zones.front!.u).toBeGreaterThan(Date.now() / 1000 + 3500);
    // เจ้าของเว็บยังไม่เชื่อม Roblox จึงมีแค่ครูฝึกกับกรมยุทธ
    expect(last().staff).toEqual(["22", "44"]);

    // ถูกเช็กว่าไม่มา = หลุดจากรายชื่อ
    const [application] = await db.query<{ id: number }>("SELECT id FROM training_applications WHERE user_id=$1", [soldier.id]);
    await trainer.call("POST", `/api/trainings/applications/${application!.id}/attendance`, { attendance: "absent" });
    expect(last().zones.front!.allow).toEqual(["22"]);

    const view = (await trainer.call("GET", "/api/stage")).json();
    expect(view.zones).toMatchObject([{ id: "front", lock: { by: "user4", training: null } }, { id: "side", lock: null }]);

    expect((await trainer.call("POST", "/api/stage/zones/front/unlock")).json()).toEqual({ synced: true });
    expect(last()).toEqual({ students: {}, zones: {}, staff: [] });
    const actions = await db.query<{ action: string }>("SELECT action FROM audit_logs WHERE action LIKE 'zone.%' ORDER BY id");
    expect(actions.map((a) => a.action)).toEqual(["zone.lock", "zone.unlock"]);
  });

  it("ล็อกที่หมดเวลาหรือผูกกับการฝึกที่ยกเลิกแล้ว หายจากแมพ", async () => {
    await lock(trainer, "side", { trainingId });
    expect(Object.keys(last().zones)).toEqual(["side"]);
    expect((await trainer.call("POST", `/api/trainings/${trainingId}/cancel`, { reason: "ฝนตก" })).statusCode).toBe(200);
    expect(last().zones).toEqual({});
    expect((await lock(trainer, "side", { trainingId })).statusCode).toBe(409);

    await lock(trainer, "front");
    await db.query("UPDATE zone_locks SET expires_at=now() - interval '1 second'");
    expect((await app.inject({ url: "/api/cron", headers: { authorization: "Bearer cron" } })).statusCode).toBe(200);
    expect(last().zones).toEqual({});
  });

  it("ส่งเข้าแมพไม่สำเร็จ: จำข้อผิดพลาดไว้ แล้วส่งใหม่ได้", async () => {
    down = true;
    expect((await lock(trainer)).json()).toEqual({ synced: false });
    expect((await trainer.call("GET", "/api/stage")).json().sync).toMatchObject({ pending: true, error: "ติดต่อ Roblox ไม่ได้" });
    down = false;
    expect((await trainer.call("POST", "/api/stage/resend")).json()).toEqual({ synced: true });
    expect(last().zones.front).toBeDefined();
    expect((await trainer.call("GET", "/api/stage")).json().sync).toMatchObject({ pending: false, error: null });
    await trainer.call("POST", "/api/stage/zones/front/unlock");
  });

  it("ประกาศ: ส่งเข้าเกมด้วยชื่อ Roblox จำกัดความถี่ และส่งไม่ได้ไม่นับ", async () => {
    published.length = 0;
    const say = (text: string) => trainer.call("POST", "/api/stage/announce", { text });
    expect((await say("  ก  ")).statusCode).toBe(400);
    expect((await say("ก".repeat(201))).statusCode).toBe(400);
    down = true;
    expect((await say("รวมพลหน้ากรมยุทธ")).statusCode).toBe(502);
    down = false;
    expect((await say("รวมพล\nหน้ากรมยุทธ")).statusCode).toBe(200);
    expect(published).toEqual([
      { topic: "WebStage", message: expect.objectContaining({ type: "announce", text: "รวมพล หน้ากรมยุทธ", by: "rb22", from: 22 }) },
    ]);
    expect((await say("ประกาศซ้ำเร็วไป")).statusCode).toBe(429);
    expect((await trainer.call("GET", "/api/stage")).json().announcements).toMatchObject([{ text: "รวมพล หน้ากรมยุทธ", by: "user2" }]);
  });
});
