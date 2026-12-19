import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { seed } from "../src/server/services/permissions.js";
import { parsePlayerState } from "../src/server/services/roblox.js";
import { MAX_FAILED } from "../src/server/services/robloxLogin.js";

const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "x",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: "100000000000000001",
  ROBLOX_API_KEY: "",
  DISCORD_BOT_TOKEN: "",
  DISCORD_GUILD_ID: "900000000000000001",
  DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "",
  CRON_SECRET: "",
  GAME_LINK_SECRET: "",
  DISCORD_LOG_CHANNEL_ID: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

const about: Record<string, string> = {};
const ids: Record<string, string> = { Soldier: "11", Other: "22", Third: "33", Fourth: "44" };
const PASS = "ค่ายทหาร-1234";

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let ip = 0;

class Browser {
  jar: Record<string, string> = {};
  // คนละ IP เพื่อไม่ให้ rate limit ของเทสต์อื่นมาปน
  remoteAddress = `10.0.0.${++ip}`;
  async call(method: "GET" | "POST" | "DELETE", url: string, payload?: object) {
    const res = await app.inject({ method, url, payload, cookies: this.jar, remoteAddress: this.remoteAddress, headers: { origin: config.BASE_URL } });
    for (const c of res.cookies) if (c.value) this.jar[c.name] = c.value; else delete this.jar[c.name];
    return res;
  }
  async me() { return (await this.call("GET", "/api/me")).json(); }
  async register(username: string, password = PASS) {
    const start = (await this.call("POST", "/auth/roblox/start", { username })).json();
    about[start.robloxId] = `hi ${start.code}`;
    return this.call("POST", "/auth/roblox/finish", { password });
  }
  async discord(id: string, link = false) {
    await this.call("GET", `/auth/discord${link ? "?link=1" : ""}`);
    return this.call("GET", `/auth/discord/callback?code=${id}&state=${this.jar.oauth_state}`);
  }
}

beforeAll(async () => {
  db = await openDb("");
  await migrate(db);
  await seed(db);
  app = await buildApp({
    db,
    config,
    discord: {
      authorizeUrl: (state) => `https://discord.test/?state=${state}`,
      exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null, inGuild: true }),
    },
    roblox: {
      setTeam: async () => {},
      publishTeam: async () => {},
      findUser: async (name) => {
        const key = Object.keys(ids).find((k) => k.toLowerCase() === name.toLowerCase());
        return key ? { id: ids[key]!, name: key, displayName: key } : null;
      },
      getAbout: async (id) => about[id] ?? "",
      readPlayerState: async () => parsePlayerState({ BasicTrainingDone: true }),
    },
  });
});
afterAll(async () => {
  await app.close();
  await db.close();
});

describe("เข้าเว็บด้วย Roblox", () => {
  it("ต้องมีคำใน About ก่อน แล้วสมัครได้ แต่ยังรอเปิดใช้งานเพราะไม่อยู่ใน Discord", async () => {
    const a = new Browser();
    expect((await a.call("POST", "/auth/roblox/start", { username: "nobody" })).statusCode).toBe(404);
    expect((await a.call("POST", "/auth/roblox/start", { username: "soldier" })).statusCode).toBe(200);
    expect((await a.call("POST", "/auth/roblox/finish", { password: PASS })).statusCode).toBe(409);
    expect((await a.call("GET", "/api/me")).statusCode).toBe(401);
    expect((await a.register("soldier", "short")).statusCode).toBe(400);
    expect((await a.register("soldier")).json()).toEqual({ ok: true, isNew: true });
    const me = await a.me();
    expect(me.user).toMatchObject({ discordId: null, name: "Soldier", status: "pending" });
    expect(me.roblox).toMatchObject({ robloxId: "11", trainingDone: true, hasPassword: true });
  });

  it("รหัสคำของเบราว์เซอร์หนึ่งใช้กับอีกเบราว์เซอร์ไม่ได้", async () => {
    const victim = new Browser();
    const code = (await victim.call("POST", "/auth/roblox/start", { username: "Soldier" })).json().code;
    about["11"] = code;
    const thief = new Browser();
    expect((await thief.call("POST", "/auth/roblox/finish", { password: PASS })).statusCode).toBe(409);
    await thief.call("POST", "/auth/roblox/start", { username: "Soldier" });
    expect((await thief.call("POST", "/auth/roblox/finish", { password: PASS })).statusCode).toBe(409);
  });

  it("ล็อกอินด้วยชื่อและรหัสผ่าน รหัสผิดหรือไม่มีบัญชีตอบเหมือนกัน", async () => {
    const b = new Browser();
    const bad = await b.call("POST", "/auth/roblox/login", { username: "Soldier", password: "wrongwrong" });
    const none = await b.call("POST", "/auth/roblox/login", { username: "ghost", password: "wrongwrong" });
    expect([bad.statusCode, none.statusCode]).toEqual([401, 401]);
    expect(bad.json()).toEqual(none.json());
    expect((await b.call("POST", "/auth/roblox/login", { username: "SOLDIER", password: PASS })).statusCode).toBe(200);
    expect((await b.me()).user.name).toBe("Soldier");
  });

  it("ตั้งรหัสใหม่ได้บัญชีเดิม และเครื่องเก่าหลุด", async () => {
    const old = new Browser();
    await old.call("POST", "/auth/roblox/login", { username: "Soldier", password: PASS });
    const id = (await old.me()).user.id;
    const fresh = new Browser();
    expect((await fresh.register("Soldier", "new-password")).json().isNew).toBe(false);
    expect((await fresh.me()).user.id).toBe(id);
    expect((await old.call("GET", "/api/me")).statusCode).toBe(401);
    expect((await old.call("POST", "/auth/roblox/login", { username: "Soldier", password: PASS })).statusCode).toBe(401);
  });

  it("เดารหัสพร้อมกันหลายครั้งแล้วถูกพัก แม้ใส่รหัสถูกก็ยังเข้าไม่ได้จนครบเวลา", async () => {
    await new Browser().register("Other");
    await Promise.all(Array.from({ length: MAX_FAILED }, () => new Browser().call("POST", "/auth/roblox/login", { username: "Other", password: "guess-guess" })));
    const c = new Browser();
    expect((await c.call("POST", "/auth/roblox/login", { username: "Other", password: PASS })).statusCode).toBe(401);
    await db.query("UPDATE roblox_credentials SET locked_until = now() - interval '1 second' WHERE locked_until IS NOT NULL");
    expect((await c.call("POST", "/auth/roblox/login", { username: "Other", password: PASS })).statusCode).toBe(200);
  });

  it("เชื่อม Discord ภายหลังแล้วเปิดใช้งานเอง และเข้าด้วย Discord ได้บัญชีเดิม", async () => {
    const a = new Browser();
    await a.call("POST", "/auth/roblox/login", { username: "Soldier", password: "new-password" });
    const id = (await a.me()).user.id;
    expect((await a.discord("100000000000000005", true)).headers.location).toBe("/?linked=1");
    expect((await a.me()).user).toMatchObject({ id, discordId: "100000000000000005", status: "active" });
    const d = new Browser();
    await d.discord("100000000000000005");
    expect((await d.me()).user.id).toBe(id);
  });

  it("Discord ที่มีบัญชีอยู่แล้ว: รวมบัญชีที่ยังรอเข้ากับบัญชีเดิม แต่ไม่ทับบัญชีที่เชื่อม Roblox แล้ว", async () => {
    const d = new Browser();
    await d.discord("100000000000000006");
    const id = (await d.me()).user.id;
    const r = new Browser();
    await r.register("Third");
    expect((await r.discord("100000000000000006", true)).headers.location).toBe("/?linked=1");
    expect((await r.me()).user.id).toBe(id);
    expect((await r.call("POST", "/auth/roblox/login", { username: "Third", password: PASS })).statusCode).toBe(200);

    const s = new Browser();
    await s.register("Fourth");
    expect((await s.discord("100000000000000006", true)).headers.location).toBe("/?error=linktaken");
    expect((await s.me()).user).toMatchObject({ name: "Fourth", discordId: null });
  });

  it("ทีมงานถอด Roblox ของคนที่ไม่มี Discord ไม่ได้ ถ้าถอดได้รหัสผ่านต้องหายด้วย", async () => {
    const owner = new Browser();
    await owner.discord(config.OWNER_DISCORD_ID);
    const list = (await owner.call("GET", "/api/members")).json().members as { id: number; robloxName: string; discordId: string | null }[];
    const pick = (name: string) => list.find((m) => m.robloxName === name)!;
    expect(pick("Fourth").discordId).toBeNull();
    expect((await owner.call("DELETE", `/api/members/${pick("Fourth").id}/roblox`)).statusCode).toBe(409);
    expect((await owner.call("DELETE", `/api/members/${pick("Third").id}/roblox`)).statusCode).toBe(200);
    expect(await db.query("SELECT 1 FROM roblox_credentials WHERE user_id=$1", [pick("Third").id])).toHaveLength(0);
  });

  it("คนที่เข้าด้วย Discord ตั้งรหัสครั้งแรกได้หลังเชื่อม Roblox และตั้งซ้ำไม่ได้", async () => {
    const d = new Browser();
    await d.discord("100000000000000006");
    expect((await d.call("POST", "/api/me/password", { password: PASS })).statusCode).toBe(409);
    await d.call("POST", "/api/me/roblox/start", { username: "Third" });
    about["33"] = (await d.me()).pendingLink.code;
    await d.call("POST", "/api/me/roblox/verify");
    expect((await d.call("POST", "/api/me/password", { password: PASS })).statusCode).toBe(200);
    expect((await d.call("POST", "/api/me/password", { password: "another-one" })).statusCode).toBe(409);
    expect((await new Browser().call("POST", "/auth/roblox/login", { username: "Third", password: PASS })).statusCode).toBe(200);
  });
});
