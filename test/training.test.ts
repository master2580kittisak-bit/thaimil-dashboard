import { generateKeyPairSync, sign } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import type { GroupApi, Membership } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import type { Alert } from "../src/server/services/points.js";
import { robloxApi } from "../src/server/services/roblox.js";
import { createTrainingBoard } from "../src/server/services/trainingBoard.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const CHANNEL = "123456789012345678";

const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "https://web.test",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "777",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: "100000000000000001",
  DISCORD_BOT_TOKEN: "bot-token",
  DISCORD_LOG_CHANNEL_ID: "",
  DISCORD_GUILD_ID: "",
  DISCORD_PUBLIC_KEY: publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"),
  CRON_SECRET: "cron",
  GAME_LINK_SECRET: "",
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  DISCORD_TRAINING_CHANNEL_ID: CHANNEL,
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

const ROLES = [
  { id: "1", name: "สมาชิก", rank: 1 },
  { id: "10", name: "[OR-1] Private | พลทหาร", rank: 1 },
  { id: "20", name: "[OR-2] PFC | สิบตรีกองประจำการ", rank: 2 },
  { id: "30", name: "[OR-3] LCpl | สิบตรี", rank: 3 },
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

// Discord ปลอม: เก็บทุกคำขอ และสั่งให้ล่มได้
const discordCalls: { method: string; url: string; body: any }[] = [];
let discordDown = false;
let tasks: Promise<unknown>[] = [];

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let image: Buffer;
let ip = 0;

async function login(discordId: string) {
  const start = await app.inject({ url: "/auth/discord", remoteAddress: `10.9.0.${++ip}` });
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state }, remoteAddress: `10.9.0.${ip}` });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  // เปลี่ยน IP ทุกคำขอ กันชนเพดานความถี่
  const call = (method: "GET" | "POST" | "PUT" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, remoteAddress: `10.${1 + (ip >> 8)}.0.${++ip % 256}`, cookies: { sid }, headers: { origin: config.BASE_URL } });
  const upload = (url: string, body: Buffer) =>
    app.inject({ method: "POST", url, payload: body, remoteAddress: `10.8.0.${++ip % 256}`, cookies: { sid }, headers: { origin: config.BASE_URL, "content-type": "image/png" } });
  return { call, upload, discordId, id: (await call("GET", "/api/me")).json().user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

function interaction(body: object) {
  const payload = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  return app.inject({
    method: "POST",
    url: "/api/discord/interactions",
    payload,
    headers: {
      "content-type": "application/json",
      "x-signature-timestamp": timestamp,
      "x-signature-ed25519": sign(null, Buffer.from(timestamp + payload), privateKey).toString("hex"),
    },
  });
}
const click = (type: 3 | 5, customId: string, actor: string, components?: object[]) =>
  interaction({ type, token: "tok", guild_id: "1", member: { user: { id: actor } }, data: { custom_id: customId, components } });
async function reply() {
  await Promise.all(tasks);
  tasks = [];
  return discordCalls.filter((c) => c.url.includes("/webhooks/")).at(-1)!.body.content as string;
}
const form = (reason: string) => [{ type: 1, components: [{ type: 4, custom_id: "reason", value: reason }] }];

describe("การฝึกและหลักสูตร", () => {
  let owner: User, board: User, chief: User, trainer: User, soldier: User, other: User, third: User;
  let courseId: number;
  let first: number;

  const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
  const training = (extra: object = {}) => ({
    courseId,
    title: "ฝึกเลื่อนยศ รุ่น 1",
    detail: "รวมพลหน้ากรมยุทธ",
    fromRankId: null,
    toRankId: null,
    startsAt: hours(24),
    endsAt: hours(26),
    capacity: 2,
    trainerIds: [trainer.id],
    ...extra,
  });
  const answer = { reason: "อยากเลื่อนยศและช่วยงานกอง", experience: "", note: "" };
  const apply = (u: User, id: number) => u.call("POST", `/api/trainings/${id}/apply`, answer);
  const detail = async (u: User, id: number) => (await u.call("GET", `/api/trainings/${id}`)).json();
  const appOf = async (id: number, u: User) => (await detail(owner, id)).roster.find((a: any) => a.userId === u.id).id as number;
  const mark = (who: User, appId: number, attendance: string | null) => who.call("POST", `/api/trainings/applications/${appId}/attendance`, { attendance });
  const start = (id: number) => db.query("UPDATE trainings SET starts_at=now() - interval '1 minute' WHERE id=$1", [id]);
  const messages = () => discordCalls.filter((c) => c.url.includes("/channels/"));
  const lastEmbed = () => messages().at(-1)!.body.embeds[0];
  const field = (name: string) => lastEmbed().fields.find((f: any) => f.name.includes(name)).value as string;

  beforeAll(async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      if (!url.startsWith("https://discord.com/")) throw new Error(`unexpected fetch ${url}`);
      if (discordDown) return new Response("x", { status: 500 });
      discordCalls.push({ method: init?.method ?? "GET", url, body: JSON.parse(String(init?.body ?? "{}")) });
      return Response.json({ id: `msg${discordCalls.length}` });
    });
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: robloxApi("", "1"),
      groupApi: group,
      background: (t) => void tasks.push(t),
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
    for (let i = 1; i <= 7; i++) users.push(await login(`10000000000000000${i}`));
    [owner, board, chief, trainer, soldier, other, third] = users as [User, User, User, User, User, User, User];
    for (const u of users) await db.query("UPDATE users SET status='active' WHERE id=$1", [u.id]);
    const grant = (u: User, key: string, scope = "") =>
      db.query("INSERT INTO user_roles (user_id,role_id,team_scope) SELECT $1,id,$3 FROM roles WHERE key=$2", [u.id, key, scope]);
    await grant(board, "board");
    await grant(chief, "chief", "กรมทหารพราน");
    await grant(trainer, "trainer");
    await db.query("UPDATE users SET primary_team='กองทัพบก' WHERE id=$1", [soldier.id]);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'5','rb5','rb5')", [soldier.id]);
    expect((await owner.call("POST", "/api/group/refresh")).statusCode).toBe(200);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
    await db.close();
  });

  it("หลักสูตร: 500+ และเจ้ากรมสร้างได้ ครูฝึกดูได้แต่สร้างไม่ได้", async () => {
    const course = { name: "หลักสูตรสิบตรี", detail: "ระเบียบวินัย", points: 120 };
    expect((await soldier.call("GET", "/api/courses")).statusCode).toBe(403);
    expect((await trainer.call("POST", "/api/courses", course)).statusCode).toBe(403);
    const made = await chief.call("POST", "/api/courses", course);
    expect(made.statusCode).toBe(200);
    courseId = made.json().id;
    expect((await board.call("POST", "/api/courses", course)).statusCode).toBe(409);
    // มีหลักสูตรตั้งต้นของค่ายลูกเสือ 3 หลักสูตรจาก migration 017 อยู่ก่อนแล้ว
    const listed = (await trainer.call("GET", "/api/courses")).json();
    expect(listed.canCreate).toBe(false);
    expect(listed.items).toHaveLength(4);
    expect(listed.items.find((c: { id: number }) => c.id === courseId)).toMatchObject({ canEdit: false });
    expect((await chief.call("PUT", `/api/courses/${courseId}`, { ...course, points: 100, active: true })).statusCode).toBe(200);
    expect((await board.call("PUT", `/api/courses/${courseId}`, { ...course, points: 120, active: true })).statusCode).toBe(200);
  });

  it("ประกาศฝึก: ตรวจสิทธิ์และข้อมูล แล้วโพสต์ embed พร้อมปุ่มเข้า Discord", async () => {
    expect((await soldier.call("POST", "/api/trainings", training())).statusCode).toBe(403);
    expect((await trainer.call("POST", "/api/trainings", training({ startsAt: hours(-1) }))).statusCode).toBe(400);
    expect((await trainer.call("POST", "/api/trainings", training({ endsAt: hours(23) }))).statusCode).toBe(400);
    expect((await trainer.call("POST", "/api/trainings", training({ trainerIds: [soldier.id] }))).statusCode).toBe(400);
    const [low] = await db.query<{ id: number }>("SELECT id FROM ranks ORDER BY sort_order LIMIT 1");
    expect((await trainer.call("POST", "/api/trainings", training({ fromRankId: low!.id, toRankId: low!.id }))).statusCode).toBe(400);
    expect(messages()).toEqual([]);

    const made = await trainer.call("POST", "/api/trainings", training({ title: "ฝึก @everyone" }));
    expect(made.json()).toMatchObject({ notified: true });
    first = made.json().id;
    const post = messages().at(-1)!;
    expect(post).toMatchObject({ method: "POST", url: `https://discord.com/api/v10/channels/${CHANNEL}/messages` });
    expect(post.body.allowed_mentions).toEqual({ parse: [] });
    expect(post.body.embeds[0].title).toContain("\\@everyone");
    expect(field("สมัครแล้ว")).toContain("0/2");
    expect(field("ครูคุมฝึก")).toContain("user4");
    expect(post.body.components[0].components.map((c: any) => c.custom_id ?? c.url)).toEqual([
      `train:apply:${first}`,
      `train:withdraw:${first}`,
      "https://web.test/?page=trainings",
    ]);
  });

  it("สมัคร/ถอนตัวจากเว็บ: แก้ข้อความเดิม มีสถานะนักเรียน และที่นั่งเต็มสมัครไม่ได้", async () => {
    expect((await apply(trainer, first)).statusCode).toBe(409); // ผู้ดูแลสมัครเองไม่ได้
    expect((await soldier.call("POST", `/api/trainings/${first}/apply`, { reason: "สั้น" })).statusCode).toBe(400);
    expect((await apply(soldier, first)).json()).toEqual({ student: true });
    expect((await apply(soldier, first)).statusCode).toBe(409);
    expect(messages().at(-1)).toMatchObject({ method: "PATCH", url: expect.stringMatching(/\/messages\/msg\d+$/) });
    expect(field("สมัครแล้ว")).toContain("1/2");
    expect((await soldier.call("GET", "/api/me")).json().student).toBe("หลักสูตรสิบตรี");
    expect((await owner.call("GET", "/api/roster")).json().roster.find((m: any) => m.id === soldier.id).student).toBe("หลักสูตรสิบตรี");

    expect((await soldier.call("POST", `/api/trainings/${first}/withdraw`)).statusCode).toBe(200);
    expect(field("สมัครแล้ว")).toContain("0/2");
    expect((await soldier.call("GET", "/api/me")).json().student).toBeNull();
    expect((await apply(soldier, first)).statusCode).toBe(200);
    expect((await apply(other, first)).statusCode).toBe(200);
    expect((await apply(third, first)).statusCode).toBe(409);
    expect((await third.call("GET", "/api/trainings")).json().items[0]).toMatchObject({ blocked: "เต็มแล้ว", taken: 2 });
    expect(messages().at(-1)!.body.components[0].components[0].disabled).toBe(true);
    // ใบสมัครและรูปเห็นเฉพาะผู้ดูแลและผู้ตรวจ
    expect((await soldier.call("GET", `/api/trainings/${first}`)).statusCode).toBe(404);
    expect((await detail(trainer, first)).roster[0]).toMatchObject({ roblox: "rb5", reason: answer.reason, student: true, conduct: 100 });
  });

  it("เงื่อนไขยศและเวลาชนกัน", async () => {
    const ranks = (await trainer.call("GET", "/api/trainings/options")).json().ranks as { id: number; name: string }[];
    const high = ranks.find((r) => r.name.includes("[OR-3]"))!;
    const gated = (await trainer.call("POST", "/api/trainings", training({ fromRankId: high.id, startsAt: hours(48), endsAt: hours(50) }))).json().id;
    expect((await apply(soldier, gated)).statusCode).toBe(403);
    const clash = (await trainer.call("POST", "/api/trainings", training({ startsAt: hours(25), endsAt: hours(27) }))).json().id;
    expect((await apply(soldier, clash)).json().error).toContain("เวลาชนกับ");
    await trainer.call("POST", `/api/trainings/${gated}/cancel`, { reason: "เลื่อนออกไป" });
    expect((await trainer.call("POST", `/api/trainings/${clash}/cancel`, { reason: "เลื่อนออกไป" })).statusCode).toBe(200);
    expect(field("สถานะ")).toContain("ยกเลิก");
  });

  it("ปุ่มใน Discord: เปิดใบสมัคร ส่งใบสมัคร และถอนตัว", async () => {
    const id = (await trainer.call("POST", "/api/trainings", training({ title: "รุ่น Discord", startsAt: hours(72), endsAt: hours(73) }))).json().id;
    const modal = (await click(3, `train:apply:${id}`, third.discordId)).json();
    expect(modal).toMatchObject({ type: 9, data: { custom_id: `train:form:${id}`, title: "ใบสมัครเลื่อนยศ" } });

    expect((await click(5, `train:form:${id}`, third.discordId, form("สั้น"))).json()).toEqual({ type: 5, data: { flags: 64 } });
    expect(await reply()).toContain("ใบสมัครไม่ครบ");
    await click(5, `train:form:${id}`, third.discordId, form(answer.reason));
    expect(await reply()).toContain("ส่งใบสมัครแล้ว");
    expect((await detail(trainer, id)).roster).toMatchObject([{ userId: third.id, source: "bot" }]);
    expect(field("สมัครแล้ว")).toContain("1/2");

    await click(3, `train:withdraw:${id}`, third.discordId);
    expect(await reply()).toContain("ถอนตัว");
    expect(field("สมัครแล้ว")).toContain("0/2");
    await click(3, `train:withdraw:${id}`, "999999999999999999");
    expect(await reply()).toContain("ยังไม่ได้ลงทะเบียน");
    expect((await click(3, "other:thing", third.discordId)).statusCode).toBe(400);
  });

  it("ครูคุมฝึกเข้า/ออก อัปเดตข้อความเดิม และ Discord ล่มแล้วส่งตามทีหลังได้", async () => {
    expect((await soldier.call("POST", `/api/trainings/${first}/trainer`, { join: true })).statusCode).toBe(403);
    expect((await chief.call("POST", `/api/trainings/${first}/trainer`, { join: true })).statusCode).toBe(200);
    expect(field("ครูคุมฝึก")).toContain("user3");
    discordDown = true;
    expect((await chief.call("POST", `/api/trainings/${first}/trainer`, { join: false })).statusCode).toBe(200);
    expect((await trainer.call("POST", `/api/trainings/${first}/trainer`, { join: false })).statusCode).toBe(409); // คนสุดท้าย
    const [pending] = await db.query("SELECT discord_dirty, discord_attempts, discord_lock_until FROM trainings WHERE id=$1", [first]);
    expect(pending).toMatchObject({ discord_dirty: true, discord_attempts: 1, discord_lock_until: null });
    discordDown = false;
    await createTrainingBoard(db, { botToken: "bot-token", channelId: CHANNEL, baseUrl: config.BASE_URL }).runDue();
    const [done] = await db.query("SELECT discord_dirty FROM trainings WHERE id=$1", [first]);
    expect(done!.discord_dirty).toBe(false);
    expect(field("ครูคุมฝึก")).not.toContain("user3");
  });

  it("เช็กชื่อ ถอนคนไม่มา แนบรูปไม่เกิน 3 แล้วปิดการฝึก", async () => {
    const mine = await appOf(first, soldier);
    const absent = await appOf(first, other);
    expect((await mark(trainer, mine, "present")).statusCode).toBe(409); // ยังไม่ถึงเวลา
    expect((await trainer.call("POST", `/api/trainings/${first}/close`, {})).statusCode).toBe(409);
    await start(first);
    expect((await apply(third, first)).statusCode).toBe(409);
    expect((await soldier.call("POST", `/api/trainings/${first}/withdraw`)).statusCode).toBe(409);
    expect((await mark(soldier, mine, "present")).statusCode).toBe(403);
    expect((await trainer.call("POST", `/api/trainings/${first}/close`, {})).json().error).toContain("เช็กชื่อไม่ครบ");
    expect((await mark(trainer, mine, "present")).statusCode).toBe(200);
    expect((await mark(trainer, absent, "absent")).statusCode).toBe(200);
    expect(field("สมัครแล้ว")).toContain("1/2");
    expect((await soldier.call("GET", "/api/me")).json().student).toBeNull(); // เช็กชื่อแล้วป้ายหาย
    expect((await trainer.call("POST", `/api/trainings/${first}/close`, {})).json().error).toContain("รูป");

    expect((await soldier.upload(`/api/trainings/${first}/images`, image)).statusCode).toBe(403);
    expect((await trainer.upload(`/api/trainings/${first}/images`, Buffer.from("not an image"))).statusCode).toBe(400);
    for (let i = 0; i < 3; i++) expect((await trainer.upload(`/api/trainings/${first}/images`, image)).statusCode).toBe(200);
    expect((await trainer.upload(`/api/trainings/${first}/images`, image)).statusCode).toBe(400);
    const [photo] = (await detail(trainer, first)).training.images;
    expect((await board.call("GET", `/api/trainings/images/${photo}`)).headers["content-type"]).toBe("image/webp");
    expect((await soldier.call("GET", `/api/trainings/images/${photo}`)).statusCode).toBe(404);

    expect((await trainer.call("POST", `/api/trainings/${first}/close`, { note: "เรียบร้อย" })).statusCode).toBe(200);
    expect(alerts.at(-1)!.title).toContain("รอตรวจ");
    expect(field("สถานะ")).toContain("รอตรวจ");
    expect(messages().at(-1)!.body.components[0].components[0].disabled).toBe(true);
    expect((await mark(trainer, mine, "absent")).statusCode).toBe(409);
    expect((await trainer.call("DELETE", `/api/trainings/images/${photo}`)).statusCode).toBe(409);
  });

  it("ตรวจการฝึก: 800+ ให้คะแนนพร้อมเหตุผล ได้ครั้งเดียว แล้วเลื่อนยศอัตโนมัติ", async () => {
    const mine = await appOf(first, soldier);
    const absent = await appOf(first, other);
    const review = (u: User, body: object) =>
      u.call("POST", `/api/trainings/${first}/review`, { approve: true, passedIds: [mine], points: 120, reason: "ฝึกครบ", ...body });
    expect((await chief.call("GET", "/api/trainings/review")).statusCode).toBe(403);
    expect((await review(chief, {})).statusCode).toBe(403);
    expect((await review(board, { reason: "" })).statusCode).toBe(400);
    expect((await review(board, { points: 501 })).statusCode).toBe(400);
    expect((await review(board, { passedIds: [absent] })).statusCode).toBe(400);
    expect((await review(board, { passedIds: [] })).statusCode).toBe(400);
    expect((await board.call("GET", "/api/trainings/review")).json().items).toMatchObject([{ id: first, blocked: null, roster: [{ id: mine }] }]);

    const done = await review(board, {});
    expect(done.json()).toMatchObject({ passed: 1, promoted: [expect.stringContaining("สิบตรีกองประจำการ")], errors: [], notified: true });
    expect(memberships.get("5")!.roleIds).toContain("20");
    expect((await review(board, {})).statusCode).toBe(409);
    expect(await db.query("SELECT amount, source FROM point_entries WHERE user_id=$1", [soldier.id])).toEqual([{ amount: 120, source: "training" }]);
    expect((await soldier.call("GET", "/api/trainings/mine")).json().items.find((t: any) => t.id === first)).toMatchObject({
      result: "passed",
      awarded: 120,
      status: "approved",
      reviewNote: "ฝึกครบ",
    });
    expect(alerts.map((a) => a.title).slice(-2)).toEqual([expect.stringContaining("ผ่าน"), expect.stringContaining("เลื่อนยศ")]);
    expect(field("สถานะ")).toContain("ผ่านการตรวจ");
  });

  it("ผู้คุมฝึกตรวจรอบตัวเองไม่ได้ และไม่ผ่านทั้งรอบไม่มีคะแนน", async () => {
    const id = (await board.call("POST", "/api/trainings", training({ title: "รุ่นบอร์ด", startsAt: hours(96), endsAt: hours(97), trainerIds: [board.id] }))).json().id;
    expect((await apply(other, id)).statusCode).toBe(200);
    await start(id);
    expect((await mark(board, await appOf(id, other), "present")).statusCode).toBe(200);
    await board.upload(`/api/trainings/${id}/images`, image);
    expect((await board.call("POST", `/api/trainings/${id}/close`, {})).statusCode).toBe(200);
    const body = { approve: false, points: 0, reason: "หลักฐานไม่ชัด" };
    expect((await board.call("POST", `/api/trainings/${id}/review`, body)).statusCode).toBe(403);
    expect((await owner.call("POST", `/api/trainings/${id}/review`, body)).statusCode).toBe(200);
    expect(await db.query("SELECT 1 FROM point_entries WHERE user_id=$1", [other.id])).toEqual([]);
    expect((await other.call("GET", "/api/trainings/mine")).json().items.find((t: any) => t.id === id)).toMatchObject({ result: "failed", status: "rejected" });
  });

  it("สมาชิกถูกระงับสมัครไม่ได้ และการกระทำลง Log", async () => {
    await db.query("UPDATE users SET status='suspended' WHERE id=$1", [third.id]);
    expect((await third.call("GET", "/api/trainings")).statusCode).toBe(403);
    const actions = (await db.query<{ action: string }>("SELECT DISTINCT action FROM audit_logs")).map((r) => r.action);
    for (const action of ["course.create", "training.create", "training.close", "training.approve", "training.reject", "training.pass", "training.cancel"])
      expect(actions).toContain(action);
  });
});
