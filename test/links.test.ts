import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { cleanUrl } from "../src/server/services/links.js";
import { seed } from "../src/server/services/permissions.js";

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

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE", url: string, payload?: object) =>
    app.inject({ method, url, payload, cookies: { sid }, headers: { origin: config.BASE_URL } });
  const upload = (url: string, payload: Buffer, type = "image/png") =>
    app.inject({ method: "PUT", url, payload, cookies: { sid }, headers: { origin: config.BASE_URL, "content-type": type } });
  return { call, upload, id: (await call("GET", "/api/me")).json().user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

const roleId = async (key: string) => (await db.query<{ id: number }>("SELECT id FROM roles WHERE key=$1", [key]))[0]!.id;
const link = { title: "ร้านทดสอบ", description: "คำอธิบาย", url: "https://shop.example.com/a" };

describe("การ์ดลิงก์บนหน้าหลัก", () => {
  let owner: User, commander: User, keeper: User, plain: User, pending: User;
  const list = async (u: User) => (await u.call("GET", "/api/links")).json();

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: {
        findUser: async () => null,
        getAbout: async () => "",
        readPlayerState: async () => ({ trainingDone: true, unlockedTeams: [] }),
        setTeam: async () => {},
        publishTeam: async () => {},
      },
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    const users = [];
    for (let i = 1; i <= 5; i++) users.push(await login(`10000000000000000${i}`));
    [owner, commander, keeper, plain, pending] = users as [User, User, User, User, User];
    for (const u of [commander, keeper, plain]) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
    expect((await owner.call("POST", `/api/members/${commander.id}/roles`, { roleId: await roleId("commander") })).statusCode).toBe(200);
    expect((await owner.call("POST", `/api/members/${keeper.id}/roles`, { roleId: await roleId("linkkeeper") })).statusCode).toBe(200);
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("รับเฉพาะ https ที่ไม่หลอกตา", () => {
    expect(cleanUrl(" https://a.com ")).toBe("https://a.com/");
    for (const bad of ["http://a.com", "javascript:alert(1)", "data:text/html,x", "https://roblox.com@evil.com", "https://localhost", "a.com", `https://a.com/${"x".repeat(600)}`])
      expect(() => cleanUrl(bad), bad).toThrow();
  });

  it("เพิ่มได้เฉพาะ 800 ขึ้นไปหรือผู้ดูแลลิงก์ และทุกคนเห็น", async () => {
    for (const u of [plain, pending]) expect((await u.call("POST", "/api/links", link)).statusCode).toBe(403);
    expect((await app.inject("/api/links")).statusCode).toBe(401);
    expect((await commander.call("POST", "/api/links", link)).statusCode).toBe(200);
    expect((await keeper.call("POST", "/api/links", { ...link, title: "ของผู้ดูแล" })).statusCode).toBe(200);
    expect((await keeper.call("POST", "/api/links", { ...link, url: "http://a.com" })).statusCode).toBe(400);
    expect((await keeper.call("POST", "/api/links", { ...link, title: "  " })).statusCode).toBe(400);
    expect(await list(plain)).toMatchObject({ canAdd: false, items: [{ url: link.url, canEdit: false, author: null }, { title: "ของผู้ดูแล" }] });
    expect((await list(pending)).items).toHaveLength(2);
    expect((await list(keeper)).items.map((l: { canEdit: boolean }) => l.canEdit)).toEqual([false, true]);
    expect((await list(commander)).items.map((l: { canEdit: boolean }) => l.canEdit)).toEqual([true, true]);
  });

  it("ผู้ดูแลลิงก์แตะของคนอื่นไม่ได้", async () => {
    const [first, own] = (await list(keeper)).items as { id: number }[];
    const png = await sharp({ create: { width: 20, height: 10, channels: 3, background: "#d4af37" } }).png().toBuffer();
    expect((await keeper.call("PUT", `/api/links/${first!.id}`, link)).statusCode).toBe(403);
    expect((await keeper.call("PATCH", `/api/links/${first!.id}/state`, { closed: true })).statusCode).toBe(403);
    expect((await keeper.call("DELETE", `/api/links/${first!.id}`)).statusCode).toBe(403);
    expect((await keeper.upload(`/api/links/${first!.id}/image`, png)).statusCode).toBe(403);
    expect((await plain.upload(`/api/links/${own!.id}/image`, png)).statusCode).toBe(403);
    expect((await keeper.call("PUT", `/api/links/${own!.id}`, { ...link, title: "แก้แล้ว" })).statusCode).toBe(200);
    expect((await list(plain)).items[1].title).toBe("แก้แล้ว");
  });

  it("ปิดแล้วคนทั่วไปไม่ได้รับลิงก์ เปิดกลับแล้วใช้ได้", async () => {
    const own = (await list(keeper)).items[1];
    expect((await keeper.call("PATCH", `/api/links/${own.id}/state`, { closed: true, note: "เปิด 18:00" })).statusCode).toBe(200);
    expect((await list(plain)).items[1]).toMatchObject({ closed: true, closedNote: "เปิด 18:00", url: null });
    expect((await list(keeper)).items[1].url).toBe(link.url);
    await commander.call("PATCH", `/api/links/${own.id}/state`, { closed: false });
    expect((await list(plain)).items[1]).toMatchObject({ closed: false, closedNote: "", url: link.url });
  });

  it("ใส่รูป เปลี่ยน และเอาออกได้", async () => {
    const own = (await list(keeper)).items[1];
    const url = `/api/links/${own.id}/image`;
    const png = await sharp({ create: { width: 1600, height: 1600, channels: 3, background: "#d4af37" } }).png().toBuffer();
    expect((await plain.call("GET", url)).statusCode).toBe(404);
    expect((await keeper.upload(url, Buffer.from("ไม่ใช่รูป"))).statusCode).toBe(400);
    expect((await keeper.upload(url, png)).statusCode).toBe(200);
    expect((await list(plain)).items[1].image).toBeGreaterThan(0);
    const got = await plain.call("GET", url);
    expect(got.headers["content-type"]).toBe("image/webp");
    expect(await sharp(got.rawPayload).metadata()).toMatchObject({ format: "webp", width: 1200, height: 600 });
    expect((await keeper.call("DELETE", url)).statusCode).toBe(200);
    expect((await list(plain)).items[1].image).toBeNull();
  });

  it("ลบได้ มีเพดานจำนวน และบันทึก Log", async () => {
    const [first] = (await list(commander)).items;
    expect((await commander.call("DELETE", `/api/links/${first.id}`)).statusCode).toBe(200);
    expect((await commander.call("DELETE", `/api/links/${first.id}`)).statusCode).toBe(404);
    for (let i = 0; i < 11; i++) expect((await commander.call("POST", "/api/links", link)).statusCode).toBe(200);
    expect((await commander.call("POST", "/api/links", link)).statusCode).toBe(409);
    const actions = (await db.query<{ action: string }>("SELECT DISTINCT action FROM audit_logs WHERE action LIKE 'link.%' ORDER BY action")).map((r) => r.action);
    expect(actions).toEqual(["link.close", "link.create", "link.delete", "link.image", "link.open", "link.update"]);
  });
});
