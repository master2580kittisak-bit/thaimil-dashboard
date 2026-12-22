/** บัตรประจำตัว: ขั้นตอน เวลา รหัสล็อก การปิดเลข สิทธิ์ตรวจ เกม และ Discord */
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import sharp from "sharp";
import { encode } from "uqr";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import { renderCardBoard } from "../src/server/services/cardBoard.js";
import { thaiDate } from "../src/server/bot/cardButtons.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import { makeNumber, validNumber } from "../src/server/services/idCards.js";
import type { OpenCloud } from "../src/server/services/openCloud.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";

const OWNER = "100000000000000001", SOLDIER = "100000000000000002", OTHER = "100000000000000003", GUILD = "900000000000000009";
const SECRET = "game-link-secret-for-tests-0123456789";
const keys = generateKeyPairSync("ed25519");
const config: Config = {
  NODE_ENV: "test", PORT: 0, BASE_URL: "http://localhost:5173", DATABASE_URL: "", DISCORD_CLIENT_ID: "777", DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER, DISCORD_BOT_TOKEN: "", DISCORD_LOG_CHANNEL_ID: "", DISCORD_GUILD_ID: GUILD, DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: keys.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex"),
  CRON_SECRET: "cron-secret", GAME_LINK_SECRET: SECRET, ROBLOX_API_KEY: "", ROBLOX_UNIVERSE_ID: "555", DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718", ROBLOX_GROUP_API_KEY: "",
};
const group: GroupApi = { listRoles: async () => [], getMembership: async () => null, listMemberships: async () => [], assignRole: vi.fn(async () => {}), unassignRole: vi.fn(async () => {}) };
const publish = vi.fn(async () => {});
const PIN = "482913";
const DATA = { firstName: "สยาม", lastName: "กล้าหาญ", birthDate: "1997-12-05", gender: "ชาย", blood: "O", province: "ชุมพร" };

type Who = "owner" | "soldier" | "other" | "chief" | "deputy";
let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let image: Buffer;
let inGuild = true;
const dms: [string, string][] = [];
const files: Record<string, Buffer> = {};
let ids: Record<Who, number>;
let sid: Record<Who, string>;

const call = (who: keyof typeof sid, method: "GET" | "POST" | "PUT", url: string, payload?: object | Buffer) =>
  app.inject({ method, url, cookies: { sid: sid[who] }, payload, headers: { origin: config.BASE_URL, ...(Buffer.isBuffer(payload) && { "content-type": "image/png" }) } });
const game = (payload: object, key = SECRET) =>
  app.inject({ method: "POST", url: "/api/game-link/idcard", payload: { universeId: "555", ...payload }, headers: { authorization: `Bearer ${key}` } });
const finish = () => db.query("UPDATE id_cards SET ready_at=now() - interval '1 second' WHERE ready_at > now()");
const numberOf = async (kind: string) => (await db.query<{ number: string }>("SELECT number FROM id_cards WHERE user_id=$1 AND kind=$2", [ids.soldier, kind]))[0]!.number;

beforeAll(async () => {
  db = await openDb("");
  await migrate(db);
  await seed(db);
  image = await sharp({ create: { width: 300, height: 400, channels: 3, background: "#456" } }).png().toBuffer();
  app = await buildApp({
    db, config, groupApi: group,
    roblox: { ...robloxApi("", "555"), findUser: async (n: string) => ({ Alpha: { id: "11", name: n, displayName: n }, Bravo: { id: "22", name: n, displayName: n } })[n] ?? null },
    cloud: { readEntry: async () => null, publish } as unknown as OpenCloud,
    cardSources: { avatar: async () => image, member: async () => (inGuild ? { joinedAt: "2025-01-02T00:00:00Z", avatar: image } : null), dm: async (id: string, text: string) => void dms.push([id, text]), attachment: async (url: string) => files[url]! },
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const make = (id: string, name: string) => upsertMember(db, { id, name, avatar: null }, OWNER);
  ids = { owner: await make(OWNER, "owner"), soldier: await make(SOLDIER, "soldier"), other: await make(OTHER, "other"), chief: await make("100000000000000004", "chief"), deputy: await make("100000000000000005", "deputy") };
  await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'11','Alpha','A'), ($2,'22','Bravo','B')", [ids.soldier, ids.other]);
  await db.query("UPDATE users SET status='active'");
  const [role] = await db.query<{ id: number }>("INSERT INTO roles (name,level) VALUES ('ผบ.สส. ทดสอบ',800) RETURNING id");
  await db.query("INSERT INTO user_roles (user_id,role_id) VALUES ($1,$3),($2,$3)", [ids.chief, ids.deputy, role!.id]);
  await db.query("INSERT INTO game_feed (event_id,seq,kind,job_id,actor_id,actor_name,occurred_at) VALUES ($1,0,'join','job','99','x',now())", [randomUUID()]);
  sid = { owner: await createSession(db, ids.owner), soldier: await createSession(db, ids.soldier), other: await createSession(db, ids.other), chief: await createSession(db, ids.chief), deputy: await createSession(db, ids.deputy) };
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe("เลขบัตร", () => {
  it("13 หลัก ตรวจพิมพ์ผิดได้ และไม่ผ่านสูตรเลขบัตรประชาชนจริง", () => {
    for (let i = 0; i < 200; i++) {
      const n = makeNumber(i % 2 ? "main" : "discord");
      expect(n).toMatch(/^9[12]\d{11}$/);
      expect(validNumber(n)).toBe(true);
      const sum = [...n.slice(0, 12)].reduce((s, d, k) => s + Number(d) * (13 - k), 0);
      expect(Number(n[12])).not.toBe((11 - (sum % 11)) % 10);
      expect(validNumber(n.slice(0, 12) + ((Number(n[12]) + 1) % 10))).toBe(false);
    }
  });
});

describe("ทำบัตรหลักบนเว็บ", () => {
  it("ต้องเข้าสู่ระบบ และข้ามขั้นตอนในแมพไม่ได้", async () => {
    expect((await app.inject({ method: "GET", url: "/api/idcards/me" })).statusCode).toBe(401);
    expect((await call("soldier", "PUT", "/api/idcards/photo", image)).statusCode).toBe(200);
    const r = await call("soldier", "POST", "/api/idcards/main", { ...DATA, pin: PIN });
    expect(r.statusCode).toBe(409);
    expect(r.json().error).toContain("ในแมพ");
  });

  it("เกมรายงานว่าอยู่ในแมพ ถึงจะผ่าน", async () => {
    await game({ online: ["11"] }); // ยังไม่กดเริ่มตรวจ: ไม่นับ
    await call("soldier", "POST", "/api/idcards/map-check");
    expect((await call("soldier", "GET", "/api/idcards/me")).json().checking).toBe(true);
    await game({ online: ["22"] });
    expect((await call("soldier", "GET", "/api/idcards/me")).json().checking).toBe(true);
    await game({ online: ["11"] });
    const me = (await call("soldier", "GET", "/api/idcards/me")).json();
    expect(me.steps.main.every((s: { ok: boolean }) => s.ok)).toBe(true);
  });

  it("ปฏิเสธข้อมูลผิดและรหัสเดาง่าย", async () => {
    for (const bad of [{ firstName: "<b>" }, { birthDate: "2000-02-31" }, { birthDate: "2999-01-01" }, { blood: "Z" }, { pin: "12" }, { pin: "123456" }, { pin: "777777" }])
      expect((await call("soldier", "POST", "/api/idcards/main", { ...DATA, pin: PIN, ...bad })).statusCode).toBe(400);
  });

  it("ส่งพร้อมกันสองครั้งได้บัตรใบเดียว รอครบเวลาก่อนใช้ได้", async () => {
    const both = await Promise.all([1, 2].map(() => call("soldier", "POST", "/api/idcards/main", { ...DATA, pin: PIN })));
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const me = await call("soldier", "GET", "/api/idcards/me");
    expect(me.json().main).toMatchObject({ status: "making", firstName: "สยาม", birthDate: "1997-12-05" });
    expect(new Date(me.json().main.readyAt).getTime() - me.json().now).toBeGreaterThan(4 * 60_000);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: PIN })).statusCode).toBe(404);
    await finish();
    publish.mockClear();
    expect((await call("soldier", "GET", "/api/idcards/me")).json().main.status).toBe("active");
    expect(publish).toHaveBeenCalledWith("IdCard", { users: ["11"] });
    expect(await db.query("SELECT 1 FROM audit_logs WHERE action='idcard.issue'")).toHaveLength(1);
  });

  it("เลขไม่หลุดออกมาทางไหนเลย นอกจากใส่รหัสถูก", async () => {
    const n = await numberOf("main");
    const card = (await call("soldier", "GET", "/api/idcards/me")).json().main;
    for (const r of [await call("soldier", "GET", "/api/idcards/me"), await call("owner", "GET", "/api/idcards"), await call("owner", "GET", `/api/idcards/${card.id}`), await call("owner", "GET", `/api/idcards?q=${n}`), await game({ online: ["11"] })])
      expect(r.body).not.toContain(n);
    expect(JSON.stringify(await db.query("SELECT detail FROM audit_logs"))).not.toContain(n);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: PIN })).json().number).toBe(n);
    expect((await call("owner", "POST", "/api/idcards/reveal", { kind: "main", pin: PIN })).statusCode).toBe(404);
  });

  it("ทำใหม่ทันทีไม่ได้", async () => {
    expect((await call("soldier", "POST", "/api/idcards/main", { ...DATA, pin: PIN })).statusCode).toBe(409);
  });
});

describe("บัตรดิสคอร์ด", () => {
  it("ต้องอยู่ในเซิร์ฟเวอร์จริงตอนกด และใช้รหัสเดิม", async () => {
    expect((await call("other", "POST", "/api/idcards/discord", { pin: PIN })).statusCode).toBe(409); // ไม่มีบัตรหลัก
    inGuild = false;
    expect((await call("soldier", "POST", "/api/idcards/discord", { pin: PIN })).statusCode).toBe(409);
    inGuild = true;
    await db.query("UPDATE users SET in_guild=true WHERE id=$1", [ids.soldier]);
    expect((await call("soldier", "POST", "/api/idcards/discord", { pin: "918273" })).statusCode).toBe(403);
    expect((await call("soldier", "POST", "/api/idcards/discord", { pin: PIN })).statusCode).toBe(200);
    await finish();
    expect((await call("soldier", "GET", "/api/idcards/me")).json().discord).toMatchObject({ status: "active", discordName: "soldier" });
    expect(await numberOf("discord")).toMatch(/^92/);
  });
});

describe("ตรวจบัตร", () => {
  it("เฉพาะ 400 ขึ้นไป ค้นด้วยเลข ชื่อ และชนิดได้ บันทึกคนเปิดดู", async () => {
    const n = await numberOf("main");
    expect((await call("other", "GET", "/api/idcards")).statusCode).toBe(403);
    const byNumber = (await call("owner", "GET", `/api/idcards?q=${n.slice(0, 5)}-${n.slice(5)}`)).json();
    expect(byNumber).toMatchObject({ byNumber: true, items: [{ firstName: "สยาม", roblox: "Alpha" }] });
    expect((await call("owner", "GET", "/api/idcards?q=9111111111111")).statusCode).toBe(400);
    expect((await call("owner", "GET", `/api/idcards?q=${encodeURIComponent("กล้าหาญ")}`)).json().items).toHaveLength(1);
    expect((await call("owner", "GET", "/api/idcards?q=%25")).json().items).toHaveLength(0);
    expect((await call("owner", "GET", "/api/idcards?q=alpha&kind=discord")).json().items).toHaveLength(1);
    const { id } = byNumber.items[0];
    expect((await call("other", "GET", `/api/idcards/${id}`)).statusCode).toBe(403);
    expect((await call("other", "GET", `/api/idcards/${id}/photo`)).statusCode).toBe(403);
    expect((await call("owner", "GET", `/api/idcards/${id}/photo`)).headers["content-type"]).toBe("image/webp");
    expect((await call("owner", "GET", `/api/idcards/${id}`)).statusCode).toBe(200);
    expect((await db.query("SELECT 1 FROM activity_events WHERE type='idcard.view'")).length).toBeGreaterThan(0);
  });
});

describe("แมพ", () => {
  it("ต้องมีกุญแจ คนไม่มีบัตรไม่อยู่ในคำตอบ เปิดเลขด้วยรหัสเจ้าของ", async () => {
    expect((await game({ online: [] }, "wrong")).statusCode).toBe(401);
    expect((await game({ universeId: "1" })).statusCode).toBe(403);
    const { cards } = (await game({ online: ["11", "22"] })).json();
    expect(cards["11"].main).toMatchObject({ status: "active", firstName: "สยาม", province: "ชุมพร" });
    expect(cards["22"]).toBeUndefined();
    expect((await game({ reveal: { user: "11", kind: "main", pin: PIN } })).json()).toEqual({ ok: true, number: await numberOf("main") });
    expect((await game({ reveal: { user: "22", kind: "main", pin: PIN } })).json().ok).toBe(false);
  });
});

async function press(discordId: string, custom_id: string, values?: Record<string, string>, flags = 0, raw: object = {}) {
  const payload = JSON.stringify({
    type: values ? 5 : 3, id: randomUUID(), token: "tok", application_id: "777", guild_id: GUILD, message: { flags },
    member: { user: { id: discordId, username: "u" }, roles: [] },
    data: { custom_id, ...(values && { components: Object.entries(values).map(([id, value]) => ({ type: 1, components: [{ type: 4, custom_id: id, value }] })) }) },
    ...raw,
  });
  const ts = String(Math.floor(Date.now() / 1000));
  let body: any, photo: unknown;
  const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const b = init?.body;
    photo = b instanceof FormData ? b.get("files[0]") : null;
    body = JSON.parse(String(b instanceof FormData ? b.get("payload_json") : b));
    return new Response("{}");
  });
  const res = await app.inject({
    method: "POST", url: "/api/discord/interactions", payload,
    headers: { "content-type": "application/json", "x-signature-timestamp": ts, "x-signature-ed25519": sign(null, Buffer.from(ts + payload), keys.privateKey).toString("hex") },
  });
  const now = res.json();
  if (now.type !== 9) await vi.waitFor(() => expect(body).toBeDefined());
  spy.mockRestore();
  return { type: now.type, now, body, photo, text: JSON.stringify(body ?? "") };
}

describe("Discord", () => {
  it("แผงมีปุ่มครบ และแปลงวันเกิด พ.ศ.", () => {
    const text = JSON.stringify(renderCardBoard({ main: 3, discord: 2 }, "https://x.test"));
    for (const id of ["idcard:main", "idcard:discord", "idcard:mine", "idcard:check", "page=idcard"]) expect(text).toContain(id);
    expect(thaiDate("5/12/2540")).toBe("1997-12-05");
    expect(thaiDate("05-12-1997")).toBe("1997-12-05");
    expect(() => thaiDate("abc")).toThrow();
  });

  it("ทำบัตรหลักครบทุกขั้นจากในดิส", async () => {
    const start = await press(OTHER, "idcard:main");
    expect(start.now).toMatchObject({ type: 5, data: { flags: 64 } });
    expect(start.text).toContain("idcard:map");
    expect((await press(OTHER, "idcard:map", undefined, 64)).type).toBe(6);
    await game({ online: ["22"] });
    expect((await press(OTHER, "idcard:map", undefined, 64)).text).toContain("idcard:mainform");
    const form = await press(OTHER, "idcard:mainform", undefined, 64);
    expect(form.now.data.components).toHaveLength(5);
    const fill = { first: "บราโว่", last: "ทดสอบ", birth: "1/1/2540", province: "ระยอง", pin: "605142" };
    expect((await press(OTHER, "idcard:maindo", { ...fill, birth: "31/2/2540" }, 64)).text).toContain("วันเกิดไม่ถูกต้อง");
    const sent = await press(OTHER, "idcard:maindo", fill, 64);
    expect(sent.text).toContain("กำลังทำบัตร");
    expect(sent.photo).toBeInstanceOf(Blob);
    await finish();
    const ready = await press(OTHER, "idcard:mine");
    expect(ready.text).toContain("ใช้งานได้");
    const [{ number }] = (await db.query<{ number: string }>("SELECT number FROM id_cards WHERE user_id=$1", [ids.other])) as [{ number: string }];
    expect(ready.text.replace(/ /g, "")).not.toContain(number);
    expect((await press(OTHER, "idcard:showdo", { pin: "605142" }, 64)).text.replace(/ /g, "")).toContain(number);
  });

  it("เช็กคนอื่นเห็นว่ามีบัตรไหม แต่ไม่เห็นเลข และคนนอกเว็บถูกพาไปสมัคร", async () => {
    const r = await press("300000000000000001", "idcard:checkdo", { name: "Alpha" });
    expect(r.text).toContain("สยาม กล้าหาญ");
    expect(r.text.replace(/ /g, "")).not.toContain(await numberOf("main"));
    expect((await press("300000000000000001", "idcard:mine")).text).toContain("สมัครสมาชิกบนเว็บ");
  });
});

describe("รหัสล็อกบัตร", () => {
  it("ยิงเดาพร้อมกันได้ไม่เกิน 5 ครั้ง แล้วล็อกแม้รหัสถูก", async () => {
    const codes = await Promise.all(Array.from({ length: 9 }, () => game({ reveal: { user: "11", kind: "main", pin: "111222" } })));
    expect(codes.filter((r) => r.json().reason === "รหัสล็อกบัตรไม่ถูกต้อง")).toHaveLength(5);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: PIN })).statusCode).toBe(429);
    await db.query("UPDATE id_card_pins SET locked_until=now() - interval '1 second' WHERE user_id=$1", [ids.soldier]);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: PIN })).statusCode).toBe(200);
  });

  it("เปลี่ยนด้วยรหัสเดิมเท่านั้น รหัสเก่าใช้ไม่ได้ทันที", async () => {
    expect((await call("soldier", "POST", "/api/idcards/pin", { next: "706152" })).statusCode).toBe(400);
    expect((await call("soldier", "POST", "/api/idcards/pin", { next: "706152", current: "111222" })).statusCode).toBe(403);
    expect((await call("soldier", "POST", "/api/idcards/pin", { next: "706152", current: PIN })).statusCode).toBe(200);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: PIN })).statusCode).toBe(403);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: "706152" })).statusCode).toBe(200);
  });
});

const cardId = async (kind: string) => (await db.query<{ id: number }>("SELECT id FROM id_cards WHERE user_id=$1 AND kind=$2", [ids.soldier, kind]))[0]!.id;
const lastRequest = async () => (await db.query<{ id: number; status: string }>("SELECT id, status FROM pin_requests ORDER BY id DESC LIMIT 1"))[0]!;

describe("หลังบ้านบัตร (800+)", () => {
  it("ต่ำกว่า 800 เข้าไม่ได้ และแตะคนระดับเดียวกันไม่ได้", async () => {
    const id = await cardId("main");
    for (const [m, u, b] of [["GET", "/api/carddesk"], ["GET", "/api/carddesk/requests"], ["GET", `/api/carddesk/members/${ids.soldier}`], ["POST", `/api/carddesk/cards/${id}/number`],
      ["POST", `/api/carddesk/cards/${id}/freeze`, { reason: "ทดสอบ" }], ["POST", `/api/carddesk/members/${ids.soldier}/bank/freeze`, { reason: "ทดสอบ" }]] as const)
      expect((await call("other", m, u, b)).statusCode).toBe(403);
    expect((await call("chief", "GET", `/api/carddesk/members/${ids.deputy}`)).statusCode).toBe(403);
    expect((await call("chief", "GET", `/api/carddesk/members/${ids.owner}`)).statusCode).toBe(403);
    expect((await call("chief", "GET", `/api/carddesk/members/${ids.chief}`)).statusCode).toBe(403);
  });

  it("ค้น ดูข้อมูล เปิดเลขได้และถูกบันทึก แต่ไม่มีรหัสหรือค่าแฮชหลุดมา", async () => {
    const n = await numberOf("main");
    expect((await call("chief", "GET", "/api/carddesk?q=alpha")).json()).toMatchObject([{ id: ids.soldier, cards: 2, bankFrozen: false }]);
    expect((await call("chief", "GET", `/api/carddesk?q=${n}`)).json()).toHaveLength(1);
    const d = await call("chief", "GET", `/api/carddesk/members/${ids.soldier}`);
    expect(d.json()).toMatchObject({ hasPin: true, bank: { waiting: 0, frozen: null } });
    expect(d.body).not.toContain(n);
    const [pin] = await db.query<{ hash: string }>("SELECT hash FROM id_card_pins WHERE user_id=$1", [ids.soldier]);
    const [qr] = await db.query<{ qr: string }>("SELECT qr FROM id_cards WHERE user_id=$1", [ids.soldier]);
    for (const hidden of [pin!.hash, qr!.qr]) expect(d.body).not.toContain(hidden);
    expect((await call("chief", "POST", `/api/carddesk/cards/${await cardId("main")}/number`)).json().number).toBe(n);
    expect(await db.query("SELECT 1 FROM audit_logs WHERE action='idcard.number' AND actor_id=$1", [ids.chief])).toHaveLength(1);
  });

  it("อายัดบัตร: ใช้ไม่ได้ทุกทาง แจ้งเจ้าของ แล้วถอนได้", async () => {
    const id = await cardId("main");
    dms.length = 0;
    expect((await call("chief", "POST", `/api/carddesk/cards/${id}/freeze`, { reason: "ตรวจสอบบัญชี" })).statusCode).toBe(200);
    expect((await call("chief", "POST", `/api/carddesk/cards/${id}/freeze`, { reason: "ตรวจสอบบัญชี" })).statusCode).toBe(409);
    const me = (await call("soldier", "GET", "/api/idcards/me")).json();
    expect(me.main).toMatchObject({ status: "frozen", freezeNote: "ตรวจสอบบัญชี" });
    expect(me.notices[0].detail).toBe("ตรวจสอบบัญชี");
    expect(dms[0]![0]).toBe(SOLDIER);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: "706152" })).statusCode).toBe(423);
    expect((await call("soldier", "POST", "/api/idcards/main", { ...DATA, pin: "706152" })).statusCode).not.toBe(200);
    const g = (await game({ online: ["11"] })).json().cards["11"];
    expect(g.main.status).toBe("frozen");
    expect(g.notice.text).toContain("อายัด");
    expect(JSON.stringify(g)).not.toContain("ตรวจสอบบัญชี"); // ข้อความที่คนพิมพ์ไม่เข้าเกม
    expect((await call("chief", "POST", `/api/carddesk/cards/${id}/unfreeze`)).statusCode).toBe(200);
    const after = (await call("soldier", "GET", "/api/idcards/me")).json();
    expect(after.main.status).toBe("active");
    await call("soldier", "POST", "/api/idcards/notices/read", { upTo: after.notices[0].id });
    expect((await call("soldier", "GET", "/api/idcards/me")).json().notices).toEqual([]);
    expect((await game({ online: ["11"] })).json().cards["11"].notice).toBeUndefined();
  });

  it("อายัดธนาคาร: โอนออกไม่ได้ เงินเข้าถูกพัก ถอนแล้วเข้าปกติ", async () => {
    const bank = (payload: object) => app.inject({ method: "POST", url: "/api/game-link/bank", payload: { universeId: "555", ...payload }, headers: { authorization: `Bearer ${SECRET}` } });
    const send = (from: string, to: string) => ({ transfers: [{ id: randomUUID(), from, fromName: "F", to, toName: "T", amount: 100 }], online: ["11"] });
    expect((await call("chief", "POST", `/api/carddesk/members/${ids.soldier}/bank/freeze`, { reason: "สอบสวน" })).statusCode).toBe(200);
    expect((await bank(send("11", "22"))).json().transfers[0]).toMatchObject({ ok: false, reason: expect.stringContaining("อายัด") });
    const held = (await bank(send("22", "11"))).json();
    expect(held.transfers[0].ok).toBe(true);
    expect(held.credits).toEqual([]);
    expect((await call("soldier", "GET", "/api/bank")).json().account).toMatchObject({ waiting: 100, frozen: { reason: "สอบสวน" } });
    expect((await call("chief", "POST", `/api/carddesk/members/${ids.soldier}/bank/unfreeze`)).statusCode).toBe(200);
    expect((await bank({ online: ["11"] })).json().credits).toMatchObject([{ amount: 100 }]);
  });
});

describe("คำร้องขอรหัสเปิดบัตร", () => {
  it("ครบทุกขั้น: ยื่น รับรองโดยคนอื่น เจ้าของอนุมัติ ยืนยันด้วยรหัสตัวเอง ได้รหัสชั่วคราวครั้งเดียว", async () => {
    const url = `/api/carddesk/members/${ids.soldier}/pin/request`;
    const body = { category: "สอบสวนการทุจริต", reason: "มีผู้แจ้งว่าบัญชีนี้โอนเงินผิดปกติ" };
    expect((await call("chief", "POST", url, { ...body, reason: "สั้นไป" })).statusCode).toBe(400);
    expect((await call("chief", "POST", url, body)).statusCode).toBe(409); // ผู้ยื่นยังไม่มีรหัสของตัวเอง
    await db.query("INSERT INTO id_card_pins (user_id,hash) SELECT $1, hash FROM id_card_pins WHERE user_id=$2", [ids.chief, ids.soldier]); // 706152
    const { id } = (await call("chief", "POST", url, body)).json();
    expect((await call("chief", "POST", url, body)).statusCode).toBe(409);
    expect((await call("chief", "POST", `/api/carddesk/requests/${id}/endorse`)).statusCode).toBe(403);
    expect((await call("chief", "POST", `/api/carddesk/requests/${id}/decide`, { ok: true })).statusCode).toBe(403);
    expect((await call("chief", "POST", `/api/carddesk/requests/${id}/open`, { pin: "706152" })).statusCode).toBe(409);
    dms.length = 0;
    expect((await call("deputy", "POST", `/api/carddesk/requests/${id}/endorse`)).statusCode).toBe(200);
    expect(dms.map((d) => d[0])).toEqual([OWNER]);
    expect((await call("deputy", "POST", `/api/carddesk/requests/${id}/decide`, { ok: true })).statusCode).toBe(403);
    expect((await call("owner", "POST", `/api/carddesk/requests/${id}/decide`, { ok: true })).statusCode).toBe(200);
    expect((await call("deputy", "POST", `/api/carddesk/requests/${id}/open`, { pin: "706152" })).statusCode).toBe(404);
    expect((await call("chief", "POST", `/api/carddesk/requests/${id}/open`, { pin: "111222" })).statusCode).toBe(403);
    const got = await Promise.all([1, 2].map(() => call("chief", "POST", `/api/carddesk/requests/${id}/open`, { pin: "706152" })));
    expect(got.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    const { code } = got.find((r) => r.statusCode === 200)!.json();
    expect(code).toMatch(/^\d{6}$/);

    const open = (who: Who, pin: string) => cardId("main").then((c) => call(who, "POST", `/api/idcards/${c}/number`, { pin }));
    expect((await open("chief", code)).json().number).toBe(await numberOf("main"));
    expect((await open("deputy", code)).statusCode).toBe(403); // รหัสผูกกับคนยื่น
    expect((await open("other", code)).statusCode).toBe(403);
    expect((await open("deputy", "706152")).statusCode).toBe(200); // เจ้าของบัตรบอกรหัสเอง
    expect((await call("soldier", "POST", "/api/idcards/pin", { next: "825364", current: code })).statusCode).toBe(403);
    await db.query("UPDATE id_card_temp_codes SET expires_at=now() - interval '1 second'");
    expect((await open("chief", code)).statusCode).toBe(403);
    expect((await call("soldier", "GET", "/api/idcards/me")).json().notices[0].text).toContain("รหัสชั่วคราว");
  });
});

describe("ลืมรหัส 6 หลัก", () => {
  it("ยื่น เจ้าของอนุมัติ รับรหัสเริ่มต้น แล้วต้องตั้งใหม่ก่อนใช้", async () => {
    const form = { category: "ลืมรหัส", reason: "จำรหัสไม่ได้เลยครับ", birthDate: DATA.birthDate };
    expect((await call("soldier", "POST", "/api/idcards/pin/starter")).statusCode).toBe(409);
    dms.length = 0;
    expect((await call("soldier", "POST", "/api/idcards/pin/request", form)).statusCode).toBe(200);
    expect(dms[0]![0]).toBe(OWNER);
    expect((await call("soldier", "POST", "/api/idcards/pin/request", form)).statusCode).toBe(409);
    const { id } = await lastRequest();
    expect((await call("chief", "GET", "/api/carddesk/requests")).body).not.toContain("จำรหัสไม่ได้");
    expect((await call("owner", "GET", "/api/carddesk/requests")).json().items[0]).toMatchObject({ id, kind: "reset", matched: true });
    expect((await call("chief", "POST", `/api/carddesk/requests/${id}/decide`, { ok: true })).statusCode).toBe(403);
    expect((await call("owner", "POST", `/api/carddesk/requests/${id}/decide`, { ok: false })).statusCode).toBe(400);
    dms.length = 0;
    expect((await call("owner", "POST", `/api/carddesk/requests/${id}/decide`, { ok: true })).statusCode).toBe(200);
    expect(dms[0]![0]).toBe(SOLDIER);
    expect((await game({ online: ["11"] })).json().cards["11"].notice.text).toContain("รหัสเริ่มต้น");
    const { code } = (await call("soldier", "POST", "/api/idcards/pin/starter")).json();
    expect(dms[0]![1]).not.toContain(code);
    expect((await call("soldier", "GET", "/api/idcards/me")).json()).toMatchObject({ starterPin: true, reset: { status: "approved" } });
    expect((await game({ reveal: { user: "11", kind: "main", pin: "706152" } })).json().ok).toBe(false);
    expect((await game({ reveal: { user: "11", kind: "main", pin: code } })).json().reason).toContain("รหัสเริ่มต้น");
    expect((await call("soldier", "POST", "/api/idcards/pin", { next: code, current: code })).statusCode).toBe(400);
    expect((await call("soldier", "POST", "/api/idcards/pin", { next: "706152", current: code })).statusCode).toBe(200);
    expect((await call("soldier", "POST", "/api/idcards/pin/starter")).statusCode).toBe(409);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: "706152" })).statusCode).toBe(200);
  });

  it("เจ้าของออกรหัสให้เองได้ คนอื่นไม่ได้", async () => {
    expect((await call("chief", "POST", `/api/carddesk/members/${ids.soldier}/pin/reset`)).statusCode).toBe(403);
    expect((await call("owner", "POST", `/api/carddesk/members/${ids.soldier}/pin/reset`)).statusCode).toBe(200);
    expect(await lastRequest()).toMatchObject({ status: "approved" });
    await call("soldier", "POST", `/api/idcards/pin/request/${(await lastRequest()).id}/cancel`);
    expect((await call("soldier", "POST", "/api/idcards/pin/starter")).statusCode).toBe(409);
  });
});

/** รูปบัตรจำลองขนาดเดียวกับที่หน้าเว็บสร้าง: QR อยู่แถบขวา */
async function cardImage(text: string) {
  const { size, data } = encode(text, { ecc: "M" });
  const px = Buffer.from(data.flat().map((b) => (b ? 0 : 255)));
  const qr = await sharp(px, { raw: { width: size, height: size, channels: 1 } }).resize(340, 340, { kernel: "nearest" }).png().toBuffer();
  return sharp({ create: { width: 2020, height: 1009, channels: 3, background: "#123" } })
    .composite([{ input: await sharp({ create: { width: 370, height: 370, channels: 3, background: "#fff" } }).png().toBuffer(), left: 1625, top: 300 }, { input: qr, left: 1640, top: 315 }])
    .jpeg({ quality: 80 }).toBuffer();
}

describe("เชื่อมบัตรกับ Discord และเอกสาร", () => {
  const link = async () => (await call("soldier", "GET", "/api/idcards/me")).json().link;
  it("สแกนครบสองใบของตัวเอง ยืนยัน ลงลายมือชื่อ แล้วบัตรขึ้นว่ายืนยันแล้ว", async () => {
    const { qr } = (await call("soldier", "GET", "/api/idcards/me")).json();
    const url = (n: string) => `https://cdn.discordapp.com/${n}`;
    files[url("main")] = await cardImage(`https://x.test/?card=${qr.main}`);
    files[url("discord")] = await cardImage(`https://x.test/?card=${qr.discord}`);
    files[url("fake")] = await cardImage(`https://x.test/?card=${"0".repeat(32)}`);
    files[url("blank")] = image;
    const scan = async (code: string, ...names: string[]) => {
      const attachments = Object.fromEntries(names.map((n, i) => [String(i + 1), { url: url(n) }]));
      return press(SOLDIER, "idcard:linkdo", undefined, 0, {
        type: 5,
        data: {
          custom_id: "idcard:linkdo", resolved: { attachments },
          components: [{ type: 18, component: { type: 4, custom_id: "code", value: code } }, { type: 18, component: { type: 19, custom_id: "files", values: Object.keys(attachments) } }],
        },
      });
    };
    expect(await link()).toMatchObject({ eligible: true, stage: "none" });
    expect((await scan("AAAAAA", "main", "discord")).text).toContain("ยังไม่มีรหัสเชื่อม");
    expect((await call("other", "POST", "/api/idcards/link/start")).statusCode).toBe(409);
    await call("soldier", "POST", "/api/idcards/link/start");
    const { code } = await link();
    expect((await scan("000000", "main", "discord")).text).toContain("ไม่ตรง");
    expect((await scan(code, "main", "main")).text).toContain("ซ้ำ");
    expect((await scan(code, "main", "fake")).text).toContain("ไม่ใช่ของคุณ");
    expect((await scan(code, "blank", "main")).text).toContain("อ่าน QR ในรูปที่ 1 ไม่ได้");
    expect((await press(SOLDIER, "idcard:linkok", undefined, 64)).text).toContain("เริ่มเชื่อมใหม่");
    const ok = await scan(code, "discord", "main");
    expect(ok.text).toContain("ผลการสแกนบัตร");
    expect(ok.text).toContain("idcard:linkok");
    expect((await press(SOLDIER, "idcard:linkok", undefined, 64)).text).toContain("เอกสารของคุณพร้อม");
    const ready = await link();
    expect(ready).toMatchObject({ stage: "ready", doc: { firstName: "สยาม", roblox: "Alpha" } });
    expect(ready.doc.no).toMatch(/^RTA-25\d\d-\d{6}$/);
    expect(JSON.stringify(ready)).not.toContain(await numberOf("main"));

    const sig = async (alpha: number) => `data:image/png;base64,${(await sharp({ create: { width: 600, height: 200, channels: 4, background: { r: 0, g: 0, b: 80, alpha } } }).png().toBuffer()).toString("base64")}`;
    expect((await call("soldier", "POST", "/api/idcards/link/sign", { pin: "706152", signature: await sig(0) })).statusCode).toBe(400);
    expect((await call("soldier", "POST", "/api/idcards/link/sign", { pin: "111222", signature: await sig(1) })).statusCode).toBe(403);
    expect((await call("soldier", "POST", "/api/idcards/link/sign", { pin: "706152", signature: await sig(1) })).statusCode).toBe(200);
    expect((await call("soldier", "GET", "/api/idcards/link/signature")).headers["content-type"]).toBe("image/png");
    expect((await call("other", "GET", "/api/idcards/link/signature")).statusCode).toBe(404);
    expect((await call("soldier", "GET", "/api/idcards/me")).json().main.verified).toBe(true);
  });

  it("คำสั่ง /ยืนยันบัตร ใช้ทางเดียวกับปุ่ม และคนนอกสแกน QR เห็นแค่สถานะ", async () => {
    const r = await press(SOLDIER, "", undefined, 0, { type: 2, data: { name: "ยืนยันบัตร", options: [{ name: "รหัส", value: "AAAAAA" }, { name: "บัตรหลัก", value: "1" }, { name: "บัตรดิสคอร์ด", value: "2" }], resolved: { attachments: {} } } });
    expect(r.text).toContain("รหัสเชื่อม");
    const { qr } = (await call("soldier", "GET", "/api/idcards/me")).json();
    const pub = await app.inject({ method: "GET", url: `/api/idcards/scan/${qr.main}` });
    expect(pub.json()).toMatchObject({ kind: "main", status: "active", name: "สยาม กล้าหาญ", verified: true });
    expect(pub.body).not.toContain(await numberOf("main"));
    expect(pub.body).not.toContain("1997");
    expect((await app.inject({ method: "GET", url: `/api/idcards/scan/${qr.main}/photo` })).statusCode).toBe(200);
    expect((await app.inject({ method: "GET", url: `/api/idcards/scan/${"0".repeat(32)}` })).statusCode).toBe(404);
  });
});

describe("ยกเลิกบัตร", () => {
  it("800 ขึ้นไป ทำใหม่ได้เลขเดิม", async () => {
    const n = await numberOf("main");
    const { id } = (await call("soldier", "GET", "/api/idcards/me")).json().main;
    expect((await call("other", "POST", `/api/idcards/${id}/revoke`, { note: "ทดสอบ" })).statusCode).toBe(403);
    expect((await call("owner", "POST", `/api/idcards/${id}/revoke`, { note: "ชื่อไม่เหมาะสม" })).statusCode).toBe(200);
    expect((await game({ online: ["11"] })).json().cards["11"].main.status).toBe("revoked");
    await call("soldier", "POST", "/api/idcards/photo/avatar");
    expect((await call("soldier", "POST", "/api/idcards/main", { ...DATA, firstName: "สมชาย", pin: "706152" })).statusCode).toBe(200);
    expect(await numberOf("main")).toBe(n);
    // บัตรใบใหม่ได้ QR ใหม่: เอกสารและรูปบัตรชุดเดิมใช้ไม่ได้
    expect((await call("soldier", "GET", "/api/idcards/me")).json()).toMatchObject({ main: { verified: false }, link: { stage: "none" } });
  });
});
