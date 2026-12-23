/** ภารกิจอัตโนมัติ ผู้ช่วยตรวจการ และศาลทหาร */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import type { OpenCloud } from "../src/server/services/openCloud.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";
import { missionsOf, STAGES } from "../src/server/services/courtRules.js";
import { maskMoney, renderCourt, renderFinance } from "../src/server/services/dutyBoards.js";

const OWNER = "100000000000000001", SECRET = "game-link-secret-for-tests-0123456789";
const config: Config = {
  NODE_ENV: "test", PORT: 0, BASE_URL: "http://localhost:5173", DATABASE_URL: "", DISCORD_CLIENT_ID: "777", DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER, DISCORD_BOT_TOKEN: "", DISCORD_LOG_CHANNEL_ID: "", DISCORD_GUILD_ID: "900000000000000009", DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "00".repeat(32), CRON_SECRET: "cron-secret", GAME_LINK_SECRET: SECRET, ROBLOX_API_KEY: "", ROBLOX_UNIVERSE_ID: "555", DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718", ROBLOX_GROUP_API_KEY: "",
};
const group: GroupApi = { listRoles: async () => [], getMembership: async () => null, listMemberships: async () => [], assignRole: vi.fn(async () => {}), unassignRole: vi.fn(async () => {}) };
type Who = "owner" | "rin" | "chief" | "deputy" | "soldier" | "other" | "helper";
const RID: Record<Who, string> = { owner: "1", rin: "2", chief: "3", deputy: "4", soldier: "11", other: "22", helper: "33" };
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
const ids = {} as Record<Who, number>, sid = {} as Record<Who, string>;
const dms: [string, string][] = [];

// คนละที่อยู่ทุกครั้ง ชุดทดสอบกดถี่กว่าคนจริงมาก
let ip = 0;
const call = (who: Who, method: "GET" | "POST", url: string, payload?: object) =>
  app.inject({ method, url, remoteAddress: `10.0.${(ip = ip + 1) >> 8}.${ip & 255}`, cookies: { sid: sid[who] }, payload, headers: { origin: config.BASE_URL } });
const jobs: Promise<unknown>[] = [];
const settled = async () => { while (jobs.length) await jobs.shift(); };
const feed = async (items: object[], online?: object[]) => {
  const res = await app.inject({
    method: "POST", url: "/api/game-link/events", headers: { authorization: `Bearer ${SECRET}` },
    payload: { id: randomUUID(), sentAt: Math.floor(Date.now() / 1000), universeId: "555", placeId: "1", jobId: "job-abcdef", type: "feed", data: { items, ...(online && { online }) } },
  });
  expect(res.statusCode).toBeLessThan(300);
  await settled();
};
const man = (who: Who, team: string) => ({ id: RID[who], name: who, team });
const ago = (s: number) => Math.floor(Date.now() / 1000) - s;
const kill = (by: Who, target: Who, same = false) => ({ kind: "kill", at: ago(1), actor: man(by, "ทหารบก"), target: man(target, same ? "ทหารบก" : "ประชาชน") });
const casesOf = (who: Who) => db.query<{ id: number; offence: string; stage: string; outcome: string | null; penalty: number }>("SELECT id, offence, stage, outcome, penalty FROM cases WHERE user_id=$1 ORDER BY id", [ids[who]]);
const act = (who: Who, id: number, step: string, extra: object = {}) => {
  const [stage, choice] = step.split(":");
  return call(who, "POST", `/api/court/cases/${id}/act`, { stage, choice, text: "ข้อความประกอบที่ยาวพอสำหรับทุกขั้นตอน", ...extra });
};
const go = async (who: Who, id: number, step: string, extra: object = {}) => {
  const r = await act(who, id, step, extra);
  expect(r.statusCode, `${who} ${step} ${r.body}`).toBe(200);
};
const deny = async (who: Who, id: number, step: string, code = 403) => expect((await act(who, id, step)).statusCode, `${who} ${step}`).toBe(code);
const stage = async (id: number) => (await db.query<{ stage: string }>("SELECT stage FROM cases WHERE id=$1", [id]))[0]!.stage;
const conduct = async (who: Who) => (await db.query<{ n: number }>("SELECT COALESCE(sum(amount),0)::int AS n FROM conduct_entries WHERE user_id=$1", [ids[who]]))[0]!.n;
const tick = async () => {
  expect((await app.inject({ method: "GET", url: "/api/cron", headers: { authorization: "Bearer cron-secret" } })).statusCode).toBe(200);
  await settled();
};
const lapse = async (id: number) => {
  await db.query("UPDATE cases SET due_at=now() - interval '1 minute' WHERE id=$1", [id]);
  await tick();
};
const wipe = () => db.query("TRUNCATE cases, case_events, case_refs, game_feed, conduct_entries RESTART IDENTITY CASCADE");
const complain = async (who: Who, target: Who, offence = "insult") => (await call(who, "POST", "/api/court/complaints", { userId: ids[target], offence, text: "คนนี้พูดจาไม่เหมาะสมกับประชาชนที่ค่ายตอนสองทุ่ม" })).json().id as number;

beforeAll(async () => {
  db = await openDb("");
  await migrate(db);
  await seed(db);
  app = await buildApp({
    db, config, groupApi: group, roblox: robloxApi("", "555"), background: (t) => void jobs.push(t.catch((e) => { throw e; })),
    cloud: { readEntry: async () => null, publish: async () => {} } as unknown as OpenCloud,
    cardSources: { avatar: async () => Buffer.alloc(0), member: async () => null, dm: async (id: string, text: string) => void dms.push([id, text]), attachment: async () => Buffer.alloc(0) },
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  let n = 1;
  for (const who of Object.keys(RID) as Who[]) {
    ids[who] = await upsertMember(db, { id: `10000000000000000${n++}`, name: who, avatar: null }, OWNER);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,$3)", [ids[who], RID[who], who]);
    sid[who] = await createSession(db, ids[who]);
  }
  await db.query("UPDATE users SET status='active'");
  const [role] = await db.query<{ id: number }>("INSERT INTO roles (name,level) VALUES ('ผบ.สส. ทดสอบ',800) RETURNING id");
  await db.query("INSERT INTO user_roles (user_id,role_id) VALUES ($1,$3),($2,$3)", [ids.chief, ids.deputy, role!.id]);
  await db.query("INSERT INTO user_roles (user_id,role_id) SELECT $1,id FROM roles WHERE key='board'", [ids.rin]);
  await db.query("UPDATE treasury SET payee_id=$1, next_at=now() + interval '1 hour'", [ids.rin]);
  await db.query("UPDATE court_state SET started_at=now() - interval '1 day'");
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe("ภารกิจ", () => {
  it("ทุกวันมี 3 ข้อไม่ซ้ำกัน และสัปดาห์เริ่มวันจันทร์", () => {
    for (let d = 0; d < 400; d++) {
      const m = missionsOf(new Date(Date.UTC(2026, 11, 1 + d)).toISOString().slice(0, 10));
      expect(new Set(m.daily.map((x) => x.code)).size).toBe(3);
      expect(new Date(m.week).getUTCDay()).toBe(1);
    }
    expect(missionsOf("2026-12-23").week).toBe("2026-12-21");
    expect(missionsOf("2026-12-27").week).toBe("2026-12-21");
  });
  it("นับเวลาจากเกม แจ้งคำสั่งครั้งเดียว ช่วงที่หายไปนานไม่นับ", async () => {
    const online = [man("soldier", "ทหารบก"), man("other", "ทหารบก"), man("helper", "ทหารบก"), man("deputy", "ประชาชน")];
    await feed([], online);
    await db.query("UPDATE duty_days SET seen_at=now() - interval '60 seconds'");
    await feed([], online);
    const row = async (w: Who) => (await db.query<{ seconds: number; unit_secs: number; squad_secs: number }>("SELECT * FROM duty_days WHERE user_id=$1", [ids[w]]))[0]!;
    expect((await row("soldier")).seconds).toBeGreaterThanOrEqual(59);
    expect((await row("soldier")).squad_secs).toBeGreaterThanOrEqual(59);
    expect((await row("deputy")).seconds).toBeGreaterThanOrEqual(59);
    expect((await row("deputy")).unit_secs).toBe(0);
    const before = (await row("soldier")).seconds;
    await db.query("UPDATE duty_days SET seen_at=now() - interval '20 minutes'");
    await feed([], online);
    expect((await row("soldier")).seconds).toBe(before);
    expect(await db.query("SELECT 1 FROM player_notices WHERE user_id=$1 AND text LIKE 'คำสั่งวันนี้%'", [ids.soldier])).toHaveLength(1);
  });
  it("ครบแล้วได้คะแนนครั้งเดียว", async () => {
    await db.query("UPDATE duty_days SET seconds=20000, unit_secs=20000, squad_secs=20000, evening_secs=20000 WHERE user_id=$1", [ids.soldier]);
    await Promise.all([call("soldier", "GET", "/api/missions"), call("soldier", "GET", "/api/missions")]);
    const r = (await call("soldier", "POST", "/api/missions/report")).json();
    expect(r.daily.every((m: { done: boolean }) => m.done)).toBe(true);
    await call("soldier", "POST", "/api/missions/report");
    const rows = await db.query<{ source_ref: string }>("SELECT source_ref FROM point_entries WHERE user_id=$1 AND source='mission'", [ids.soldier]);
    expect(rows.filter((x) => !x.source_ref.startsWith("mission:w"))).toHaveLength(3);
    expect(r.top[0].name).toBe("soldier");
    expect((await call("other", "GET", "/api/missions")).json().daily[0].done).toBe(false);
  });
});

describe("ผู้ช่วยตรวจการ", () => {
  it("จับทุกกติกา ไม่เปิดคดีซ้ำ ไม่เกิน 2 คดีต่อวัน และยกเว้นเจ้าของ", async () => {
    await feed([kill("soldier", "other", true)]);
    expect(await casesOf("soldier")).toHaveLength(0);
    await feed([kill("soldier", "other", true)]);
    expect((await casesOf("soldier")).map((c) => c.offence)).toEqual(["friendly"]);
    expect(dms.some(([, t]) => t.includes("หมายเรียก"))).toBe(true);
    await feed([kill("soldier", "other", true)]);
    expect(await casesOf("soldier")).toHaveLength(1);
    await feed([kill("soldier", "other")]);
    expect((await casesOf("soldier")).map((c) => c.offence)).toEqual(["friendly", "hunt"]);
    await feed(Array.from({ length: 12 }, () => kill("soldier", "helper")));
    expect(await casesOf("soldier")).toHaveLength(2);
    await feed(Array.from({ length: 12 }, () => kill("owner", "helper", true)));
    expect(await casesOf("owner")).toHaveLength(0);
    await wipe();
    const cuff = { kind: "arrest", at: ago(1), actor: man("other", "สห."), target: man("helper", "ประชาชน") };
    await feed([cuff, cuff, cuff]);
    expect((await casesOf("other")).map((c) => c.offence)).toEqual(["rearrest"]);
    await feed([{ kind: "leave", at: ago(0), actor: man("helper", "ประชาชน") }]);
    expect((await casesOf("helper")).map((c) => c.offence)).toEqual(["escape"]);
    await wipe();
    await feed([cuff, { kind: "release", at: ago(1), actor: man("other", "สห."), target: man("helper", "ประชาชน") }, { kind: "leave", at: ago(0), actor: man("helper", "ประชาชน") }]);
    expect(await casesOf("helper")).toHaveLength(0);
    await feed(Array.from({ length: 10 }, (_, i) => kill("deputy", (["soldier", "other", "helper"] as const)[i % 3]!)).map((k, i) => (i < 9 ? k : { ...k, target: { id: "99", name: "x" } })));
    expect((await casesOf("deputy")).map((c) => c.offence)).toContain("spree");
  });
  it("พักการตรวจได้เฉพาะ 900 ขึ้นไป", async () => {
    await wipe();
    expect((await call("chief", "POST", "/api/court/pause", { hours: 2 })).statusCode).toBe(403);
    expect((await call("rin", "POST", "/api/court/pause", { hours: 2 })).statusCode).toBe(200);
    await feed([kill("soldier", "other", true), kill("soldier", "other", true)]);
    expect(await casesOf("soldier")).toHaveLength(0);
    await call("rin", "POST", "/api/court/pause", { hours: 0 });
  });
  it("งานค้างและเรื่องเงินที่ยืนยันแล้วกลายเป็นคดีครั้งเดียว", async () => {
    await wipe();
    const [x] = await db.query<{ id: number }>("INSERT INTO assignments (title,detail,audience,points,due_at,created_by) VALUES ('ลาดตระเวน','','ทดสอบ',5,now() - interval '1 hour',$1) RETURNING id", [ids.chief]);
    await db.query("INSERT INTO assignment_members (assignment_id,user_id) VALUES ($1,$2)", [x!.id, ids.soldier]);
    await db.query("UPDATE court_state SET swept_at='epoch'");
    await tick();
    await db.query("UPDATE court_state SET swept_at='epoch'");
    await tick();
    expect((await casesOf("soldier")).map((c) => c.offence)).toEqual(["neglect"]);
    expect(await db.query("SELECT 1 FROM case_events WHERE title='ระบบแนบเหตุเพิ่ม'")).toHaveLength(0);
    await db.query("UPDATE assignments SET cancelled_at=now()");
  });
});

describe("คดี", () => {
  it("รับสารภาพ: ปิดคดีและลดโทษครึ่งหนึ่ง คนอื่นกดแทนไม่ได้", async () => {
    await wipe();
    await feed([kill("soldier", "other", true), kill("soldier", "other", true)]);
    const id = (await casesOf("soldier"))[0]!.id;
    await deny("other", id, "summons:ack", 404);
    await deny("chief", id, "summons:ack");
    await go("soldier", id, "summons:ack");
    await deny("soldier", id, "summons:ack", 409);
    await go("soldier", id, "plea:confess");
    expect((await casesOf("soldier"))[0]).toMatchObject({ stage: "closed", outcome: "guilty", penalty: 5 });
    expect(await conduct("soldier")).toBe(5);
    const mine = (await call("soldier", "GET", `/api/points/${ids.soldier}`)).json();
    expect(JSON.stringify(mine)).toContain('"hasImage":false');
    const [e] = await db.query<{ id: number }>("SELECT id FROM conduct_entries");
    expect((await call("soldier", "GET", `/api/conduct/entries/${e!.id}/image`)).statusCode).toBe(404);
    // เหตุเดิมที่ตัดสินไปแล้วไม่ถูกนับอีก
    await feed([kill("soldier", "other", true)]);
    expect(await casesOf("soldier")).toHaveLength(1);
  });

  it("เดินครบทุกขั้นจากคำร้องทุกข์ถึงศาลสูงสุด พร้อมแยกหน้าที่", async () => {
    await wipe();
    const id = await complain("other", "soldier");
    expect((await call("other", "POST", "/api/court/complaints", { userId: ids.soldier, offence: "abuse", text: "ร้องซ้ำอีกครั้งเพื่อทดสอบว่าระบบต้องไม่รับเรื่องนี้" })).statusCode).toBe(409);
    expect((await call("other", "POST", "/api/court/complaints", { userId: ids.owner, offence: "abuse", text: "ร้องเจ้าของเพื่อทดสอบว่าระบบต้องไม่รับเรื่องนี้" })).statusCode).toBe(409);
    expect((await call("soldier", "GET", `/api/court/cases/${id}`)).statusCode).toBe(404);
    expect((await call("soldier", "GET", "/api/court")).json().cases).toHaveLength(0);
    expect((await call("soldier", "GET", "/api/court/desk")).statusCode).toBe(403);
    await go("chief", id, "screen:take");
    await go("soldier", id, "summons:ack");
    await go("soldier", id, "plea:deny");
    expect((await act("soldier", id, "statement:give", { text: "สั้น" })).statusCode).toBe(400);
    await go("soldier", id, "statement:give");
    expect((await act("soldier", id, "counsel:pick", { userId: ids.other })).statusCode).toBe(409);
    await go("soldier", id, "counsel:pick", { userId: ids.helper });
    await deny("soldier", id, "counselok:accept");
    await go("helper", id, "counselok:accept");
    await deny("helper", id, "investigate:forward");
    await go("chief", id, "investigate:forward");
    await deny("chief", id, "prosecute:charge");
    dms.length = 0;
    await go("deputy", id, "prosecute:charge");
    expect(dms.some(([to, t]) => to === OWNER && t.includes("มีคดีขึ้นศาล"))).toBe(true);
    await deny("deputy", id, "accept:accept");
    await go("rin", id, "accept:accept");
    const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
    expect((await act("rin", id, "schedule:set", { at: at(1) })).statusCode).toBe(400);
    expect((await act("rin", id, "schedule:set", { at: at(60), roomId: "123" })).statusCode).toBe(400);
    await go("rin", id, "schedule:set", { at: at(60) });
    await go("soldier", id, "confirm:postpone");
    await go("rin", id, "schedule:set", { at: at(120) });
    await deny("soldier", id, "confirm:postpone");
    await go("soldier", id, "confirm:ok");
    await deny("rin", id, "opening:open", 409);
    expect((await call("helper", "GET", "/api/court")).json().upcoming).toHaveLength(1);
    await db.query("UPDATE cases SET hearing_at=now() + interval '10 minutes'");
    dms.length = 0;
    await tick();
    await tick();
    expect(dms.filter(([, t]) => t.includes("ภายใน 1 ชั่วโมง")).length).toBeGreaterThanOrEqual(4);
    expect(dms.filter(([to, t]) => to === "100000000000000005" && t.includes("ภายใน 1 ชั่วโมง"))).toHaveLength(1);
    await go("rin", id, "opening:open");
    await deny("rin", id, "checkin:absent", 409); // ยังไม่เลยเวลานัด
    await go("soldier", id, "checkin:here");
    await go("rin", id, "charge:read");
    await go("soldier", id, "courtplea:deny");
    await deny("chief", id, "prosecution:done");
    await go("deputy", id, "prosecution:done");
    await go("helper", id, "defence:done");
    await deny("rin", id, "closing:skip", 409); // คนที่มาศาลต้องได้พูดก่อน
    await go("soldier", id, "closing:done");
    await go("rin", id, "deliberate:done", { text: "บันทึกลับของตุลาการ" });
    expect((await act("rin", id, "verdict:guilty")).statusCode).toBe(400);
    await go("rin", id, "verdict:guilty", { penalty: 15 });
    expect(await conduct("soldier")).toBe(0);
    await go("soldier", id, "appeal:appeal");
    await deny("rin", id, "supreme:uphold");
    await go("owner", id, "supreme:change", { penalty: 8 });
    expect(await conduct("soldier")).toBe(8);
    const seen = (await call("soldier", "GET", `/api/court/cases/${id}`)).json();
    // ครบทุกขั้น ยกเว้นสองขั้นที่ผู้ถูกกล่าวหาไม่เห็น: ใครร้อง และบันทึกปรึกษาคดี
    expect(new Set(seen.events.map((e: { stage: string }) => e.stage)).size).toBe(STAGES.length - 2);
    expect(JSON.stringify(seen)).not.toContain("บันทึกลับ");
    expect(JSON.stringify(seen.events)).not.toContain('"other"');
    expect((await call("chief", "GET", `/api/court/cases/${id}`)).body).toContain("บันทึกลับ");
  });

  it("ไม่มีใครตัดสินคดีตัวเอง และคนระดับเท่ากันตัดสินกันไม่ได้", async () => {
    await wipe();
    const a = await complain("other", "chief", "abuse");
    await deny("deputy", a, "screen:take", 404);
    await deny("chief", a, "screen:take", 404);
    await go("rin", a, "screen:refuse");
    expect((await call("chief", "GET", "/api/court")).json().cases).toHaveLength(0);
    const b = await complain("chief", "soldier");
    await deny("chief", b, "screen:take", 404);
    expect((await call("chief", "GET", "/api/court/desk")).json().cases.map((c: { id: number }) => c.id)).not.toContain(b);
  });

  it("เงียบหมายเรียก: ตัดสินลับหลัง พ้นอุทธรณ์แล้วจึงหัก เจ้าหน้าที่เงียบ: คดีตกไป", async () => {
    await wipe();
    await feed([kill("soldier", "other", true), kill("soldier", "other", true)]);
    const id = (await casesOf("soldier"))[0]!.id;
    await lapse(id);
    expect(await stage(id)).toBe("appeal");
    expect(await conduct("soldier")).toBe(0);
    await lapse(id);
    expect(await stage(id)).toBe("closed");
    expect(await conduct("soldier")).toBe(10);
    await wipe();
    const c = await complain("other", "soldier");
    await go("chief", c, "screen:take");
    await go("soldier", c, "summons:ack");
    await go("soldier", c, "plea:deny");
    for (const next of ["counsel", "investigate", "prosecute", "closed"]) {
      await lapse(c);
      expect(await stage(c)).toBe(next);
    }
    expect((await casesOf("soldier"))[0]!.outcome).toBe("dismissed");
    expect(await conduct("soldier")).toBe(0);
  });

  it("รอการลงโทษ: ผิดซ้ำภายใน 30 วัน โทษเดิมถูกนำมาบวก", async () => {
    await wipe();
    await db.query("INSERT INTO cases (user_id,offence,source,stage,plea) VALUES ($1,'insult','complaint','verdict','deny')", [ids.soldier]);
    const id = (await casesOf("soldier"))[0]!.id;
    await go("rin", id, "verdict:probation", { penalty: 7 });
    await go("soldier", id, "appeal:accept");
    expect(await conduct("soldier")).toBe(0);
    await feed([kill("soldier", "other", true), kill("soldier", "other", true)]);
    const next = (await casesOf("soldier"))[1]!.id;
    await go("soldier", next, "summons:ack");
    await go("soldier", next, "plea:confess");
    expect(await conduct("soldier")).toBe(12);
  });
});

describe("ห้อง Discord", () => {
  it("ปิดบังยอดและชื่อ มีปุ่มพาไปเว็บ", async () => {
    expect([maskMoney(71_000_000), maskMoney(5_250), maskMoney(900), maskMoney(0)]).toEqual(["71,xxx,xxx", "5,xxx", "9xx", "0"]);
    await db.query("INSERT INTO cases (user_id,offence,source,stage,hearing_at,room_id,room_name) VALUES ($1,'insult','complaint','opening',now() + interval '1 day','555','ศาล')", [ids.soldier]);
    const [money, court] = await Promise.all([renderFinance(db, "https://x.test"), renderCourt(db, "https://x.test")]);
    const text = JSON.stringify([money, court]);
    expect(text).toContain("71,xxx,xxx");
    expect(text).toContain("<#555>");
    expect(text).toContain("so•••");
    expect(text).not.toContain("soldier");
    expect(text).toContain("https://x.test/?page=salary");
    for (const m of [money, court]) for (const e of m.embeds as { fields?: { value: string }[] }[]) for (const f of e.fields ?? []) expect(f.value.length).toBeLessThan(1024);
  });
});
