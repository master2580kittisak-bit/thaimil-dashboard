/** บัตรประจำตัว: ขั้นตอน เวลา รหัสล็อก การปิดเลข สิทธิ์ตรวจ เกม และ Discord */
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import sharp from "sharp";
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

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let image: Buffer;
let inGuild = true;
let ids: Record<"owner" | "soldier" | "other", number>;
let sid: Record<"owner" | "soldier" | "other", string>;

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
    cardSources: { avatar: async () => image, member: async () => (inGuild ? { joinedAt: "2025-01-02T00:00:00Z", avatar: image } : null) },
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const make = (id: string, name: string) => upsertMember(db, { id, name, avatar: null }, OWNER);
  ids = { owner: await make(OWNER, "owner"), soldier: await make(SOLDIER, "soldier"), other: await make(OTHER, "other") };
  await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'11','Alpha','A'), ($2,'22','Bravo','B')", [ids.soldier, ids.other]);
  await db.query("UPDATE users SET status='active'");
  await db.query("INSERT INTO game_feed (event_id,seq,kind,job_id,actor_id,actor_name,occurred_at) VALUES ($1,0,'join','job','99','x',now())", [randomUUID()]);
  sid = { owner: await createSession(db, ids.owner), soldier: await createSession(db, ids.soldier), other: await createSession(db, ids.other) };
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

async function press(discordId: string, custom_id: string, values?: Record<string, string>, flags = 0) {
  const payload = JSON.stringify({
    type: values ? 5 : 3, id: randomUUID(), token: "tok", application_id: "777", guild_id: GUILD, message: { flags },
    member: { user: { id: discordId, username: "u" }, roles: [] },
    data: { custom_id, ...(values && { components: Object.entries(values).map(([id, value]) => ({ type: 1, components: [{ type: 4, custom_id: id, value }] })) }) },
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

  it("ลืมรหัสต้องเพิ่งเข้าสู่ระบบ เปลี่ยนแล้วรหัสเก่าใช้ไม่ได้", async () => {
    await db.query("UPDATE sessions SET expires_at=expires_at - interval '1 hour' WHERE user_id=$1", [ids.soldier]);
    expect((await call("soldier", "POST", "/api/idcards/pin", { next: "706152" })).statusCode).toBe(403);
    sid.soldier = await createSession(db, ids.soldier);
    expect((await call("soldier", "POST", "/api/idcards/pin", { next: "706152" })).statusCode).toBe(200);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: PIN })).statusCode).toBe(403);
    expect((await call("soldier", "POST", "/api/idcards/reveal", { kind: "main", pin: "706152" })).statusCode).toBe(200);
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
  });
});
