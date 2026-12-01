import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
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

const RANGER = "กรมทหารพราน";
const MEDIC = "กรมแพทย์ทหารบก";
const path = (team: string) => `/api/regiments/${encodeURIComponent(team)}`;

let db: Db;
let app: Awaited<ReturnType<typeof buildApp>>;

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

const roleId = async (key: string) => (await db.query<{ id: number }>("SELECT id FROM roles WHERE key=$1", [key]))[0]!.id;
const assignTeam = (who: User, target: number, team: string | null) => who.call("PUT", `/api/members/${target}/regiment`, { team });
const give = async (who: User, target: number, key: string, team?: string) =>
  who.call("POST", `/api/members/${target}/roles`, { roleId: await roleId(key), team });
const rank = (who: User, target: number, rankId: number) => who.call("PATCH", `/api/members/${target}/rank`, { rankId });
const announce = (who: User, team: string | null, title = "ข่าว") =>
  who.call("POST", "/api/announcements", { title, body: "x", category: "news", pinned: false, team });

describe("ศูนย์บัญชาการกรม", () => {
  let owner: User, commander: User, chief: User, medicChief: User, soldier: User, medic: User, free: User;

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
    for (let i = 1; i <= 7; i++) users.push(await login(`10000000000000000${i}`));
    [owner, commander, chief, medicChief, soldier, medic, free] = users as [User, User, User, User, User, User, User];
    for (const u of users.slice(1)) await owner.call("PATCH", `/api/members/${u.id}/status`, { status: "active" });
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'5','s','s')", [soldier.id]);
  });
  afterAll(async () => {
    await app.close();
    await db.close();
  });

  it("ผู้บัญชาการสูงสุดมีคนเดียว เจ้ากรมต้องระบุกรมและมีกรมละคน", async () => {
    expect((await give(owner, commander.id, "commander")).statusCode).toBe(200);
    expect((await give(owner, free.id, "commander")).statusCode).toBe(409);
    expect((await give(owner, free.id, "commander", RANGER)).statusCode).toBe(409);
    expect((await give(owner, chief.id, "chief")).statusCode).toBe(409);
    expect((await give(owner, chief.id, "chief", RANGER)).statusCode).toBe(200);
    expect((await give(owner, free.id, "chief", RANGER)).statusCode).toBe(409);
    expect((await give(owner, medicChief.id, "chief", MEDIC)).statusCode).toBe(200);
    const list = (await soldier.call("GET", "/api/regiments")).json();
    expect(list.commander.id).toBe(commander.id);
    expect(list.regiments.find((r: any) => r.team === RANGER).chief.id).toBe(chief.id);
  });

  it("สังกัดหลักคนละกรม: ผู้บัญชาการย้ายได้ทุกกรม เจ้ากรมไม่มีสิทธิ์จนกว่าจะเปิดให้", async () => {
    expect((await assignTeam(chief, soldier.id, RANGER)).statusCode).toBe(403);
    expect((await assignTeam(commander, soldier.id, RANGER)).statusCode).toBe(200);
    expect((await assignTeam(commander, medic.id, MEDIC)).statusCode).toBe(200);
    expect((await assignTeam(commander, owner.id, RANGER)).statusCode).toBe(403);
    const detail = (await soldier.call("GET", path(RANGER))).json();
    expect(detail.members.map((m: any) => m.id)).toEqual([soldier.id]);
    expect(detail.members[0]).toMatchObject({ canUnlock: false, canLock: false, canRemove: false });
    expect(detail.can).toEqual({ announce: false, assign: false, emblem: false });
  });

  it("เจ้ากรมปลดล็อกได้เฉพาะกรมตัวเอง และสั่งผู้บัญชาการหรือเจ้ากรมอื่นไม่ได้", async () => {
    const unlock = (target: number, team: string) => chief.call("POST", `/api/members/${target}/teams`, { team, unlocked: true });
    expect((await unlock(soldier.id, RANGER)).statusCode).toBe(200);
    expect((await unlock(soldier.id, MEDIC)).statusCode).toBe(403);
    expect((await unlock(commander.id, RANGER)).statusCode).toBe(403);
    expect((await unlock(medicChief.id, RANGER)).statusCode).toBe(403);
    expect((await chief.call("GET", path(RANGER))).json().members[0]).toMatchObject({ canUnlock: true, canRemove: false, unlocked: true });
  });

  it("ประกาศกรม: เจ้ากรมจัดการได้เฉพาะกรมตัวเอง และไม่ปนกับประกาศรวม", async () => {
    expect((await announce(chief, null)).statusCode).toBe(403);
    expect((await announce(chief, MEDIC)).statusCode).toBe(403);
    const own = await announce(chief, RANGER, "ฝึกพราน");
    expect(own.statusCode).toBe(200);
    const global = (await announce(owner, null, "ข่าวรวม")).json().id;
    // ย้ายประกาศรวมเข้ากรมตัวเองเพื่อยึด หรือย้ายของตัวเองออกไปเป็นประกาศรวม ทำไม่ได้
    const edit = (id: number, team: string | null) =>
      chief.call("PUT", `/api/announcements/${id}`, { title: "y", body: "y", category: "news", pinned: false, team });
    expect((await edit(global, RANGER)).statusCode).toBe(403);
    expect((await edit(own.json().id, null)).statusCode).toBe(403);
    expect((await chief.call("DELETE", `/api/announcements/${global}`)).statusCode).toBe(403);
    expect((await medicChief.call("DELETE", `/api/announcements/${own.json().id}`)).statusCode).toBe(403);

    const titles = async (query: string) =>
      (await soldier.call("GET", `/api/announcements${query}`)).json().announcements.map((a: any) => a.title);
    expect(await titles("")).toEqual(["ข่าวรวม"]);
    expect(await titles(`?team=${encodeURIComponent(RANGER)}`)).toEqual(["ฝึกพราน"]);
  });

  it("เจ้าของเปิดสิทธิ์เพิ่มให้เจ้ากรมได้ และสิทธิ์นั้นยังจำกัดอยู่ในกรม", async () => {
    const chiefRole = (await owner.call("GET", "/api/roles")).json().roles.find((r: any) => r.key === "chief");
    const res = await owner.call("PUT", `/api/roles/${chiefRole.id}`, {
      name: "เปลี่ยนชื่อไม่ได้",
      level: 1,
      color: chiefRole.color,
      permissions: [...chiefRole.permissions, "regiment.assign", "rank.change", "member.suspend"],
    });
    expect(res.statusCode).toBe(200);
    expect((await db.query("SELECT name,level FROM roles WHERE id=$1", [chiefRole.id]))[0]).toEqual({ name: "เจ้ากรม", level: 500 });

    expect((await assignTeam(chief, free.id, RANGER)).statusCode).toBe(200);
    expect((await assignTeam(chief, medic.id, RANGER)).statusCode).toBe(403); // ดึงคนกรมอื่นไม่ได้
    expect((await assignTeam(chief, free.id, MEDIC)).statusCode).toBe(403);
    expect((await assignTeam(chief, free.id, null)).statusCode).toBe(200);
    const candidates = (await chief.call("GET", `${path(RANGER)}/candidates`)).json().candidates.map((c: any) => c.id);
    expect(candidates).toContain(free.id);
    expect(candidates).not.toContain(medic.id);
    expect(candidates).not.toContain(commander.id);

    // เลื่อนยศ: เฉพาะคนในกรม และต่ำกว่ายศของเจ้ากรมเอง
    await rank(owner, chief.id, 10);
    expect((await rank(chief, soldier.id, 5)).statusCode).toBe(200);
    expect((await rank(chief, soldier.id, 10)).statusCode).toBe(403);
    expect((await rank(chief, soldier.id, 16)).statusCode).toBe(403);
    expect((await rank(chief, medic.id, 2)).statusCode).toBe(403);
    // สิทธิ์ที่ใช้เฉพาะกรมไม่ได้ (ระงับสมาชิก) ไม่มีผล
    expect((await chief.call("PATCH", `/api/members/${soldier.id}/status`, { status: "suspended" })).statusCode).toBe(403);
  });

  it("ตรากรม: เฉพาะผู้มีสิทธิ์ตั้งค่าระบบ และเก็บเป็น 256x256", async () => {
    const png = await sharp({ create: { width: 600, height: 300, channels: 4, background: "#ff0000" } }).png().toBuffer();
    expect((await chief.upload(`${path(RANGER)}/emblem`, png)).statusCode).toBe(403);
    expect((await owner.upload(`${path(RANGER)}/emblem`, png)).statusCode).toBe(200);
    const res = await soldier.call("GET", `${path(RANGER)}/emblem`);
    const meta = await sharp(res.rawPayload).metadata();
    expect([meta.format, meta.width, meta.height]).toEqual(["webp", 256, 256]);
    expect((await soldier.call("GET", "/api/regiments/ไม่มีจริง")).statusCode).toBe(400);
  });

  it("ถูกถอดจากตำแหน่งแล้วหมดอำนาจ", async () => {
    const team = encodeURIComponent(RANGER);
    expect((await owner.call("DELETE", `/api/members/${chief.id}/roles/${await roleId("chief")}?team=${team}`)).statusCode).toBe(200);
    expect((await announce(chief, RANGER)).statusCode).toBe(403);
  });
});

describe("อัปเกรดฐานข้อมูลเดิม", () => {
  it("บทบาทที่สร้างเองชื่อซ้ำกับบทบาทระบบใหม่ ไม่ทำให้เซิร์ฟเวอร์เปิดไม่ขึ้น", async () => {
    const old = await openDb("");
    await migrate(old);
    await old.query("INSERT INTO roles (name,level) VALUES ('เจ้ากรม', 100)");
    const { readFile } = await import("node:fs/promises");
    const sql = await readFile(new URL("../migrations/007_regiments.sql", import.meta.url), "utf8");
    await old.exec(sql.slice(sql.indexOf("-- กันชน"), sql.indexOf("INSERT INTO permissions")));
    await seed(old);
    const names = (await old.query<{ name: string }>("SELECT name FROM roles ORDER BY name")).map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(["เจ้ากรม", "เจ้ากรม (เดิม)", "ผู้บัญชาการสูงสุด"]));
    await old.close();
  });
});
