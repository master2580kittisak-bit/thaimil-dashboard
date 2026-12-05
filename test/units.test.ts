import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createGameControl } from "../src/server/services/gameControl.js";
import { openCloud, type OpenCloud } from "../src/server/services/openCloud.js";
import { seed } from "../src/server/services/permissions.js";
import { createUnitWorker, UNITS_KEY } from "../src/server/services/units.js";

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
  CRON_SECRET: "",
  GAME_LINK_SECRET: "",
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

// Roblox และแมพปลอม
const store = new Map<string, any>();
const published: [string, any][] = [];
const uploads: string[] = [];
const bans: any[] = [];
let uploadMode: "ok" | "pending" | "fail" = "ok";
let gameServer: ((record: any) => any) | null = null;
const cloud: OpenCloud = {
  readEntry: async (k) => structuredClone(store.get(k) ?? null),
  writeEntry: async (k, v) => void store.set(k, structuredClone(v)),
  publish: async (topic, message: any) => {
    published.push([topic, message]);
    if (topic === "WebCommand" && gameServer) {
      const key = `WEBCMD_${message.id}`;
      store.set(key, { ...store.get(key), status: "done", ...gameServer(store.get(key)) });
    }
  },
  keyOwner: async () => "999",
  uploadImage: async (name) => {
    uploads.push(name);
    if (uploadMode === "fail") return { done: true, operation: "op", error: "Roblox ไม่อนุมัติรูปนี้" };
    return uploadMode === "pending" ? { done: false, operation: "op1" } : { done: true, operation: "op", assetId: "5550001" };
  },
  checkUpload: async () => ({ done: true, operation: "op1", assetId: "5550002" }),
  getRestriction: async (userId) => ({ userId, active: false }),
  setRestriction: async (userId, r) => void bans.push([userId, r]),
  listRestrictions: async () => [],
};
const roblox = {
  findUser: async (name: string) => (name === "nobody" ? null : { id: name === "gameowner" ? "999" : "42", name, displayName: name }),
  getAbout: async () => "",
  readPlayerState: async () => ({ trainingDone: true, unlockedTeams: [] }),
  setTeam: async () => {},
  publishTeam: async () => {},
};

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let processUnits: () => Promise<void>;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, cookies: { sid }, headers: { origin: config.BASE_URL } });
  const upload = (url: string, body: Buffer) =>
    app.inject({ method: "PUT", url, payload: body, cookies: { sid }, headers: { origin: config.BASE_URL, "content-type": "image/png" } });
  return { call, upload, id: (await call("GET", "/api/me")).json().user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

const request = (who: User, name: string) => who.call("POST", "/api/units", { name, en: "TEST UNIT", description: "หน่วยทดสอบระบบ", color: "#ff8800" });
const decide = (who: User, id: number, approve: boolean, extra: object = {}) => who.call("POST", `/api/units/${id}/decision`, { approve, ...extra });

describe("หน่วยใหม่และควบคุมเกม", () => {
  let owner: User, board: User, member: User, other: User, pending: User;

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    processUnits = createUnitWorker(db, cloud);
    app = await buildApp({
      db,
      config,
      roblox,
      cloud,
      processUnits,
      game: createGameControl(db, cloud, roblox, { pollMs: 1, polls: 3 }),
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    const users = [];
    for (let i = 1; i <= 5; i++) users.push(await login(`10000000000000000${i}`));
    [owner, board, member, other, pending] = users as [User, User, User, User, User];
    for (const u of [board, member, other]) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
    const [role] = await db.query("SELECT id FROM roles WHERE key='board'");
    await owner.call("POST", `/api/members/${board.id}/roles`, { roleId: role!.id });
    // ผู้ยื่นต้องมีบทบาทลำดับ 800 ขึ้นไป (ไม่มีสิทธิ์อนุมัติ)
    const [senior] = await db.query("INSERT INTO roles (name,level,color) VALUES ('ผู้การทดสอบ',800,'#000000') RETURNING id");
    for (const u of [member, other]) await owner.call("POST", `/api/members/${u.id}/roles`, { roleId: senior!.id });
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("สร้างหน่วยได้เฉพาะเจ้าของหรือลำดับ 800 ขึ้นไป พร้อมข้อความภาษาไทย", async () => {
    const plain = await login("100000000000000006");
    await owner.call("PATCH", `/api/members/${plain.id}/status`, { status: "active" });
    const denied = async () => {
      const res = await request(plain, "หน่วยต้องห้าม");
      expect(res.statusCode).toBe(403);
      expect(res.json().error).toContain("ลำดับ 800 ขึ้นไป");
      expect((await plain.call("GET", "/api/units")).json().canCreate).toBe(false);
    };
    await denied(); // สมาชิกธรรมดา

    const give = async (roleId: number, team?: string) =>
      expect((await owner.call("POST", `/api/members/${plain.id}/roles`, { roleId, team })).statusCode).toBe(200);
    const [low] = await db.query("INSERT INTO roles (name,level,color) VALUES ('เกือบถึง',799,'#000000') RETURNING id");
    await give(low!.id);
    await denied(); // 799
    const [chief] = await db.query("SELECT id FROM roles WHERE key='chief'");
    await give(chief!.id, "กรมทหารพราน");
    await denied(); // เจ้ากรม (บทบาทจำกัดกรมไม่นับลำดับ)

    const [commander] = await db.query("SELECT id FROM roles WHERE key='commander'");
    await give(commander!.id);
    expect((await plain.call("GET", "/api/units")).json().canCreate).toBe(true);
    const created = await request(plain, "หน่วยของผู้บัญชาการ");
    expect(created.statusCode).toBe(200);

    // ถูกถอดตำแหน่งแล้วอัปตราต่อไม่ได้
    await owner.call("DELETE", `/api/members/${plain.id}/roles/${commander!.id}`);
    const png = await sharp({ create: { width: 8, height: 8, channels: 4, background: "#000000" } }).png().toBuffer();
    expect((await plain.upload(`/api/units/${created.json().id}/emblem`, png)).statusCode).toBe(403);
    expect((await plain.call("DELETE", `/api/units/${created.json().id}/request`)).statusCode).toBe(200);

    // เจ้าของสร้างได้ (แต่ยังอนุมัติของตัวเองไม่ได้ตามกติกาเดิม)
    const own = await request(owner, "หน่วยของเจ้าของ");
    expect(own.statusCode).toBe(200);
    expect((await owner.call("DELETE", `/api/units/${own.json().id}/request`)).statusCode).toBe(200);
  });

  it("หน้าสรุปสิทธิ์: ทุกคนที่ล็อกอินเห็นบทบาทและสิทธิ์ แต่ไม่เห็นว่าใครถือ", async () => {
    const roles = (await pending.call("GET", "/api/handbook")).json().roles;
    expect(roles[0]).toMatchObject({ key: "owner", level: 1000 });
    expect(Object.keys(roles[0]).sort()).toEqual(["color", "id", "key", "level", "name", "permissions"]);
  });

  it("คำขอ: ค้างได้คนละ 1 ชื่อต้องไม่ซ้ำและถูกรูปแบบ", async () => {
    expect((await request(pending, "หน่วยทดสอบ")).statusCode).toBe(403);
    expect((await request(member, "กองทัพบก")).statusCode).toBe(409);
    expect((await request(member, "นักโทษ")).statusCode).toBe(409);
    expect((await request(member, "<b>หน่วย</b>")).statusCode).toBe(400);
    expect((await request(member, "ก".repeat(30))).statusCode).toBe(400);
    expect((await request(member, "กองบินทหารบก")).statusCode).toBe(200);
    expect((await request(member, "หน่วยที่สอง")).statusCode).toBe(409);
    expect((await request(other, "กองบินทหารบก")).statusCode).toBe(409);
  });

  it("อนุมัติ: ต้องมีสิทธิ์ อนุมัติของตัวเองไม่ได้ แล้วอัปตราและส่งเข้าแมพ", async () => {
    const [unit] = await db.query<{ id: number }>("SELECT id FROM units WHERE status='pending'");
    const png = await sharp({ create: { width: 300, height: 200, channels: 4, background: "#00ff00" } }).png().toBuffer();
    expect((await other.upload(`/api/units/${unit!.id}/emblem`, png)).statusCode).toBe(403);
    expect((await member.upload(`/api/units/${unit!.id}/emblem`, png)).statusCode).toBe(200);
    expect((await other.call("GET", `/api/units/${unit!.id}/emblem`)).statusCode).toBe(404);
    expect((await member.call("GET", `/api/units/${unit!.id}/emblem`)).statusCode).toBe(200);
    expect((await other.call("GET", "/api/units")).json().units).toHaveLength(0);
    expect((await decide(other, unit!.id, true)).statusCode).toBe(403);
    expect(uploads).toHaveLength(0); // ยังไม่อนุมัติต้องไม่อัปขึ้น Roblox

    expect((await request(board, "หน่วยของบอร์ด")).statusCode).toBe(200);
    const [mine] = await db.query<{ id: number }>("SELECT id FROM units WHERE name='หน่วยของบอร์ด'");
    expect((await decide(board, mine!.id, true)).statusCode).toBe(403);
    expect((await decide(owner, mine!.id, false, { reason: "ซ้ำซ้อน" })).statusCode).toBe(200);

    expect((await decide(board, unit!.id, true)).statusCode).toBe(200);
    expect(uploads).toEqual(["กองบินทหารบก"]);
    expect(store.get(UNITS_KEY)).toEqual({
      filterUserId: 999,
      teams: [{ name: "กองบินทหารบก", en: "TEST UNIT", desc: "หน่วยทดสอบระบบ", color: [255, 136, 0], assetId: "5550001" }],
    });
    expect(published.at(-1)).toEqual(["CustomTeams", { reload: true }]);
    expect((await decide(board, unit!.id, true)).statusCode).toBe(404);
  });

  it("หน่วยใหม่ใช้ได้เหมือนสังกัดเดิม", async () => {
    expect((await member.call("GET", "/api/me")).json().customTeams[0].name).toBe("กองบินทหารบก");
    expect((await owner.call("GET", "/api/teams")).json().teams).toHaveLength(14);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'42','p','p')", [member.id]);
    const res = await owner.call("POST", `/api/members/${member.id}/teams`, { team: "กองบินทหารบก", unlocked: true });
    expect(res.statusCode).toBe(200);
    expect((await owner.call("PUT", `/api/members/${member.id}/regiment`, { team: "กองบินทหารบก" })).statusCode).toBe(200);
    expect((await member.call("GET", `/api/regiments/${encodeURIComponent("กองบินทหารบก")}`)).json().members).toHaveLength(1);
  });

  it("อัปตราช้าหรือไม่ผ่าน: ไม่อัปซ้ำ และใส่ ID เองได้", async () => {
    uploadMode = "pending";
    await request(other, "กองเรือเล็ก");
    const [unit] = await db.query<{ id: number }>("SELECT id FROM units WHERE name='กองเรือเล็ก'");
    await other.upload(`/api/units/${unit!.id}/emblem`, await sharp({ create: { width: 64, height: 64, channels: 4, background: "#000000" } }).png().toBuffer());
    await decide(owner, unit!.id, true);
    expect((await db.query("SELECT asset_operation FROM units WHERE id=$1", [unit!.id]))[0]!.asset_operation).toBe("op1");
    await processUnits();
    expect(uploads.filter((n) => n === "กองเรือเล็ก")).toHaveLength(1);
    expect(store.get(UNITS_KEY).teams[1].assetId).toBe("5550002");
    expect((await owner.call("PUT", `/api/units/${unit!.id}/asset`, { assetId: "1234567" })).statusCode).toBe(200);
    expect(store.get(UNITS_KEY).teams[1].assetId).toBe("1234567");
    uploadMode = "ok";
  });

  it("ยุบหน่วยได้เฉพาะเจ้าของหรือบอร์ดบริหาร และถูกเอาออกจากแมพ", async () => {
    const [unit] = await db.query<{ id: number }>("SELECT id FROM units WHERE name='กองบินทหารบก'");
    expect((await member.call("DELETE", `/api/units/${unit!.id}`)).statusCode).toBe(403);
    expect((await board.call("DELETE", `/api/units/${unit!.id}`)).statusCode).toBe(200);
    expect(store.get(UNITS_KEY).teams.map((t: any) => t.name)).toEqual(["กองเรือเล็ก"]);
    expect((await db.query("SELECT primary_team FROM users WHERE id=$1", [member.id]))[0]!.primary_team).toBeNull();
  });

  it("ควบคุมเกม: สมาชิกใช้ไม่ได้ บอร์ดใช้ได้แต่ให้เรนโบว์และ Title ที่ไม่ได้อนุญาตไม่ได้", async () => {
    expect((await member.call("GET", "/api/game/catalog")).statusCode).toBe(403);
    expect((await member.call("POST", "/api/game/command", { cmd: "title.give", username: "abc", id: "1" })).statusCode).toBe(403);
    expect((await board.call("GET", "/api/game/catalog")).json()).toMatchObject({ limited: true, allowed: { titles: [], units: [] } });
    expect((await owner.call("GET", "/api/game/catalog")).json().limited).toBe(false);
    for (const command of [
      { cmd: "rainbow.give", username: "abc" },
      { cmd: "rainbow.remove", username: "abc" },
      { cmd: "title.give", username: "abc", id: "1" },
      { cmd: "title.removeAll", username: "abc" },
      { cmd: "def.delete", kind: "title", id: "1" },
      { cmd: "def.save", kind: "title", id: "1", text: "x", bg: [0, 0, 0], fg: [1, 1, 1] },
      { cmd: "perms.set", titles: ["1"], units: [] },
    ])
      expect((await board.call("POST", "/api/game/command", command)).statusCode, command.cmd).toBe(403);
    expect(published.filter(([topic]) => topic === "WebCommand")).toHaveLength(0);

    expect((await board.call("PUT", "/api/game/exec-grants", { titles: ["1"], units: [] })).statusCode).toBe(403);
    expect((await owner.call("PUT", "/api/game/exec-grants", { titles: ["1"], units: [] })).statusCode).toBe(200);
    // อนุญาตแล้วผ่านด่านสิทธิ์ (404 = ไปถึงขั้นค้นชื่อผู้เล่น) ส่วนรายการอื่นและเรนโบว์ยังไม่ได้
    expect((await board.call("POST", "/api/game/command", { cmd: "title.give", username: "nobody", id: "1" })).statusCode).toBe(404);
    expect((await board.call("POST", "/api/game/command", { cmd: "title.give", username: "nobody", id: "2" })).statusCode).toBe(403);
    expect((await board.call("POST", "/api/game/command", { cmd: "unit.give", username: "nobody", id: "1" })).statusCode).toBe(403);
    expect((await board.call("POST", "/api/game/command", { cmd: "rainbow.give", username: "nobody" })).statusCode).toBe(403);
    expect((await owner.call("POST", "/api/game/command", { cmd: "shutdown" })).statusCode).toBe(400);
    expect((await owner.call("POST", "/api/game/command", { cmd: "title.give", username: "nobody", id: "1" })).statusCode).toBe(404);
  });

  it("คำสั่ง: เขียนบันทึก ส่งแค่เลขคำสั่ง รับผลกลับ และมี Log", async () => {
    let seen: any;
    gameServer = (record) => {
      seen = record;
      return { ok: true, msg: "มอบแล้ว" };
    };
    const res = await owner.call("POST", "/api/game/command", { cmd: "title.give", username: "soldier", id: "t1" });
    expect(res.json()).toEqual({ ok: true, msg: "มอบแล้ว" });
    expect(seen).toMatchObject({ cmd: "title.give", id: "t1", userId: 42, username: "soldier", filterUserId: 999, admin: "user1" });
    expect(Object.keys(published.at(-1)![1])).toEqual(["id"]);
    const [log] = await db.query("SELECT detail FROM audit_logs WHERE action='game.command' ORDER BY id DESC LIMIT 1");
    expect(log!.detail).toEqual({ command: "title.give", roblox: "soldier", item: "t1", result: "สำเร็จ" });
  });

  it("ไม่มีเซิร์ฟเวอร์ตอบ: บอกสาเหตุ และปิดคำสั่งไม่ให้ทำทีหลัง", async () => {
    gameServer = null;
    const res = await owner.call("POST", "/api/game/command", { cmd: "rainbow.give", username: "soldier" });
    expect(res.json()).toMatchObject({ ok: false });
    expect(res.json().msg).toContain("ออนไลน์");
    const id = published.at(-1)![1].id;
    expect(store.get(`WEBCMD_${id}`).status).toBe("expired");
  });

  it("แบน: ชั่วคราว/ถาวร และแบนเจ้าของเกมไม่ได้", async () => {
    expect((await owner.call("POST", "/api/game/bans", { username: "cheater", days: 3, displayReason: "โกง" })).statusCode).toBe(200);
    expect(bans.at(-1)).toEqual(["42", { active: true, duration: "259200s", displayReason: "โกง", privateReason: "โกง", excludeAltAccounts: false }]);
    await owner.call("POST", "/api/game/bans", { username: "cheater", days: null, displayReason: "โกง", includeAlts: false });
    expect(bans.at(-1)![1]).not.toHaveProperty("duration");
    expect(bans.at(-1)![1].excludeAltAccounts).toBe(true);
    expect((await owner.call("POST", "/api/game/bans", { username: "gameowner", days: 1, displayReason: "x" })).statusCode).toBe(409);
    expect((await owner.call("DELETE", "/api/game/bans/42")).statusCode).toBe(200);
    expect(bans.at(-1)![1].active).toBe(false);
  });
});

describe("รูปแบบคำขอ Open Cloud", () => {
  it("อัปรูปในนามเจ้าของคีย์ แบนด้วย updateMask และข้อความผิดพลาดไม่มีคีย์", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ authorizedUserId: 77 }))
      .mockResolvedValueOnce(Response.json({ path: "operations/abc", done: false }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(new Response("", { status: 403 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const real = openCloud("SECRET", "9");
    expect(await real.uploadImage("หน่วย", Buffer.from("png"))).toMatchObject({ done: false, operation: "abc" });
    const form = fetchMock.mock.calls[1]![1]!.body as FormData;
    expect(JSON.parse(form.get("request") as string)).toMatchObject({ assetType: "Image", creationContext: { creator: { userId: "77" } } });
    await real.setRestriction("5", { active: true, displayReason: "a", privateReason: "b", excludeAltAccounts: false });
    expect(fetchMock.mock.calls[2]![0]).toBe("https://apis.roblox.com/cloud/v2/universes/9/user-restrictions/5?updateMask=gameJoinRestriction");
    await expect(real.listRestrictions()).rejects.toThrow(/^(?!.*SECRET).*API Key/);
    vi.restoreAllMocks();
  });
});
