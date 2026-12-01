import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleCommand } from "../src/server/bot/commands.js";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";
import { createSyncer } from "../src/server/services/teamSync.js";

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
  const upload = (kind: string, body: Buffer, type = "image/png", origin = config.BASE_URL) =>
    app.inject({ method: "PUT", url: `/api/me/images/${kind}`, payload: body, cookies: { sid }, headers: { origin, "content-type": type } });
  const me = async () => (await call("GET", "/api/me")).json();
  return { call, upload, me, id: (await me()).user.id as number };
}
type User = Awaited<ReturnType<typeof login>>;

// รูป 3000x1000 พร้อมข้อมูลแฝง EXIF
const photo = () =>
  sharp({ create: { width: 3000, height: 1000, channels: 3, background: "#336644" } })
    .withExif({ IFD0: { Copyright: "SECRET-LOCATION" } })
    .jpeg()
    .toBuffer();

describe("แต่งโปรไฟล์", () => {
  let owner: User, member: User, other: User, pending: User;

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox: robloxApi("", "1"),
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: "abc" }),
      },
    });
    owner = await login(config.OWNER_DISCORD_ID);
    member = await login("100000000000000002");
    other = await login("100000000000000003");
    pending = await login("100000000000000004");
    for (const u of [member, other]) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("ย่อรูป แปลงเป็น WebP และตัดข้อมูลแฝง", async () => {
    const input = await photo();
    expect(input.includes("SECRET-LOCATION")).toBe(true);
    expect((await member.upload("banner", input, "image/jpeg")).statusCode).toBe(200);
    const res = await other.call("GET", `/api/images/${member.id}/banner`);
    expect(res.headers["content-type"]).toBe("image/webp");
    expect(res.headers["cache-control"]).toContain("private");
    const meta = await sharp(res.rawPayload).metadata();
    expect([meta.format, meta.width, meta.height, meta.exif]).toEqual(["webp", 1600, 400, undefined]);
    expect(res.rawPayload.includes("SECRET-LOCATION")).toBe(false);
    expect((await member.me()).profile.images.banner).toBeGreaterThan(0);
  });

  it("ปฏิเสธไฟล์ที่ไม่ใช่รูป SVG ใหญ่เกิน ต้นทางอื่น และคนที่ยังไม่เปิดใช้งาน", async () => {
    expect((await member.upload("banner", Buffer.from("not an image"))).statusCode).toBe(400);
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>1</script></svg>');
    expect((await member.upload("banner", svg)).statusCode).toBe(400);
    expect((await member.upload("banner", Buffer.alloc(6 * 1024 * 1024))).statusCode).toBe(413);
    expect((await member.upload("avatar", await photo())).statusCode).toBe(400);
    expect((await member.upload("banner", await photo(), "image/jpeg", "https://evil.test")).statusCode).toBe(403);
    expect((await pending.upload("banner", await photo(), "image/jpeg")).statusCode).toBe(403);
    expect((await pending.call("GET", `/api/images/${member.id}/banner`)).statusCode).toBe(403);
    expect((await app.inject(`/api/images/${member.id}/banner`)).statusCode).toBe(401);
  });

  it("บันทึกกรอบ เอฟเฟกต์ และลำดับบล็อก แล้วแสดงในทำเนียบ", async () => {
    const layout = ["teams", "cover", "roblox", "history"];
    expect((await member.call("PUT", "/api/me/profile", { frame: "gold", effect: "particles", layout })).statusCode).toBe(200);
    expect((await member.call("PUT", "/api/me/profile", { frame: "x", effect: "none", layout })).statusCode).toBe(400);
    const dup = ["teams", "teams", "roblox", "history"];
    expect((await member.call("PUT", "/api/me/profile", { frame: "none", effect: "none", layout: dup })).statusCode).toBe(400);
    const entry = (await other.call("GET", "/api/roster")).json().roster.find((p: any) => p.id === member.id);
    expect(entry).toMatchObject({ frame: "gold", effect: "particles", layout });
    expect(entry.images.banner).toBeGreaterThan(0);
  });

  it("ทีมงานลบรูปและซ่อนรูปโปรไฟล์ได้ คนทั่วไปหรือคนลำดับต่ำกว่าทำไม่ได้", async () => {
    expect((await other.call("DELETE", `/api/members/${member.id}/images/banner`)).statusCode).toBe(403);
    expect((await owner.call("DELETE", `/api/members/${member.id}/images/banner?reason=ไม่เหมาะสม`)).statusCode).toBe(200);
    expect((await other.call("GET", `/api/images/${member.id}/banner`)).statusCode).toBe(404);
    expect((await owner.call("DELETE", `/api/members/${member.id}/images/avatar`)).statusCode).toBe(200);
    expect((await member.me()).user.avatar).toBeNull();
    // ล็อกอินใหม่รูปที่ถูกซ่อนต้องไม่กลับมา
    expect((await (await login("100000000000000002")).me()).user.avatar).toBeNull();
    const roster = (await other.call("GET", "/api/roster")).json().roster;
    expect(roster.find((p: any) => p.id === member.id).avatarUrl).toBeNull();
    expect((await owner.call("POST", `/api/members/${member.id}/avatar/restore`)).statusCode).toBe(200);
    expect((await member.me()).user.avatar).toBe("abc");
    const [log] = await db.query("SELECT detail FROM audit_logs WHERE action='profile.image_removed' ORDER BY id LIMIT 1");
    expect(log!.detail).toEqual({ image: "ปกหลัก", reason: "ไม่เหมาะสม" });
  });

  it("ความเคลื่อนไหว: รวมล็อกอิน คำสั่งบอท และประวัติ เฉพาะผู้มีสิทธิ์", async () => {
    const syncer = createSyncer(db, robloxApi("", "1"));
    await handleCommand(db, syncer, { command: "เช็ก", actorDiscordId: "100000000000000002" });
    await handleCommand(db, syncer, { command: "ปลดล็อก", actorDiscordId: "100000000000000002", targetDiscordId: config.OWNER_DISCORD_ID, team: "กองทัพบก" });
    await owner.call("PATCH", `/api/members/${member.id}/rank`, { rankId: 3 });

    expect((await other.call("GET", `/api/members/${member.id}/activity`)).statusCode).toBe(403);
    const data = (await owner.call("GET", `/api/members/${member.id}/activity`)).json();
    expect(data.summary).toMatchObject({ logins30d: 2, botCommands30d: 2 });
    expect(data.summary.lastSeen).toBeTruthy();
    const actions = data.events.map((e: any) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["auth.login", "bot.command", "rank.change", "profile.image", "profile.update", "member.register"]));
    expect(data.events.find((e: any) => e.detail.command === "ปลดล็อก").detail.error).toContain("ไม่มีสิทธิ์");
    // กิจกรรมทั่วไปต้องไม่ไปปน Log หลังบ้าน (ซึ่งส่งเข้า Discord)
    expect((await db.query("SELECT 1 FROM audit_logs WHERE action LIKE 'auth.%' OR action LIKE 'bot.%'")).length).toBe(0);
  });
});
