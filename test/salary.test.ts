/** กองทุน เงินเดือน ใบเสร็จ และระบบตรวจการเงิน */
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import type { OpenCloud } from "../src/server/services/openCloud.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";
import { hashPassword } from "../src/server/services/robloxLogin.js";

const OWNER = "100000000000000001", SECRET = "game-link-secret-for-tests-0123456789", PIN = "482913";
const config: Config = {
  NODE_ENV: "test", PORT: 0, BASE_URL: "http://localhost:5173", DATABASE_URL: "", DISCORD_CLIENT_ID: "777", DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER, DISCORD_BOT_TOKEN: "", DISCORD_LOG_CHANNEL_ID: "", DISCORD_GUILD_ID: "900000000000000009", DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "00".repeat(32), CRON_SECRET: "cron-secret", GAME_LINK_SECRET: SECRET, ROBLOX_API_KEY: "", ROBLOX_UNIVERSE_ID: "555", DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718", ROBLOX_GROUP_API_KEY: "",
};
const group: GroupApi = { listRoles: async () => [], getMembership: async () => null, listMemberships: async () => [], assignRole: vi.fn(async () => {}), unassignRole: vi.fn(async () => {}) };
type Who = "owner" | "rin" | "chief" | "deputy" | "soldier" | "other";
const RID: Record<Who, string> = { owner: "1", rin: "2", chief: "3", deputy: "4", soldier: "11", other: "22" };
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const ids = {} as Record<Who, number>, sid = {} as Record<Who, string>;
const dms: [string, string][] = [];

const call = (who: Who, method: "GET" | "POST", url: string, payload?: object) =>
  app.inject({ method, url, cookies: { sid: sid[who] }, payload, headers: { origin: config.BASE_URL } });
const pay = (who: Who, body: object) => call(who, "POST", "/api/treasury/pay", { requestId: randomUUID(), pin: PIN, ...body });
const fund = async (who: Who) => (await db.query<{ b: number }>("SELECT balance::float8 AS b FROM fund_accounts WHERE user_id=$1", [ids[who]]))[0]?.b ?? 0;
const main = async () => (await db.query<{ balance: number; blocked: string | null }>("SELECT balance::float8 AS balance, blocked FROM treasury"))[0]!;
const bank = (transfers: object[]) => app.inject({ method: "POST", url: "/api/game-link/bank", payload: { universeId: "555", transfers }, headers: { authorization: `Bearer ${SECRET}` } });
const move = (from: Who, to: Who, amount: number) => ({ id: randomUUID(), from: RID[from], fromName: from, to: RID[to], toName: to, amount });
const frozen = async (who: Who) => (await db.query("SELECT 1 FROM bank_freezes WHERE roblox_id=$1", [RID[who]])).length > 0;

beforeAll(async () => {
  db = await openDb("");
  await migrate(db);
  await seed(db);
  const image = await sharp({ create: { width: 30, height: 40, channels: 3, background: "#456" } }).webp().toBuffer();
  app = await buildApp({
    db, config, groupApi: group, roblox: robloxApi("", "555"),
    cloud: { readEntry: async () => null, publish: async () => {} } as unknown as OpenCloud,
    cardSources: { avatar: async () => image, member: async () => null, dm: async (id: string, text: string) => void dms.push([id, text]), attachment: async () => image },
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const hash = await hashPassword(PIN);
  let n = 1;
  for (const who of Object.keys(RID) as Who[]) {
    ids[who] = await upsertMember(db, { id: `10000000000000000${n++}`, name: who, avatar: null }, OWNER);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,$3)", [ids[who], RID[who], who]);
    await db.query("INSERT INTO id_card_pins (user_id,hash) VALUES ($1,$2)", [ids[who], hash]);
    sid[who] = await createSession(db, ids[who]);
  }
  await db.query("UPDATE users SET status='active'");
  const [role] = await db.query<{ id: number }>("INSERT INTO roles (name,level) VALUES ('ผบ.สส. ทดสอบ',800) RETURNING id");
  await db.query("INSERT INTO user_roles (user_id,role_id) VALUES ($1,$3),($2,$3)", [ids.chief, ids.deputy, role!.id]);
  await db.query("INSERT INTO user_roles (user_id,role_id) SELECT $1,id FROM roles WHERE key='board'", [ids.rin]);
  await db.query("UPDATE treasury SET payee_id=$1, next_at=now() + interval '1 hour'", [ids.rin]);
});
afterAll(async () => {
  await app.close();
  await db.close();
});

const makeCard = (who: Who) =>
  db.query(
    `INSERT INTO id_cards (user_id,kind,number,first_name,last_name,birth_date,gender,blood,province,member_since,photo,ready_at,expires_at)
     VALUES ($1,'main',$2,'ก','ข','1997-12-05','ชาย','O','ชุมพร',now(),'\\x00',now() - interval '1 minute',now() + interval '1 year')`,
    [ids[who], `91000000000${RID[who].padStart(2, "0")}`],
  );

describe("งบประจำสัปดาห์", () => {
  it("ยังไม่ถึงเวลาไม่ออก ถึงแล้วออกครั้งเดียวแม้ถูกเรียกพร้อมกัน", async () => {
    await call("rin", "GET", "/api/treasury");
    expect(await fund("rin")).toBe(0);
    await db.query("UPDATE treasury SET next_at='2026-12-24 00:00+07'");
    await db.query("UPDATE treasury SET next_at=date_trunc('hour', now())");
    const cron = () => app.inject({ method: "GET", url: "/api/cron/salary", headers: { authorization: "Bearer cron-secret" } });
    await Promise.all([cron(), cron(), call("rin", "GET", "/api/treasury")]);
    expect(await fund("rin")).toBe(10_000_000);
    expect((await main()).balance).toBe(61_000_000);
    expect(dms.some(([id, t]) => id === "100000000000000002" && t.includes("10,000,000"))).toBe(true);
    expect((await app.inject({ method: "GET", url: "/api/cron/salary" })).statusCode).toBe(401);
  });
  it("ผู้รับถูกอายัดหรือเงินไม่พอ: เงินไม่หาย และออกเองเมื่อแก้แล้ว", async () => {
    await db.query("INSERT INTO bank_freezes (roblox_id,reason) VALUES ('2','ทดสอบ')");
    await db.query("UPDATE treasury SET next_at=next_at - interval '7 days'");
    await db.query("UPDATE fund_entries SET period=period - 30 WHERE kind='weekly'");
    const page = (await call("rin", "GET", "/api/treasury")).json();
    expect(page.treasury.blocked).toContain("โดนอายัด");
    expect(await fund("rin")).toBe(10_000_000);
    await db.query("DELETE FROM bank_freezes");
    await db.query("UPDATE treasury SET balance=5");
    await call("rin", "GET", "/api/treasury");
    expect((await main()).blocked).toContain("ไม่พอ");
    const body = { requestId: randomUUID(), amount: 61_000_000, reason: "เติมงบไตรมาส", pin: PIN };
    expect((await call("chief", "POST", "/api/treasury/topup", body)).statusCode).toBe(403);
    expect((await call("rin", "POST", "/api/treasury/topup", body)).statusCode).toBe(403);
    const ok = await call("owner", "POST", "/api/treasury/topup", body);
    expect(ok.json().receipts[0].receipt).toMatch(/^RTA-\d{4}-\d{6}$/);
    await call("owner", "POST", "/api/treasury/topup", body); // กดซ้ำ
    expect((await main()).balance).toBe(51_000_005);
    expect(await fund("rin")).toBe(20_000_000);
    expect((await call("owner", "POST", "/api/treasury/topup", { ...body, requestId: randomUUID(), amount: -900_000_000 })).statusCode).toBe(409);
  });
});

describe("โอนกองทุน", () => {
  it("คนทั่วไปเข้าไม่ได้ รหัสผิดไม่ได้ ข้อมูลไม่ครบไม่ได้", async () => {
    expect((await call("soldier", "GET", "/api/treasury")).statusCode).toBe(403);
    const base = { kind: "fund", to: [ids.chief], amount: 40_000, category: "จัดสรรงบเงินเดือน", reason: "งบเดือนนี้" };
    expect((await pay("soldier", base)).statusCode).toBe(403);
    expect((await pay("rin", { ...base, pin: "111111" })).statusCode).toBe(403);
    expect((await pay("rin", { ...base, category: "x" })).statusCode).toBe(400);
    expect((await pay("rin", { ...base, amount: 60_000 })).statusCode).toBe(400);
    expect((await pay("rin", { ...base, to: [ids.rin] })).statusCode).toBe(400);
    expect((await pay("rin", { ...base, to: [ids.soldier] })).statusCode).toBe(409);
    expect((await pay("rin", base)).statusCode).toBe(200);
    expect(await fund("chief")).toBe(40_000);
  });
  it("ยอดใหญ่ต้องมีเลขหนังสือและคนที่สอง ไม่อนุมัติแล้วเงินคืน", async () => {
    const big = { kind: "fund", to: [ids.chief], amount: 3_000_000, category: "จัดสรรงบเงินเดือน", reason: "จัดสรรงบเงินเดือนกำลังพลทุกกรมประจำสัปดาห์ที่สี่ของเดือนธันวาคม" };
    expect((await pay("rin", big)).statusCode).toBe(400);
    const before = await fund("rin");
    const [one] = (await pay("rin", { ...big, document: "กท 1/2569" })).json().receipts;
    expect(one.status).toBe("waiting");
    expect(await fund("rin")).toBe(before - 3_000_000);
    expect(await fund("chief")).toBe(40_000);
    const decide = (who: Who, id: number, ok: boolean) => call(who, "POST", `/api/treasury/entries/${id}/decide`, { ok, note: "ตรวจเอกสารแล้วเรียบร้อย" });
    expect((await decide("rin", one.id, true)).statusCode).toBe(403);
    expect((await decide("chief", one.id, true)).statusCode).toBe(403);
    expect((await decide("deputy", one.id, false)).statusCode).toBe(200);
    expect(await fund("rin")).toBe(before);
    const [two] = (await pay("rin", { ...big, document: "กท 2/2569" })).json().receipts;
    const both = await Promise.all([decide("deputy", two.id, true), decide("owner", two.id, true)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await fund("chief")).toBe(3_040_000);
  });
  it("ส่งพร้อมกันเกินยอดไม่ได้ และคำขอเดิมไม่หักซ้ำ", async () => {
    await db.query("INSERT INTO fund_accounts VALUES ($1,50000) ON CONFLICT (user_id) DO UPDATE SET balance=50000", [ids.deputy]);
    const base = { kind: "fund", to: [ids.owner], amount: 30_000, category: "คืนเงินกองทุน", reason: "คืนเงินเหลือ" };
    const out = await Promise.all([pay("deputy", base), pay("deputy", base)]);
    expect(out.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const requestId = randomUUID();
    const twice = await Promise.all([pay("deputy", { ...base, amount: 100, requestId }), pay("deputy", { ...base, amount: 100, requestId })]);
    expect(twice[0]!.json().receipts[0].receipt).toBe(twice[1]!.json().receipts[0].receipt);
    expect(await fund("deputy")).toBe(19_900);
  });
});

describe("เงินเดือน", () => {
  it("ไม่มีบัตรไม่ได้ ติ๊กถูกมากขึ้นได้มากขึ้น งวดละครั้ง เข้าคิวกระเป๋าในเกม", async () => {
    expect((await pay("chief", { kind: "salary", to: [ids.soldier] })).json().error).toContain("เงื่อนไข");
    await makeCard("soldier");
    const first = (await call("soldier", "GET", "/api/salary/me")).json().me;
    expect(first.percent).toBeGreaterThan(0);
    await db.query("INSERT INTO point_entries (user_id,epoch,amount,reason) VALUES ($1,0,25,'ฝึก')", [ids.soldier]);
    await db.query("INSERT INTO game_feed (event_id,seq,kind,job_id,actor_id,actor_name,occurred_at) VALUES ($1,0,'join','job','11','soldier',now())", [randomUUID()]);
    const me = (await call("soldier", "GET", "/api/salary/me")).json().me;
    expect(me.percent).toBe(first.percent + 20);
    const before = await fund("chief");
    const res = await pay("chief", { kind: "salary", to: [ids.soldier] });
    expect(res.json().receipts[0].amount).toBe(me.amount);
    expect(await fund("chief")).toBe(before - me.amount);
    expect(await db.query("SELECT amount, kind FROM bank_credits WHERE roblox_id='11'")).toEqual([{ amount: me.amount, kind: "salary" }]);
    expect((await pay("rin", { kind: "salary", to: [ids.soldier] })).json().error).toContain("งวดนี้แล้ว");
    expect((await call("soldier", "GET", "/api/salary/me")).json().slips).toHaveLength(1);
    expect((await call("soldier", "GET", "/api/bank")).json().history[0].kind).toBe("salary");
  });
  it("คนรับโดนอายัด: ขึ้นข้อความและเงินไม่ถูกหัก", async () => {
    await makeCard("other");
    await db.query("INSERT INTO bank_freezes (roblox_id,reason) VALUES ('22','ทดสอบ')");
    const before = await fund("chief");
    for (const body of [{ kind: "salary" }, { kind: "bonus", amount: 100, category: "เงินช่วยเหลือ", reason: "ช่วยเหลือ" }])
      expect((await pay("chief", { ...body, to: [ids.other] })).json().error).toContain("คนรับเงินไม่ได้เพราะโดนอายัด");
    expect(await fund("chief")).toBe(before);
    await db.query("DELETE FROM bank_freezes");
  });
  it("เงินช่วยเหลือมีเพดานต่อคนต่อวัน", async () => {
    const body = { kind: "bonus", to: [ids.other], amount: 60_000, category: "เงินช่วยเหลือ", reason: "ช่วยเหลือกำลังพลที่ประสบเหตุในแมพ" };
    expect((await pay("chief", body)).statusCode).toBe(200);
    expect((await pay("chief", body)).statusCode).toBe(409);
  });
});

describe("ตรวจการเงิน", () => {
  it("โอนถี่ถูกเตือน ถี่มากถูกอายัด ชี้แจงแล้วคนลำดับสูงกว่าถอนได้", async () => {
    await bank(Array.from({ length: 10 }, () => move("soldier", "owner", 10)));
    expect(await frozen("soldier")).toBe(false);
    let [alert] = (await call("soldier", "GET", "/api/salary/me")).json().alerts;
    expect(alert.rule).toBe("โอนถี่ผิดปกติ");
    await bank(Array.from({ length: 10 }, () => move("soldier", "owner", 10)));
    expect(await frozen("soldier")).toBe(true);
    expect((await bank([move("soldier", "owner", 10)])).json().transfers[0].ok).toBe(false);
    [alert] = (await call("soldier", "GET", "/api/salary/me")).json().alerts;
    expect((await call("other", "POST", `/api/salary/alerts/${alert.id}/explain`, { text: "ไม่ใช่บัญชีของฉันแต่ขอชี้แจงแทน" })).statusCode).toBe(409);
    expect((await call("soldier", "POST", `/api/salary/alerts/${alert.id}/explain`, { text: "ทยอยคืนเงินที่ยืมเพื่อนมาหลายรอบ" })).statusCode).toBe(200);
    const body = { clear: true, note: "ตรวจแล้วมีเหตุผลสมควร" };
    expect((await call("soldier", "POST", `/api/moneywatch/${alert.id}/decide`, body)).statusCode).toBe(403);
    expect((await call("chief", "POST", `/api/moneywatch/${alert.id}/decide`, body)).statusCode).toBe(200);
    expect(await frozen("soldier")).toBe(false);
  });
  it("หลายบัญชีโอนรวมเข้าคนเดียวถูกอายัด แต่เจ้าของถูกเตือนเท่านั้น และ 800 ปลดตัวเองไม่ได้", async () => {
    await db.query("DELETE FROM bank_transfers");
    const many = (to: Who) => Array.from({ length: 6 }, (_, i) => ({ id: randomUUID(), from: `90${i}`, fromName: `alt${i}`, to: RID[to], toName: to, amount: 100_000 }));
    await bank(many("chief"));
    expect(await frozen("chief")).toBe(true);
    const id = (await call("chief", "GET", "/api/moneywatch")).json().alerts.find((x: { name: string }) => x.name === "chief").id;
    const body = { clear: true, note: "ขอปลดอายัดให้ตัวเอง" };
    expect((await call("chief", "POST", `/api/moneywatch/${id}/decide`, body)).statusCode).toBe(403);
    expect((await call("deputy", "POST", `/api/moneywatch/${id}/decide`, body)).statusCode).toBe(403);
    expect((await call("rin", "POST", `/api/moneywatch/${id}/decide`, body)).statusCode).toBe(200);
    await db.query("DELETE FROM bank_transfers");
    await bank(many("owner"));
    expect(await frozen("owner")).toBe(false);
  });
  it("เจ้าของตั้งงบ ผู้รับ และอัตราได้ คนอื่นไม่ได้", async () => {
    const body = { weekly: 12_000_000, payeeId: ids.chief, rates: { private: 7000 }, pin: PIN };
    expect((await call("rin", "POST", "/api/treasury/settings", body)).statusCode).toBe(403);
    expect((await call("owner", "POST", "/api/treasury/settings", { ...body, payeeId: ids.soldier })).statusCode).toBe(409);
    expect((await call("owner", "POST", "/api/treasury/settings", body)).statusCode).toBe(200);
    expect((await call("chief", "GET", "/api/treasury")).json().treasury).toMatchObject({ weekly: 12_000_000, payeeId: ids.chief });
    expect((await call("soldier", "GET", "/api/salary/me")).json().me.rate).toBe(7000);
  });
});
