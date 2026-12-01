import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { createNotifier, formatLog } from "../src/server/services/discordLog.js";
import { ActionError } from "../src/server/services/errors.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";
import { createSyncer, MAX_ATTEMPTS, type TeamSyncer } from "../src/server/services/teamSync.js";

const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "x",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: "100000000000000001",
  DISCORD_BOT_TOKEN: "",
  DISCORD_GUILD_ID: "",
  DISCORD_TRAINING_CHANNEL_ID: "",
  DISCORD_PUBLIC_KEY: "",
  CRON_SECRET: "",
  GAME_LINK_SECRET: "",
  DISCORD_LOG_CHANNEL_ID: "",
  ROBLOX_API_KEY: "",
  ROBLOX_UNIVERSE_ID: "1",
  DISCORD_RANK_CHANNEL_ID: "",
  ROBLOX_GROUP_ID: "1073699718",
  ROBLOX_GROUP_API_KEY: "",
};

// แมพปลอม
const game = new Set<string>();
const published: unknown[] = [];
let down = false;
const roblox = {
  findUser: async () => null,
  getAbout: async () => "",
  readPlayerState: async () => ({ trainingDone: true, unlockedTeams: [...game] }),
  setTeam: async (_id: string, team: string, on: boolean) => {
    if (down) throw new ActionError(502, "Roblox ล่ม");
    if (on) game.add(team);
    else game.delete(team);
  },
  publishTeam: async (_id: string, team: string, on: boolean) => void published.push([team, on]),
};

let db: Db;
let syncer: TeamSyncer;
let app: Awaited<ReturnType<typeof buildApp>>;

async function login(discordId: string) {
  const start = await app.inject("/auth/discord");
  const state = start.cookies.find((c) => c.name === "oauth_state")!.value;
  const res = await app.inject({ url: `/auth/discord/callback?code=${discordId}&state=${state}`, cookies: { oauth_state: state } });
  const sid = res.cookies.find((c) => c.name === "sid")!.value;
  const call = (method: "GET" | "POST", url: string, payload?: object) =>
    app.inject({ method, url, payload, cookies: { sid }, headers: { origin: config.BASE_URL } });
  return { call, id: (await call("GET", "/api/me")).json().user.id as number };
}

const job = async (team: string) => (await db.query("SELECT * FROM team_unlocks WHERE team_name=$1", [team]))[0]!;
const makeDue = () => db.query("UPDATE team_unlocks SET next_run_at=now() WHERE next_run_at IS NOT NULL");

describe("ปลดล็อกสังกัดและซิงก์", () => {
  let owner: Awaited<ReturnType<typeof login>>;
  let member: Awaited<ReturnType<typeof login>>;
  const set = (who: typeof owner, target: number, team: string, unlocked: boolean) =>
    who.call("POST", `/api/members/${target}/teams`, { team, unlocked });

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    syncer = createSyncer(db, roblox);
    app = await buildApp({
      db,
      config,
      roblox,
      syncer,
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    owner = await login(config.OWNER_DISCORD_ID);
    member = await login("100000000000000002");
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("ต้องเชื่อม Roblox ก่อน / ไม่มีสิทธิ์สั่งไม่ได้ / ชื่อสังกัดต้องมีจริง", async () => {
    expect((await set(owner, member.id, "กองทัพบก", true)).statusCode).toBe(409);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'11','soldier','S')", [member.id]);
    expect((await set(member, member.id, "กองทัพบก", true)).statusCode).toBe(403);
    expect((await set(owner, member.id, "นักโทษ", true)).statusCode).toBe(400);
  });

  it("ปลดล็อกแล้วเขียนเข้าแมพ ส่งข้อความ อัปเดตสำเนา และมี Log", async () => {
    const res = await set(owner, member.id, "กองทัพบก", true);
    expect(res.json()).toMatchObject({ status: "synced", error: null });
    expect(game.has("กองทัพบก")).toBe(true);
    expect(published).toContainEqual(["กองทัพบก", true]);
    const members = (await owner.call("GET", "/api/members?q=soldier")).json().members;
    expect(members[0].unlockedTeams).toEqual(["กองทัพบก"]);
    const logs = (await owner.call("GET", "/api/logs")).json().logs;
    expect(logs[0]).toMatchObject({ action: "team.unlock", detail: { team: "กองทัพบก" } });
  });

  it("เกมเขียนทับ -> รอบตรวจซ้ำเขียนกลับ และตรวจครบแล้วหยุด", async () => {
    game.delete("กองทัพบก");
    await makeDue();
    await syncer.runDue();
    expect(game.has("กองทัพบก")).toBe(true);
    for (let i = 0; i < 6; i++) {
      await makeDue();
      await syncer.runDue();
    }
    expect((await job("กองทัพบก")).next_run_at).toBeNull();
  });

  it("Roblox ล่ม -> เก็บไว้ลองใหม่ สำเร็จเมื่อกลับมา", async () => {
    down = true;
    expect((await set(owner, member.id, "กรมทหารพราน", true)).json()).toMatchObject({ status: "pending", error: "Roblox ล่ม" });
    down = false;
    await makeDue();
    await syncer.runDue();
    expect((await job("กรมทหารพราน")).status).toBe("synced");
    expect(game.has("กรมทหารพราน")).toBe(true);
  });

  it("ลองครบแล้วยังไม่ได้ -> สถานะล้มเหลว; คำสั่งใหม่ทับคำสั่งเก่า", async () => {
    down = true;
    await set(owner, member.id, "หน่วยรบพิเศษ", true);
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      await makeDue();
      await syncer.runDue();
    }
    expect(await job("หน่วยรบพิเศษ")).toMatchObject({ status: "failed", next_run_at: null });
    down = false;
    expect((await set(owner, member.id, "หน่วยรบพิเศษ", false)).json().status).toBe("synced");
    expect(await job("หน่วยรบพิเศษ")).toMatchObject({ unlocked: false, version: 2 });
  });
});

describe("บอร์ดบริหาร (900+) กับการปลดล็อกสังกัด", () => {
  type User = Awaited<ReturnType<typeof login>>;
  let owner: User, board: User, peer: User, commander: User, low: User;
  const set = (who: User, target: User, unlocked: boolean) =>
    who.call("POST", `/api/members/${target.id}/teams`, { team: "กองทัพบก", unlocked });

  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    syncer = createSyncer(db, roblox);
    app = await buildApp({
      db,
      config,
      roblox,
      syncer,
      discord: {
        authorizeUrl: (state) => `https://discord.test/?state=${state}`,
        exchange: async (code) => ({ id: code, name: `user${code.slice(-1)}`, avatar: null }),
      },
    });
    owner = await login(config.OWNER_DISCORD_ID);
    board = await login("100000000000000002");
    peer = await login("100000000000000003");
    commander = await login("100000000000000004");
    low = await login("100000000000000005");
    // บทบาทต่ำกว่า 800 ที่มีสิทธิ์ปลด/ล็อก
    const [role] = await db.query("INSERT INTO roles (name,level,color) VALUES ('ต่ำกว่าเกณฑ์',799,'#000000') RETURNING id");
    await db.query("INSERT INTO role_permissions VALUES ($1,'team.unlock'), ($1,'team.lock')", [role!.id]);
    await db.query("INSERT INTO user_roles (user_id,role_id) VALUES ($1,$2)", [low.id, role!.id]);
    let robloxId = 20;
    for (const [user, key] of [[owner, null], [board, "board"], [peer, "board"], [commander, "commander"], [low, null]] as const) {
      await db.query("UPDATE users SET status='active' WHERE id=$1", [user.id]);
      if (key) await db.query("INSERT INTO user_roles (user_id,role_id) SELECT $1,id FROM roles WHERE key=$2", [user.id, key]);
      await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,$2,$3,$3)", [user.id, String(robloxId++), `p${robloxId}`]);
    }
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("ปลดล็อกและล็อกของตัวเองได้", async () => {
    expect((await set(board, board, true)).statusCode).toBe(200);
    expect((await set(board, board, false)).statusCode).toBe(200);
  });

  it("ปลดล็อกให้บอร์ดด้วยกันและเจ้าของเว็บได้ แต่ล็อกของเขาไม่ได้", async () => {
    for (const target of [peer, owner, commander]) expect((await set(board, target, true)).statusCode).toBe(200);
    for (const target of [peer, owner]) expect((await set(board, target, false)).statusCode).toBe(403);
    expect((await set(board, commander, false)).statusCode).toBe(200); // ลำดับต่ำกว่า ล็อกได้ตามเดิม
  });

  it("ผู้บัญชาการสูงสุดปลดล็อกและล็อกของตัวเองได้ แต่ยังสั่งคนสูงกว่าไม่ได้", async () => {
    expect((await set(commander, commander, true)).statusCode).toBe(200);
    expect((await set(commander, commander, false)).statusCode).toBe(200);
    expect((await set(commander, board, true)).statusCode).toBe(403);
    expect((await set(commander, owner, false)).statusCode).toBe(403);
  });

  it("ต่ำกว่า 800 ยังปรับของตัวเองไม่ได้", async () => {
    expect((await set(low, low, true)).statusCode).toBe(403);
    expect((await set(low, low, false)).statusCode).toBe(403);
  });

  it("บอร์ดที่ถูกระงับใช้สิทธิ์ไม่ได้", async () => {
    await db.query("UPDATE users SET status='suspended' WHERE id=$1", [peer.id]);
    expect([401, 403]).toContain((await set(peer, peer, true)).statusCode);
  });
});

describe("เขียน DataStore ผ่าน Open Cloud", () => {
  afterEach(() => vi.restoreAllMocks());
  const entry = { value: { Money: 50, Titles: [], UnlockedTeams: { ก: true } }, etag: "e1", users: ["users/5"], attributes: { a: 1 } };

  it("แก้เฉพาะสังกัด ข้อมูลอื่น users attributes คงเดิม ส่ง etag และลองใหม่เมื่อชนกัน", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json(entry))
      .mockResolvedValueOnce(new Response("", { status: 409 }))
      .mockResolvedValueOnce(Response.json({ ...entry, value: { ...entry.value, Money: 60 }, etag: "e2" }))
      .mockResolvedValueOnce(Response.json({}));
    await robloxApi("k", "99").setTeam("5", "ข", true);
    const patch = fetchMock.mock.calls[3]![1]!;
    expect(patch.method).toBe("PATCH");
    expect(JSON.parse(patch.body as string)).toEqual({
      value: { Money: 60, Titles: [], UnlockedTeams: { ก: true, ข: true } },
      etag: "e2",
      users: ["users/5"],
      attributes: { a: 1 },
    });
  });

  it("ไม่เขียนถ้าค่าตรงอยู่แล้ว หรือข้อมูลมีรูปแบบผิด", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(entry));
    await robloxApi("k", "99").setTeam("5", "ก", true);
    fetchMock.mockResolvedValueOnce(Response.json({ value: "พัง" }));
    await expect(robloxApi("k", "99").setTeam("5", "ก", true)).rejects.toThrow("รูปแบบ");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("ยังไม่มีข้อมูล -> ใช้ create และส่งข้อความตามรูปแบบที่แมพรับ", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("", { status: 404 }))
      .mockResolvedValueOnce(Response.json({}))
      .mockResolvedValueOnce(Response.json({}));
    const api = robloxApi("k", "99");
    await api.setTeam("5", "ก", true);
    expect(fetchMock.mock.calls[1]![0]).toBe("https://apis.roblox.com/cloud/v2/universes/99/data-stores/PlayerData/entries?id=5");
    await api.publishTeam("5", "ก", false);
    expect(fetchMock.mock.calls[2]![0]).toBe("https://apis.roblox.com/cloud/v2/universes/99:publishMessage");
    const body = JSON.parse(fetchMock.mock.calls[2]![1]!.body as string);
    expect(body.topic).toBe("TeamUnlock");
    expect(JSON.parse(body.message)).toEqual({ userId: 5, team: "ก", unlocked: false });
  });
});

describe("Log เข้า Discord", () => {
  afterEach(() => vi.restoreAllMocks());

  it("ชื่อผู้ใช้กลายเป็น mention หรือลิงก์ไม่ได้", () => {
    const text = formatLog({ id: 1, action: "role.assign", source: "web", detail: { role: "x" }, actor: "@everyone [คลิก](http://x)", target: null });
    expect(text).not.toContain("@everyone [");
    expect(text).not.toContain("](");
  });

  it("ส่งครั้งเดียว ไม่ส่งซ้ำ", async () => {
    const db = await openDb("");
    await migrate(db);
    await db.query("INSERT INTO audit_logs (source,action) VALUES ('web','member.register')");
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json({}));
    const flush = createNotifier(db, "token", "123456789012345678");
    await flush();
    await flush();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await db.close();
  });
});
