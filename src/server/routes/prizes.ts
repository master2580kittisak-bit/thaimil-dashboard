/** บัญชีเงินในเกมและจับรางวัลประจำสัปดาห์บนเว็บ */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import type { Access } from "../services/access.js";
import { account, history, TRANSFER_DAILY, TRANSFER_MAX, TRANSFER_MIN } from "../services/bank.js";
import { ActionError } from "../services/errors.js";
import type { OpenCloud } from "../services/openCloud.js";
import { currentRound, enter, isClosed, MAX_RIGHTS, myEntries, pastRounds, PRIZES, roundStats, suggest } from "../services/prizes.js";

interface PrizeRouteDeps {
  db: Db;
  config: Config;
  cloud: Pick<OpenCloud, "readEntry">;
  authed: (req: FastifyRequest) => Promise<Access>;
  /** มีคนร่วมเพิ่ม: แก้ตัวเลขบนแผง Discord */
  changed: () => void;
}

export function prizeRoutes(app: FastifyInstance, { db, config, cloud, authed, changed }: PrizeRouteDeps) {
  async function me(req: FastifyRequest) {
    const access = await authed(req);
    if (access.status === "suspended") throw new ActionError(403, "บัญชีของคุณถูกระงับ");
    const [row] = await db.query<{ robloxId: string; username: string; discordId: string | null }>(
      `SELECT a.roblox_id AS "robloxId", a.username, u.discord_id AS "discordId" FROM roblox_accounts a JOIN users u ON u.id=a.user_id WHERE u.id=$1`,
      [access.userId],
    );
    return row ?? null;
  }

  app.get("/api/bank", { config: { rateLimit: { max: 40, timeWindow: "1 minute" } } }, async (req) => {
    const player = await me(req);
    const limits = { min: TRANSFER_MIN, max: TRANSFER_MAX, daily: TRANSFER_DAILY };
    const [board] = await db.query<{ live: boolean }>("SELECT game_at IS NOT NULL AS live FROM prize_board");
    const live = !!board?.live;
    if (!player) return { account: null, history: [], limits, live };
    const [info, rows] = await Promise.all([
      // Roblox ล่ม: ยังดูประวัติได้
      account(db, cloud, player.robloxId).catch(() => null),
      history(db, player.robloxId),
    ]);
    return { account: { username: player.username, robloxId: player.robloxId, unavailable: !info, ...info }, history: rows, limits, live };
  });

  app.get("/api/prizes", async (req) => {
    const player = await me(req);
    const round = await currentRound(db);
    const closed = isClosed(round);
    const [stats, past, mine, picks] = await Promise.all([
      roundStats(db, round.id),
      pastRounds(db),
      player ? myEntries(db, round, player.robloxId) : null,
      player && !closed ? suggest(db, round, 6) : [],
    ]);
    return {
      drawsAt: round.drawsAt,
      closed,
      prizes: PRIZES,
      maxRights: MAX_RIGHTS,
      stats,
      past,
      suggest: picks,
      me: player && mine ? { username: player.username, ...mine } : null,
      channelUrl: await panelUrl(),
    };
  });
  async function panelUrl() {
    const [b] = await db.query<{ channel_id: string | null }>("SELECT channel_id FROM prize_board");
    return b?.channel_id && config.DISCORD_GUILD_ID ? `https://discord.com/channels/${config.DISCORD_GUILD_ID}/${b.channel_id}` : null;
  }

  app.post("/api/prizes/enter", { config: { rateLimit: { max: 20, timeWindow: "1 minute" } } }, async (req) => {
    const { number } = z.object({ number: z.string().max(6).optional() }).parse(req.body ?? {});
    const player = await me(req);
    if (!player) throw new ActionError(409, "ผูกบัญชี Roblox ในหน้าโปรไฟล์ก่อน ระบบจะได้รู้ว่าต้องเติมเงินให้ใคร");
    const got = await enter(db, player, number);
    changed();
    return got;
  });
}
