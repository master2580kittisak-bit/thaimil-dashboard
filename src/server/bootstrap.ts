/** ประกอบระบบทั้งหมด ใช้ร่วมกันทั้งเซิร์ฟเวอร์ในเครื่องและ Vercel */
import { buildApp, type Deps } from "./app.js";
import { loadConfig } from "./config.js";
import { migrate, openDb } from "./db/index.js";
import { discordOAuth } from "./services/auth.js";
import { createGameStage } from "./services/gameStage.js";
import { createNotifier } from "./services/discordLog.js";
import { createFeedPoster } from "./services/gameFeed.js";
import { createCardBoard } from "./services/cardBoard.js";
import { issueDue } from "./services/idCards.js";
import { createJobs } from "./services/jobs.js";
import { createPrizeBoard, runPrizes } from "./services/prizeBoard.js";
import { openCloud } from "./services/openCloud.js";
import { seed } from "./services/permissions.js";
import { robloxApi } from "./services/roblox.js";
import { STAGE_READY } from "./services/stageOptions.js";
import { createSyncer } from "./services/teamSync.js";
import { createTrainingBoard } from "./services/trainingBoard.js";
import { createUnitWorker } from "./services/units.js";

export async function createServer(options: Pick<Deps, "background" | "autoJobs">) {
  const config = loadConfig();
  const db = await openDb(config.DATABASE_URL, ".data/pg");
  await migrate(db);
  await seed(db);

  const roblox = robloxApi(config.ROBLOX_API_KEY, config.ROBLOX_UNIVERSE_ID);
  const cloud = openCloud(config.ROBLOX_API_KEY, config.ROBLOX_UNIVERSE_ID);
  const syncer = createSyncer(db, roblox);
  const logNotify = createNotifier(db, config.DISCORD_BOT_TOKEN, config.DISCORD_LOG_CHANNEL_ID);
  const feedPost = createFeedPoster(db, config.DISCORD_BOT_TOKEN);
  const notify = async () => {
    await logNotify();
    await feedPost();
  };
  const processUnits = createUnitWorker(db, cloud);
  const board = createTrainingBoard(db, { botToken: config.DISCORD_BOT_TOKEN, channelId: config.DISCORD_TRAINING_CHANNEL_ID, baseUrl: config.BASE_URL });
  const stage = createGameStage(db, cloud, STAGE_READY && !!config.ROBLOX_API_KEY);
  const prizeBoard = createPrizeBoard(db, config.DISCORD_BOT_TOKEN, config.BASE_URL);
  const cardBoard = createCardBoard(db, config.DISCORD_BOT_TOKEN, config.DISCORD_GUILD_ID, config.BASE_URL);
  const jobs = createJobs(db, syncer, processUnits, notify, () => board.runDue(), () => stage.sync(), () => runPrizes(db, cloud, prizeBoard), async () => {
    await issueDue({ db, cloud });
    await cardBoard();
  });

  const app = await buildApp({
    ...options,
    autoGroupSync: true,
    db,
    config,
    roblox,
    cloud,
    syncer,
    notify,
    processUnits,
    jobs,
    board,
    prizeBoard,
    cardBoard,
    stage,
    discord: discordOAuth(
      config.DISCORD_CLIENT_ID,
      config.DISCORD_CLIENT_SECRET,
      `${config.BASE_URL}/auth/discord/callback`,
      config.DISCORD_GUILD_ID,
    ),
  });
  return { app, db, config, jobs };
}
