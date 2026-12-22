/** บัญชีเงินในเกม และจับรางวัลประจำสัปดาห์ */
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import type { OpenCloud } from "../src/server/services/openCloud.js";
import { seed } from "../src/server/services/permissions.js";
import { renderBoard, renderResult } from "../src/server/services/prizeBoard.js";
import { currentRound, drawDue, enter, MAX_RIGHTS, myEntries, nextDraw, winnersOf } from "../src/server/services/prizes.js";
import { robloxApi } from "../src/server/services/roblox.js";

const OWNER = "100000000000000001";
const GUILD = "900000000000000009";
const SECRET = "game-link-secret-for-tests-0123456789";
const keys = generateKeyPairSync("ed25519");
const config: Config = {
  NODE_ENV: "test", PORT: 0, BASE_URL: "http://localhost:5173", DATABASE_URL: "", DISCORD_CLIENT_ID: "777", DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER, DISCORD_BOT_TOKEN: "", DISCORD_LOG_CHANNEL_ID: "", DISCORD_GUILD_ID: GUILD, DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: keys.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"),
  CRON_SECRET: "cron-secret", GAME_LINK_SECRET: SECRET, ROBLOX_API_KEY: "", ROBLOX_UNIVERSE_ID: "555", DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718", ROBLOX_GROUP_API_KEY: "",
};
const group: GroupApi = {
  listRoles: async () => [], getMembership: async () => null, listMemberships: async () => [],
  assignRole: vi.fn(async () => {}), unassignRole: vi.fn(async () => {}),
};
const saves: Record<string, object> = { "11": { Money: 1500, Rank: "พลทหาร", Team: "ทหารราบ" }, "22": { Money: 10 }, "33": { Money: 0 } };
const names: Record<string, string> = { Alpha: "11", Bravo: "22", Charlie: "33", Ghost: "99" };
const publish = vi.fn(async () => {});

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let sid: { soldier: string; bare: string };
const A = { robloxId: "11", username: "Alpha", discordId: "100000000000000002" };

const bank = (payload: object, key = SECRET) =>
  app.inject({ method: "POST", url: "/api/game-link/bank", payload: { universeId: "555", ...payload }, headers: { authorization: `Bearer ${key}` } });
const move = (amount: number, over: object = {}) => ({ id: randomUUID(), from: "11", fromName: "Alpha", to: "22", toName: "Bravo", amount, ...over });
const joined = (id: string, at: Date) =>
  db.query("INSERT INTO game_feed (event_id,seq,kind,job_id,actor_id,actor_name,occurred_at) VALUES ($1,0,'join','job',$2,'x',$3)", [randomUUID(), id, at]);

beforeAll(async () => {
  db = await openDb("");
  await migrate(db);
  await seed(db);
  app = await buildApp({
    db, config, groupApi: group,
    roblox: { ...robloxApi("", "555"), findUser: async (n: string) => (names[n] ? { id: names[n]!, name: n, displayName: n } : null) },
    cloud: { readEntry: async (id: string) => saves[id] ?? null, publish } as unknown as OpenCloud,
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const soldier = await upsertMember(db, { id: A.discordId, name: "soldier", avatar: null }, OWNER);
  const bare = await upsertMember(db, { id: "100000000000000003", name: "bare", avatar: null }, OWNER);
  await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'11','Alpha','A')", [soldier]);
  sid = { soldier: await createSession(db, soldier), bare: await createSession(db, bare) };
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe("โอนเงินในเกม", () => {
  it("ต้องมีกุญแจและเป็นเกมของเรา", async () => {
    expect((await bank({}, "wrong")).statusCode).toBe(401);
    expect((await bank({ universeId: "1" })).statusCode).toBe(403);
  });

  it("โอนครั้งเดียวแม้ส่งซ้ำ และผู้รับได้เงินจนกว่าจะยืนยัน", async () => {
    const t = move(200);
    const first = (await bank({ online: ["11"], transfers: [t] })).json();
    expect(first.transfers).toEqual([{ id: t.id, ok: true }]);
    expect(first.drawsAt).toBeGreaterThan(Date.now() / 1000);
    expect(publish).toHaveBeenCalledWith("Bank", { users: ["22"] });
    await bank({ transfers: [t] });
    const got = (await bank({ online: ["22"], history: "22" })).json();
    expect(got.credits).toMatchObject([{ robloxId: "22", amount: 200, kind: "transfer", note: "Alpha" }]);
    expect(got.history).toMatchObject([{ kind: "in", who: "Alpha", done: false }]);
    // ยังไม่ยืนยัน: ส่งให้อีก (เกมกันซ้ำด้วย id)
    expect((await bank({ online: ["22"] })).json().credits).toHaveLength(1);
    expect((await bank({ online: ["22"], paid: [got.credits[0].id] })).json().credits).toEqual([]);
  });

  it("ปฏิเสธจำนวนผิด โอนให้ตัวเอง และเกินเพดานต่อวัน คำตอบเดิมเสมอ", async () => {
    const bad = [move(5), move(100_001), move(-50), move(50, { to: "11" })];
    const r = (await bank({ transfers: bad })).json().transfers;
    expect(r.map((x: { ok: boolean }) => x.ok)).toEqual([false, false, false, false]);
    expect((await bank({ transfers: bad })).json().transfers).toEqual(r);
    const big = [move(100_000), move(100_000), move(100_000)];
    expect((await bank({ transfers: big })).json().transfers.map((x: { ok: boolean }) => x.ok)).toEqual([true, true, false]);
  });

  it("เว็บแสดงยอดและรายการของตัวเอง", async () => {
    const mine = (await app.inject({ method: "GET", url: "/api/bank", cookies: { sid: sid.soldier } })).json();
    expect(mine.account).toMatchObject({ username: "Alpha", money: 1500, rank: "พลทหาร", waiting: 0 });
    expect(mine.history).toHaveLength(3);
    expect(mine.live).toBe(true);
    expect((await app.inject({ method: "GET", url: "/api/bank", cookies: { sid: sid.bare } })).json().account).toBeNull();
    expect((await app.inject({ method: "GET", url: "/api/bank" })).statusCode).toBe(401);
  });
});

/** กดปุ่มหรือส่งหน้าต่างใน Discord แล้วคืนคำตอบทันทีกับข้อความที่บอทแก้ตามมา */
async function press(discordId: string, custom_id: string, value?: string) {
  const payload = JSON.stringify({
    type: value === undefined ? 3 : 5, id: randomUUID(), token: "tok", application_id: "777", guild_id: GUILD,
    member: { user: { id: discordId, username: "u" }, roles: [] },
    data: { custom_id, ...(value !== undefined && { components: [{ type: 1, components: [{ type: 4, custom_id: "value", value }] }] }) },
  });
  const ts = String(Math.floor(Date.now() / 1000));
  let body: any;
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    body = JSON.parse(String(init?.body));
    return new Response("{}");
  });
  const res = await app.inject({
    method: "POST", url: "/api/discord/interactions", payload,
    headers: { "content-type": "application/json", "x-signature-timestamp": ts, "x-signature-ed25519": sign(null, Buffer.from(ts + payload), keys.privateKey).toString("hex") },
  });
  const now = res.json();
  if (now.type !== 9) await vi.waitFor(() => expect(body).toBeDefined());
  spy.mockRestore();
  return { type: now.type, now, body, text: JSON.stringify(body ?? "") };
}

describe("ปุ่มใน Discord", () => {
  const NEW = "200000000000000001";
  it("คนที่ผูกเว็บแล้วเลือกเลขได้ทันที", async () => {
    const open = await press(A.discordId, "prize:open");
    expect(open.type).toBe(5);
    expect(open.now.data.flags).toBe(64);
    expect(open.text).toContain("Alpha");
    const id = open.body.components[0].components[0].custom_id;
    const pick = await press(A.discordId, id);
    expect(pick.type).toBe(6);
    expect(pick.text).toContain(id.slice(-6));
    expect((await press(A.discordId, "prize:random")).text).toContain("ใช้สิทธิ์ครบ");
  });

  it("คนที่ยังไม่ผูกพิมพ์ชื่อในเกมได้ แต่ใช้ชื่อคนอื่นไม่ได้", async () => {
    expect((await press(NEW, "prize:open")).text).toContain("prize:name");
    expect((await press(NEW, "prize:name")).now.type).toBe(9);
    expect((await press(NEW, "prize:setname", "Alpha")).text).toContain("ผูกกับสมาชิกคนอื่น");
    expect((await press(NEW, "prize:setname", "Ghost")).text).toContain("ยังไม่เคยเข้าแมพ");
    expect((await press(NEW, "prize:setname", "Nobody")).text).toContain("ไม่พบผู้ใช้");
    expect((await press(NEW, "prize:setname", "Bravo")).text).toContain("บันทึกชื่อแล้ว");
    expect((await press(NEW, "prize:setnumber", "012345")).text).toContain("012345");
    expect((await press(NEW, "prize:setname", "Charlie")).text).toContain("บันทึกชื่อแล้ว");
    expect((await press(NEW, "prize:random")).text).toContain("ในชื่อ Bravo ไปแล้ว");
  });

  it("เช็กยอดได้ทั้งของตัวเองและพิมพ์ชื่อ", async () => {
    expect((await press(A.discordId, "prize:check")).now.data.components[0].components[0].required).toBe(false);
    expect((await press(A.discordId, "prize:checkname", "")).text).toContain("฿1,500");
    expect((await press(A.discordId, "prize:checkname", "Bravo")).text).toContain("฿10");
  });
});

describe("จับรางวัล", () => {
  it("งวดคือวันอาทิตย์ 20:00 น. เวลาไทย", () => {
    expect(nextDraw(Date.parse("2026-12-22T05:00:00Z")).toISOString()).toBe("2026-12-27T13:00:00.000Z");
    expect(nextDraw(Date.parse("2026-12-27T12:59:59Z")).toISOString()).toBe("2026-12-27T13:00:00.000Z");
    expect(nextDraw(Date.parse("2026-12-27T13:00:00Z")).toISOString()).toBe("2027-01-03T13:00:00.000Z");
  });

  it("เข้าเล่นแต่ละวันได้สิทธิ์เพิ่มจนเต็มเพดาน และเลขซ้ำไม่ได้", async () => {
    const round = await currentRound(db);
    const at = new Date(round.startsAt).getTime();
    for (let d = 0; d < 9; d++) await joined("11", new Date(at + d * 86_400_000 + 1000));
    expect((await myEntries(db, round, "11")).rights).toBe(MAX_RIGHTS);
    await expect(enter(db, A, "012345")).rejects.toThrow("มีคนเลือกแล้ว");
    const web = await app.inject({ method: "POST", url: "/api/prizes/enter", payload: { number: "777777" }, cookies: { sid: sid.soldier }, headers: { origin: config.BASE_URL } });
    expect(web.json()).toEqual({ number: "777777", left: 3 });
    await expect(enter(db, A, "12")).rejects.toThrow("6 หลัก");
    await expect(enter(db, A, undefined, new Date(round.drawsAt).getTime() - 60_000)).rejects.toThrow("ปิดรับ");
  });

  it("จับครั้งเดียว คนละไม่เกินหนึ่งรางวัล เงินรอเข้าครบ และเปิดงวดใหม่", async () => {
    for (let i = 0; i < 20; i++) await enter(db, { robloxId: String(1000 + i), username: `P${i}`, discordId: null });
    const round = await currentRound(db);
    expect(await drawDue(db)).toBeNull();
    const at = new Date(round.drawsAt).getTime() + 1000;
    const out = await Promise.all([drawDue(db, at), drawDue(db, at)]);
    expect(out.filter(Boolean)).toEqual([round.id]);
    const winners = await winnersOf(db, round.id);
    expect(winners.map((w) => w.tier)).toEqual([1, 2, 2, 3, 3, 3, 4, 4, 4, 4, 4]);
    expect(new Set(winners.map((w) => w.robloxId)).size).toBe(11);
    const [sum] = await db.query("SELECT count(*)::int AS n, sum(amount)::int AS total FROM bank_credits WHERE kind='prize'");
    expect(sum).toEqual({ n: 11, total: 145_000 });
    const next = await currentRound(db);
    expect(new Date(next.drawsAt).getTime() - new Date(round.drawsAt).getTime()).toBe(7 * 86_400_000);
    const view = (await app.inject({ method: "GET", url: "/api/prizes", cookies: { sid: sid.soldier } })).json();
    expect(view.past[0].winners).toHaveLength(11);
    expect(JSON.stringify(view.past)).not.toContain("discord");
  });

  it("ไม่มีคนร่วม: เลื่อนไปสัปดาห์ถัดไป", async () => {
    const round = await currentRound(db);
    expect(await drawDue(db, new Date(round.drawsAt).getTime())).toBeNull();
    const again = await currentRound(db);
    expect(again.id).toBe(round.id);
    expect(new Date(again.drawsAt) > new Date(round.drawsAt)).toBe(true);
  });

  it("แผงและประกาศผลไม่มีช่องทางจ่ายเงิน และแท็กเฉพาะผู้ได้รางวัล", async () => {
    const board = renderBoard({ drawsAt: new Date() }, { entries: 1, players: 1 }, "https://x.test");
    expect(board.components[0]!.components).toHaveLength(3);
    const result = renderResult({ drawsAt: new Date() }, { entries: 1, players: 1 }, [{ tier: 1, amount: 50_000, number: "000001", username: "a_b", robloxId: "1", discordId: "9" }]);
    expect(result.allowed_mentions).toEqual({ parse: [], users: ["9"] });
  });

  it("ตัวตั้งเวลาต้องมีกุญแจ", async () => {
    expect((await app.inject({ method: "GET", url: "/api/cron/draw" })).statusCode).toBe(401);
    expect((await app.inject({ method: "GET", url: "/api/cron/draw", headers: { authorization: "Bearer cron-secret" } })).json()).toEqual({ ok: true });
  });
});
