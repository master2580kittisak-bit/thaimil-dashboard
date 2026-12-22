/** Passkey (สแกนหน้า/ลายนิ้วมือ): ขอโจทย์ ใช้ครั้งเดียว และกันอุปกรณ์ที่ไม่ได้ลงทะเบียน */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";

const OWNER = "100000000000000001";
const GUILD = "900000000000000009";
const SECRET = "game-link-secret-for-tests-0123456789";

const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "777",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER,
  DISCORD_BOT_TOKEN: "BOT-TOKEN",
  DISCORD_LOG_CHANNEL_ID: "",
  DISCORD_GUILD_ID: GUILD,
  DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "",
  CRON_SECRET: "",
  GAME_LINK_SECRET: SECRET,
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "555",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};
const group: GroupApi = {
  listRoles: async () => [],
  getMembership: async () => null,
  listMemberships: async () => [],
  assignRole: vi.fn(async () => {}),
  unassignRole: vi.fn(async () => {}),
};

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let sid: { owner: string; soldier: string };

const get = (url: string, who: keyof typeof sid = "soldier") => app.inject({ method: "GET", url, cookies: { sid: sid[who] } });

beforeAll(async () => {
  db = await openDb("");
  await migrate(db);
  await seed(db);
  app = await buildApp({
    db,
    config,
    roblox: robloxApi("", "555"),
    groupApi: group,
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const owner = await upsertMember(db, { id: OWNER, name: "owner", avatar: null }, OWNER);
  const soldier = await upsertMember(db, { id: "100000000000000002", name: "soldier", avatar: null }, OWNER);
  await db.query("UPDATE users SET status='active' WHERE id=$1", [soldier]);
  sid = { owner: await createSession(db, owner), soldier: await createSession(db, soldier) };
});
afterAll(async () => {
  await app.close();
  await db.close();
});


const post = (url: string, payload?: object, cookies: Record<string, string> = {}) => app.inject({ method: "POST", url, payload: payload ?? {}, cookies, headers: { origin: config.BASE_URL } });
const fakeCredential = { id: "AAAA", rawId: "AAAA", type: "public-key", response: { clientDataJSON: "e30", authenticatorData: "AA", signature: "AA" }, clientExtensionResults: {} };

describe("passkey", () => {
  it("ต้องล็อกอินก่อนจึงดูหรือเพิ่มอุปกรณ์ได้", async () => {
    expect((await app.inject({ method: "GET", url: "/api/passkeys" })).statusCode).toBe(401);
    expect((await post("/api/passkeys/options")).statusCode).toBe(401);
    const list = await get("/api/passkeys");
    expect(list.json()).toEqual({ items: [] });
  });

  it("โจทย์ลงทะเบียนผูกกับ rp ของเว็บและบัญชีผู้ใช้", async () => {
    const r = await post("/api/passkeys/options", {}, { sid: sid.soldier });
    expect(r.statusCode).toBe(200);
    const o = r.json();
    expect(o.rp).toEqual({ name: "ทหารสยาม | RTA", id: "localhost" });
    expect(o.authenticatorSelection).toMatchObject({ residentKey: "required", userVerification: "required" });
    expect(r.cookies.find((c) => c.name === "pk_chal")?.httpOnly).toBe(true);
  });

  it("ปฏิเสธเมื่อไม่มีโจทย์ หรือใช้โจทย์ซ้ำ หรืออุปกรณ์ไม่ได้ลงทะเบียน", async () => {
    expect((await post("/auth/passkey/verify", { response: fakeCredential })).statusCode).toBe(409);
    const opt = await post("/auth/passkey/options");
    const o = opt.json();
    expect(o.userVerification).toBe("required");
    const pk = opt.cookies.find((c) => c.name === "pk_chal")!.value;
    const bad = await post("/auth/passkey/verify", { response: fakeCredential }, { pk_chal: pk });
    expect(bad.statusCode).toBe(401);
    expect(bad.json().error ?? bad.json().message).toMatch(/ยังไม่ได้ลงทะเบียน/);
    expect(bad.cookies.find((c) => c.name === "sid")).toBeUndefined();
    // โจทย์ถูกใช้ไปแล้ว
    expect((await post("/auth/passkey/verify", { response: fakeCredential }, { pk_chal: pk })).statusCode).toBe(409);
  });

  it("ลบอุปกรณ์ของคนอื่นไม่ได้", async () => {
    const [u] = await db.query<{ id: number }>("SELECT id FROM users WHERE discord_id=$1", [OWNER]);
    await db.query("INSERT INTO passkeys (id,user_id,public_key,name) VALUES ('owner-key',$1,'\\x00','PC')", [u!.id]);
    expect((await app.inject({ method: "DELETE", url: "/api/passkeys/owner-key", cookies: { sid: sid.soldier }, headers: { origin: config.BASE_URL } })).statusCode).toBe(404);
    expect((await get("/api/passkeys", "owner")).json().items).toHaveLength(1);
    expect((await app.inject({ method: "DELETE", url: "/api/passkeys/owner-key", cookies: { sid: sid.owner }, headers: { origin: config.BASE_URL } })).statusCode).toBe(200);
    expect((await get("/api/passkeys", "owner")).json().items).toHaveLength(0);
  });

  it("รูปแบบคำตอบผิดถูกปฏิเสธก่อนถึงการตรวจลายเซ็น", async () => {
    expect((await post("/auth/passkey/verify", { response: { id: "x" } })).statusCode).toBe(400);
  });
});
