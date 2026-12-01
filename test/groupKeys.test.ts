/** กลุ่มกับแมพอยู่คนละบัญชี: คีย์ของใครต้องใช้กับ API ของฝั่งนั้นเท่านั้น */
import { describe, expect, it, vi } from "vitest";
import { buildApp } from "../src/server/app.js";
import type { Config } from "../src/server/config.js";
import { migrate, openDb } from "../src/server/db/index.js";
import { createSession, upsertMember } from "../src/server/services/auth.js";
import { seed } from "../src/server/services/permissions.js";
import { robloxApi } from "../src/server/services/roblox.js";

const OWNER = "100000000000000001";

async function keysUsed(mapKey: string, groupKey: string) {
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
    ROBLOX_API_KEY: mapKey,
    ROBLOX_UNIVERSE_ID: "555",
    DISCORD_RANK_CHANNEL_ID: "",
    ROBLOX_GROUP_ID: "1073699718",
    ROBLOX_GROUP_API_KEY: groupKey,
  };
  const db = await openDb("");
  await migrate(db);
  await seed(db);
  const sid = await createSession(db, await upsertMember(db, { id: OWNER, name: "o", avatar: null }, OWNER));
  const app = await buildApp({
    db,
    config,
    roblox: robloxApi(config.ROBLOX_API_KEY, config.ROBLOX_UNIVERSE_ID),
    discord: { authorizeUrl: (s) => s, exchange: async () => ({ id: "1", name: "a", avatar: null }) },
  });
  const seen: { url: string; key: string }[] = [];
  const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
    seen.push({ url: String(url), key: (init?.headers as Record<string, string>)?.["x-api-key"] ?? "" });
    return Response.json({ groupRoles: [{ id: "10", displayName: "[OR-1] Private | พลทหาร", rank: 1 }], value: {} });
  });
  expect((await app.inject({ url: "/api/group", cookies: { sid } })).statusCode).toBe(200);
  expect((await app.inject({ url: "/api/game/catalog", cookies: { sid } })).statusCode).toBe(200);
  fetchMock.mockRestore();
  await app.close();
  await db.close();
  const pick = (part: string) => [...new Set(seen.filter((s) => s.url.includes(part) && s.key).map((s) => s.key))];
  return { group: pick("/cloud/v2/groups/"), universe: pick("/cloud/v2/universes/") };
}

describe("คีย์ของกลุ่มและของแมพ", () => {
  it("มีคีย์กลุ่ม: กลุ่มใช้คีย์กลุ่ม แมพใช้คีย์แมพ ไม่ปนกัน", async () => {
    expect(await keysUsed("MAP-KEY", "GROUP-KEY")).toEqual({ group: ["GROUP-KEY"], universe: ["MAP-KEY"] });
  });

  it("ไม่มีคีย์กลุ่ม: ใช้คีย์แมพแทน", async () => {
    expect(await keysUsed("MAP-KEY", "")).toEqual({ group: ["MAP-KEY"], universe: ["MAP-KEY"] });
  });
});
