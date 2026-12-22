import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import type { Access } from "../services/access.js";
import { audit } from "../services/audit.js";
import { FEED_KINDS, feedChannels, feedOverview, listFeed, setupFeedChannels } from "../services/gameFeed.js";
import type { Permission } from "../services/permissions.js";

type Authed = (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>;

const listQuery = z.object({
  kind: z.enum([...FEED_KINDS, "fight", "police", "presence"]).optional(),
  before: z.coerce.number().int().positive().optional(),
  q: z.string().max(40).optional(),
});

export function feedRoutes(app: FastifyInstance, db: Db, config: Config, authed: Authed, notify?: () => Promise<void>) {
  // ทุกคนที่ใช้เว็บได้ดูบันทึกในเกมได้ (เหมือนห้องใน Discord ที่ทุกคนอ่านได้)
  app.get("/api/feed", async (req) => {
    await authed(req, "page.profile");
    const query = listQuery.parse(req.query);
    return listFeed(db, { kind: query.kind, before: query.before, search: query.q });
  });
  app.get("/api/feed/overview", async (req) => {
    const access = await authed(req, "page.profile");
    const channels = await feedChannels(db);
    return {
      ...(await feedOverview(db)),
      discord: {
        ready: !!(channels?.kill_id && channels.arrest_id && channels.presence_id),
        canSetup: access.global.has("system.settings"),
        guildId: config.DISCORD_GUILD_ID || null,
        channels: channels ? { kill: channels.kill_id, arrest: channels.arrest_id, presence: channels.presence_id } : null,
      },
    };
  });
  app.post("/api/feed/discord-setup", { config: { rateLimit: { max: 4, timeWindow: "1 minute" } } }, async (req) => {
    const access = await authed(req, "system.settings");
    const ids = await setupFeedChannels(db, config.DISCORD_BOT_TOKEN, config.DISCORD_GUILD_ID);
    await audit(db, { actorId: access.userId, action: "feed.channels", source: "web" });
    void notify?.();
    return { ok: true, ...ids };
  });
}
