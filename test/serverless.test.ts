import { generateKeyPairSync, sign } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createNotifier } from "../src/server/services/discordLog.js";
import { upsertMember } from "../src/server/services/auth.js";
import { seed } from "../src/server/services/permissions.js";
import { createSyncer } from "../src/server/services/teamSync.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicHex = publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
const OWNER = "100000000000000001";
const SOLDIER = "100000000000000002";

const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "777",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER,
  DISCORD_BOT_TOKEN: "",
  DISCORD_LOG_CHANNEL_ID: "",
  DISCORD_GUILD_ID: "900000000000000009",
  DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: publicHex,
  CRON_SECRET: "cron-secret-for-tests",
  GAME_LINK_SECRET: "",
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

const game = new Set<string>();
const roblox = {
  findUser: async () => null,
  getAbout: async () => "",
  readPlayerState: async () => ({ trainingDone: true, unlockedTeams: [...game] }),
  setTeam: async (_i: string, team: string, on: boolean) => void (on ? game.add(team) : game.delete(team)),
  publishTeam: async () => {},
};

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;
let tasks: Promise<unknown>[] = [];

function interaction(body: object, key = privateKey, extra: Record<string, string> = {}) {
  const payload = JSON.stringify(body);
  const timestamp = String(Math.floor(Date.now() / 1000));
  return app.inject({
    method: "POST",
    url: "/api/discord/interactions",
    payload,
    headers: {
      "content-type": "application/json",
      "x-signature-timestamp": timestamp,
      "x-signature-ed25519": sign(null, Buffer.from(timestamp + payload), key).toString("hex"),
      ...extra,
    },
  });
}
const command = (name: string, actor: string, options: object[] = [], guild = config.DISCORD_GUILD_ID) => ({
  type: 2,
  token: "tok",
  guild_id: guild,
  member: { user: { id: actor } },
  data: { name, options },
});

describe("HTTP Interactions, Cron และการจองงาน", () => {
  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    app = await buildApp({
      db,
      config,
      roblox,
      background: (t) => void tasks.push(t),
      discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
    });
    await upsertMember(db, { id: OWNER, name: "owner", avatar: null }, OWNER);
    const soldier = await upsertMember(db, { id: SOLDIER, name: "soldier", avatar: null }, OWNER);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'11','s','s')", [soldier]);
  });
  afterAll(async () => {
    vi.restoreAllMocks();
    await app.close();
    await db.close();
  });

  it("ตอบ PING และปฏิเสธลายเซ็นปลอมหรือข้อความที่ถูกแก้", async () => {
    expect((await interaction({ type: 1 })).json()).toEqual({ type: 1 });
    expect((await interaction({ type: 1 }, generateKeyPairSync("ed25519").privateKey)).statusCode).toBe(401);
    expect((await interaction({ type: 1 }, privateKey, { "x-signature-timestamp": "1" })).statusCode).toBe(401);
    expect((await app.inject({ method: "POST", url: "/api/discord/interactions", payload: { type: 1 } })).statusCode).toBe(401);
    // เส้นทางอื่นยังต้องมาจากหน้าเว็บของเราเท่านั้น
    expect((await app.inject({ method: "POST", url: "/auth/logout" })).statusCode).toBe(403);
  });

  it("คำสั่ง: ตอบรับทันทีแบบเห็นคนเดียว แล้วแก้ข้อความด้วยผลจริง", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}));
    const options = [{ name: "สมาชิก", value: SOLDIER }, { name: "สังกัด", value: "กองทัพบก" }];
    const res = await interaction(command("ปลดล็อก", OWNER, options));
    expect(res.json()).toEqual({ type: 5, data: { flags: 64 } });
    await Promise.all(tasks);
    expect(game.has("กองทัพบก")).toBe(true);
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toBe("https://discord.com/api/v10/webhooks/777/tok/messages/@original");
    expect(JSON.parse(init!.body as string).content).toContain("เรียบร้อย");

    tasks = [];
    await interaction(command("ล็อก", SOLDIER, options));
    await Promise.all(tasks);
    expect(JSON.parse(fetchMock.mock.calls.at(-1)![1]!.body as string).content).toContain("ไม่มีสิทธิ์");
    expect(game.has("กองทัพบก")).toBe(true);
    fetchMock.mockRestore();
  });

  it("เซิร์ฟเวอร์อื่นใช้ไม่ได้ และ autocomplete ค้นชื่อสังกัดได้", async () => {
    expect((await interaction(command("เช็ก", OWNER, [], "1"))).json().data.content).toContain("เฉพาะในเซิร์ฟเวอร์");
    const res = await interaction({ type: 4, data: { name: "ล็อก", options: [{ name: "สังกัด", value: "พราน", focused: true }] } });
    expect(res.json()).toEqual({ type: 8, data: { choices: [{ name: "กรมทหารพราน", value: "กรมทหารพราน" }] } });
  });

  it("cron ต้องมีรหัสถูกต้อง และขยับงานค้างได้โดยไม่ต้องมีตัวจับเวลา", async () => {
    expect((await app.inject("/api/cron")).statusCode).toBe(401);
    expect((await app.inject({ url: "/api/cron", headers: { authorization: "Bearer wrong-secret-value!!" } })).statusCode).toBe(401);
    game.delete("กองทัพบก"); // เกมเขียนทับ
    await db.query("UPDATE team_unlocks SET next_run_at=now() WHERE next_run_at IS NOT NULL");
    const res = await app.inject({ url: "/api/cron", headers: { authorization: `Bearer ${config.CRON_SECRET}` } });
    expect(res.statusCode).toBe(200);
    expect(game.has("กองทัพบก")).toBe(true);
  });

  it("หลายอินสแตนซ์หยิบงานเดียวกันพร้อมกัน ทำแค่ครั้งเดียว", async () => {
    await db.query("UPDATE team_unlocks SET next_run_at=now(), stage=0");
    const spy = vi.spyOn(roblox, "setTeam");
    await Promise.all([createSyncer(db, roblox).runDue(), createSyncer(db, roblox).runDue()]);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();

    await db.query("UPDATE audit_logs SET notified_at=NULL");
    const [{ n }] = (await db.query("SELECT count(*)::int AS n FROM audit_logs")) as [{ n: number }];
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}));
    const send = () => createNotifier(db, "token", "123456789012345678")();
    await Promise.all([send(), send()]);
    expect(fetchMock.mock.calls.length).toBe(Math.min(n, 10));
    expect(new Set(fetchMock.mock.calls.map((c) => c[1]!.body)).size).toBeGreaterThan(0);
    const [left] = await db.query("SELECT count(*)::int AS n FROM audit_logs WHERE notified_at IS NULL");
    expect(left!.n).toBe(Math.max(0, n - 10));
    fetchMock.mockRestore();
  });
});
