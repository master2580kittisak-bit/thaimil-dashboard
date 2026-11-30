import { startBot } from "./bot/index.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { migrate, openDb } from "./db/index.js";
import { discordOAuth } from "./services/auth.js";
import { robloxApi } from "./services/roblox.js";
import { createNotifier } from "./services/discordLog.js";
import { createSyncer } from "./services/teamSync.js";
import { openCloud } from "./services/openCloud.js";
import { createUnitWorker } from "./services/units.js";
import { seed } from "./services/permissions.js";

const config = loadConfig();
const db = await openDb(config.DATABASE_URL, ".data/pg");
await migrate(db);
await seed(db);

const roblox = robloxApi(config.ROBLOX_API_KEY, config.ROBLOX_UNIVERSE_ID);
const syncer = createSyncer(db, roblox);
const notify = createNotifier(db, config.DISCORD_BOT_TOKEN, config.DISCORD_LOG_CHANNEL_ID);

const cloud = openCloud(config.ROBLOX_API_KEY, config.ROBLOX_UNIVERSE_ID);
const processUnits = createUnitWorker(db, cloud);

const app = await buildApp({
  cloud,
  processUnits,
  db,
  config,
  discord: discordOAuth(config.DISCORD_CLIENT_ID, config.DISCORD_CLIENT_SECRET, `${config.BASE_URL}/auth/discord/callback`, config.DISCORD_GUILD_ID),
  roblox,
  syncer,
  notify,
});
await app.listen({ port: config.PORT, host: config.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1" });

// งานเบื้องหลัง: ซิงก์/ตรวจซ้ำเข้าแมพ และส่ง Log เข้า Discord (ออกแบบสำหรับเซิร์ฟเวอร์ตัวเดียว)
let working = false;
const worker = setInterval(async () => {
  if (working) return;
  working = true;
  try {
    await syncer.runDue();
    await processUnits();
    await notify();
  } catch (err) {
    app.log.error(err);
  } finally {
    working = false;
  }
}, 10_000);

// บอทต่อไม่ได้ เว็บต้องยังใช้งานได้
const bot = config.DISCORD_BOT_TOKEN
  ? await startBot({ token: config.DISCORD_BOT_TOKEN, guildId: config.DISCORD_GUILD_ID, db, syncer, notify }).catch((err) => {
      app.log.error({ err: (err as Error).message }, "เปิดบอท Discord ไม่สำเร็จ");
      return null;
    })
  : null;

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    clearInterval(worker);
    await bot?.destroy();
    await app.close();
    await db.close();
    process.exit(0);
  });
}
