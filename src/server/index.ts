import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { migrate, openDb } from "./db/index.js";
import { discordOAuth } from "./services/auth.js";
import { robloxApi } from "./services/roblox.js";
import { seed } from "./services/permissions.js";

const config = loadConfig();
const db = await openDb(config.DATABASE_URL, ".data/pg");
await migrate(db);
await seed(db);

const app = await buildApp({
  db,
  config,
  discord: discordOAuth(config.DISCORD_CLIENT_ID, config.DISCORD_CLIENT_SECRET, `${config.BASE_URL}/auth/discord/callback`),
  roblox: robloxApi(config.ROBLOX_API_KEY, config.ROBLOX_UNIVERSE_ID),
});
await app.listen({ port: config.PORT, host: config.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1" });

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await app.close();
    await db.close();
    process.exit(0);
  });
}
