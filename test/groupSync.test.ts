/** ซิงก์อัตโนมัติ การรวมรายการซ้ำ และตัวบอกเวอร์ชัน */
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import type { GroupApi } from "../src/server/services/groupApi.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";

const OWNER = "100000000000000001";
const config: Config = {
  NODE_ENV: "test",
  PORT: 0,
  BASE_URL: "http://localhost:5173",
  DATABASE_URL: "",
  DISCORD_CLIENT_ID: "x",
  DISCORD_CLIENT_SECRET: "x",
  OWNER_DISCORD_ID: OWNER,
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

const PRIVATE = "[OR-1] Private | พลทหาร";
const CAPTAIN = "[OF-3] Colonel | ร้อeเอก"; // พิมพ์ผิดแบบเดียวกับกลุ่มจริง
const MAJOR_GENERAL = "[OF-7] Brigadier General | พลตรี";

async function setup(listRoles: GroupApi["listRoles"]) {
  const db = await openDb("");
  await migrate(db);
  await seed(db);
  const userId = await upsertMember(db, { id: OWNER, name: "o", avatar: null }, OWNER);
  const sid = await createSession(db, userId);
  const group: GroupApi = {
    listRoles,
    getMembership: async () => null,
    listMemberships: async () => [],
    assignRole: async () => {},
    unassignRole: async () => {},
  };
  const app = await buildApp({
    db,
    config,
    roblox: robloxApi("", "1"),
    groupApi: group,
    autoGroupSync: true,
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const get = (url: string) => app.inject({ url, cookies: { sid } });
  const close = async () => {
    await app.close();
    await db.close();
  };
  return { db, app, get, userId, close };
}

describe("ซิงก์ยศอัตโนมัติ", () => {
  it("คำขอแรกซิงก์เอง ใช้ชื่อจริงในกลุ่ม รวมรายการซ้ำโดยสมาชิกไม่หาย", async () => {
    const listRoles = vi.fn(async () => [
      { id: "10", name: PRIVATE, rank: 1 },
      { id: "30", name: CAPTAIN, rank: 13 },
      { id: "40", name: MAJOR_GENERAL, rank: 17 },
    ]);
    const { db, get, userId, close } = await setup(listRoles);

    // ข้อมูลเดิม: ยศชื่อสั้นสองรายการที่เป็นยศเดียวกัน และบทบาทที่สร้างเองชื่อซ้ำ
    const one = async (sql: string, params: unknown[] = []) => (await db.query<{ id: number }>(sql, params))[0]!.id;
    const captain = await one("SELECT id FROM ranks WHERE name='ร้อยเอก'");
    const duplicate = await one("INSERT INTO ranks (name,sort_order) VALUES ('ร้อย เอก',10) RETURNING id");
    await db.query("UPDATE users SET rank_id=$2 WHERE id=$1", [userId, duplicate]);
    const addRole = async (name: string, level: number) => {
      const id = await one("INSERT INTO roles (name,level) VALUES ($1,$2) RETURNING id", [name, level]);
      await db.query("INSERT INTO user_roles (user_id,role_id) VALUES ($1,$2)", [userId, id]);
      return id;
    };
    const first = await addRole("พลตรี", 100);
    await addRole("พล ตรี", 100); // สิทธิ์เหมือนกัน: รวม
    await addRole("[OF-7] พลตรี", 600); // ลำดับต่างกัน: ห้ามรวม (กันได้สิทธิ์เพิ่ม)

    const res = await get("/api/ranks");
    expect(res.json().ranks.map((r: any) => r.name)).toEqual([PRIVATE, CAPTAIN, MAJOR_GENERAL]);
    expect(await db.query("SELECT rank_id FROM users WHERE id=$1", [userId])).toEqual([{ rank_id: captain }]);
    expect(await db.query("SELECT name FROM ranks WHERE id=$1", [captain])).toEqual([{ name: CAPTAIN }]);
    const custom = await db.query("SELECT r.id, r.name, r.level FROM roles r JOIN user_roles u ON u.role_id=r.id WHERE r.key IS NULL ORDER BY r.level");
    expect(custom).toEqual([
      { id: first, name: MAJOR_GENERAL, level: 100 },
      expect.objectContaining({ name: "[OF-7] พลตรี", level: 600 }),
    ]);
    // บทบาทระบบคงเดิม
    expect(await db.query("SELECT name FROM roles WHERE key='commander'")).toEqual([{ name: "ผู้บัญชาการสูงสุด" }]);

    await get("/api/me");
    await get("/api/ranks");
    expect(listRoles).toHaveBeenCalledTimes(1);
    await close();
  });

  it("Roblox ล้มเหลว: เว็บยังใช้งานได้ และไม่ยิงซ้ำทุกคำขอ", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const listRoles = vi.fn(async (): Promise<never> => {
      throw new Error("down");
    });
    const { get, close } = await setup(listRoles);
    expect((await get("/api/me")).statusCode).toBe(200);
    expect((await get("/api/ranks")).statusCode).toBe(200);
    expect(listRoles).toHaveBeenCalledTimes(1);
    await close();
    vi.restoreAllMocks();
  });

  it("/healthz บอกเวอร์ชันและ commit", async () => {
    const { app, close } = await setup(async () => []);
    const body = (await app.inject("/healthz")).json();
    expect(body).toEqual({ ok: true, version: expect.any(String), commit: expect.any(String) });
    await close();
  });
});
