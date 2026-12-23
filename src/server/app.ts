import { BANK_TOPIC, bankSync, bankSyncSchema, GAME_BANK_PATH } from "./services/bank.js";
import { createPrizeBoard, runPrizes, type PrizeBoard } from "./services/prizeBoard.js";
import { currentRound, drawDue } from "./services/prizes.js";
import { createBoards } from "./services/appBoard.js";
import { cardSources, GAME_IDCARD_PATH, gameCards, gameCardSchema, issueDue, type CardSources } from "./services/idCards.js";
import { idCardRoutes } from "./routes/idCards.js";
import { courtRoutes } from "./routes/court.js";
import { salaryRoutes } from "./routes/salary.js";
import { voiceRooms } from "./services/court.js";
import { dutyTick, watchFeed } from "./services/courtWatch.js";
import { watchTransfers } from "./services/moneyWatch.js";
import { runWeekly } from "./services/salary.js";
import { linkRoutes } from "./routes/links.js";
import { prizeRoutes } from "./routes/prizes.js";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { timingSafeEqual } from "node:crypto";
import cookie from "@fastify/cookie";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";
import { ZodError } from "zod";
import { INTERACTIONS_PATH, interactionRoutes } from "./bot/interactions.js";
import type { Config } from "./config.js";
import type { Db } from "./db/index.js";
import { apiRoutes, authorizer } from "./routes/api.js";
import { authRoutes } from "./routes/auth.js";
import type { DiscordOAuth } from "./services/auth.js";
import type { GameControl } from "./services/gameControl.js";
import { createGameStage, type GameStage } from "./services/gameStage.js";
import { COMMIT, VERSION } from "./version.js";
import { ActionError } from "./services/errors.js";
import { checkGameAuth, GAME_LINK_PATH, GAME_PERMISSION_PATH, GAME_RANK1_PATH, gameEventSchema, gamePermission, permissionSchema, rank1Schema, receiveGameEvent } from "./services/gameLink.js";
import { GAME_SCOUT_PATH, scoutPermission } from "./services/scout.js";
import { createScoutTraining } from "./services/scoutTraining.js";
import { createGroupService } from "./services/group.js";
import { groupApi, type GroupApi } from "./services/groupApi.js";
import { createJobs, type Jobs } from "./services/jobs.js";
import { createUnitWorker } from "./services/units.js";
import { openCloud, type OpenCloud } from "./services/openCloud.js";
import type { RobloxApi } from "./services/roblox.js";
import { createAssignments } from "./services/assignments.js";
import { createPoints, discordAlerter, type Alerter } from "./services/points.js";
import { createSystemCheck } from "./services/systemCheck.js";
import { createSyncer, type TeamSyncer } from "./services/teamSync.js";
import { createTraining } from "./services/training.js";
import { createTrainingBoard, type TrainingBoard } from "./services/trainingBoard.js";

export interface Deps {
  db: Db;
  config: Config;
  discord: DiscordOAuth;
  roblox: RobloxApi;
  syncer?: TeamSyncer;
  notify?: () => Promise<void>;
  cloud?: OpenCloud;
  processUnits?: () => Promise<void>;
  game?: GameControl;
  groupApi?: GroupApi;
  jobs?: Jobs;
  systemCheck?: ReturnType<typeof createSystemCheck>;
  alert?: Alerter;
  /** ข้อความประกาศฝึกใน Discord */
  board?: TrainingBoard;
  /** ประกาศกลางจอ ป้ายนักเรียน และล็อกโซนในแมพ */
  stage?: GameStage;
  /** ทำงานต่อหลังตอบผู้ใช้แล้ว (บน Vercel คือ waitUntil) */
  prizeBoard?: PrizeBoard;
  cardBoard?: () => Promise<void>;
  cardSources?: CardSources;
  background?: (task: Promise<unknown>) => void;
  /** true = ให้คำขอของผู้ใช้ช่วยขยับงานค้าง (ใช้เมื่อไม่มีตัวจับเวลารันค้าง) */
  autoJobs?: boolean;
  /** ซิงก์ยศจากกลุ่มเองเมื่อมีคนเปิดเว็บ (เปิดในระบบจริง) */
  autoGroupSync?: boolean;
}

export async function buildApp(deps: Deps) {
  const { config } = deps;
  const app = Fastify({
    // Vercel อยู่หน้าแอป 1 ชั้น: เชื่อเฉพาะ hop แรก ผู้ใช้ปลอม X-Forwarded-For หลบ rate limit ไม่ได้
    trustProxy: config.NODE_ENV === "production" ? (_addr: string, hop: number) => hop === 0 : false,
    bodyLimit: 64 * 1024,
    logger:
      config.NODE_ENV === "test"
        ? false
        : { serializers: { req: (r) => ({ method: r.method, url: r.url.split("?")[0] }) } }, // ไม่ log OAuth code
  });

  await app.register(cookie);
  await app.register(rateLimit, {
    max: 300,
    timeWindow: "1 minute",
    // บน Vercel IP จริงของผู้ใช้อยู่ใน X-Real-IP (หมายเหตุ: ตัวนับอยู่ในหน่วยความจำของแต่ละอินสแตนซ์)
    keyGenerator: (req) => (config.NODE_ENV === "production" && String(req.headers["x-real-ip"] ?? "")) || req.ip,
  });

  const origin = new URL(config.BASE_URL).origin;
  app.addHook("onRequest", async (req, reply) => {
    reply.headers({
      "x-content-type-options": "nosniff",
      "x-frame-options": "DENY",
      "referrer-policy": "same-origin",
      "content-security-policy":
        "default-src 'self'; img-src 'self' https://cdn.discordapp.com data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
    });
    if (config.NODE_ENV === "production") reply.header("strict-transport-security", "max-age=31536000");
    if (req.url.startsWith("/api/") || req.url.startsWith("/auth/")) reply.header("cache-control", "no-store");
    // กัน CSRF: คำสั่งที่แก้ข้อมูลต้องมาจากหน้าเว็บของเราเท่านั้น
    // (ยกเว้น Discord ที่ยืนยันตัวด้วยลายเซ็น และเกมที่ยืนยันตัวด้วยกุญแจ ทั้งสองไม่ใช้ cookie)
    const route = req.routeOptions.url ?? "";
    if (
      !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
      req.headers.origin !== origin &&
      route !== INTERACTIONS_PATH &&
      route !== GAME_LINK_PATH &&
      route !== GAME_PERMISSION_PATH &&
      route !== GAME_RANK1_PATH &&
      route !== GAME_SCOUT_PATH &&
      route !== GAME_BANK_PATH &&
      route !== GAME_IDCARD_PATH
    ) {
      return reply.code(403).send({ error: "คำขอมาจากต้นทางที่ไม่อนุญาต" });
    }
  });

  app.setErrorHandler((err: Error & { statusCode?: number }, req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: "ข้อมูลไม่ถูกต้อง" });
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    // ActionError คือข้อความที่เขียนให้ผู้ใช้อ่าน (เช่น Roblox ไม่อนุญาต) ส่วนข้อผิดพลาดอื่นระดับ 5xx ไม่เปิดเผยรายละเอียด
    return reply.code(status).send({ error: status >= 500 && !(err instanceof ActionError) ? "เกิดข้อผิดพลาดในระบบ" : err.message });
  });

  app.get("/healthz", async () => {
    await deps.db.query("SELECT 1");
    return { ok: true, version: VERSION, commit: COMMIT };
  });
  const syncer = deps.syncer ?? createSyncer(deps.db, deps.roblox);
  const cloud = deps.cloud ?? openCloud(config.ROBLOX_API_KEY, config.ROBLOX_UNIVERSE_ID);
  const processUnits = deps.processUnits ?? createUnitWorker(deps.db, cloud);
  const board =
    deps.board ??
    createTrainingBoard(deps.db, { botToken: config.DISCORD_BOT_TOKEN, channelId: config.DISCORD_TRAINING_CHANNEL_ID, baseUrl: config.BASE_URL });
  const stage = deps.stage ?? createGameStage(deps.db, cloud, !!deps.cloud || !!config.ROBLOX_API_KEY);
  const prizeBoard = deps.prizeBoard ?? createPrizeBoard(deps.db, config.DISCORD_BOT_TOKEN, config.BASE_URL);
  const prizeTick = () => runPrizes(deps.db, cloud, prizeBoard);
  const cardBoard = deps.cardBoard ?? createBoards(deps.db, config.DISCORD_BOT_TOKEN, config.DISCORD_GUILD_ID, config.BASE_URL);
  const cards = { db: deps.db, cloud, sources: deps.cardSources ?? cardSources(config.DISCORD_BOT_TOKEN, config.DISCORD_GUILD_ID) };
  const money = { ...cards, baseUrl: config.BASE_URL };
  const cardTick = async () => {
    await issueDue(cards);
    await cardBoard();
  };
  const jobs =
    deps.jobs ?? createJobs(deps.db, syncer, processUnits, deps.notify ?? (async () => {}), () => board.runDue(), () => stage.sync(), prizeTick, cardTick);
  const robloxGroup = deps.groupApi ?? groupApi(config.ROBLOX_GROUP_API_KEY || config.ROBLOX_API_KEY, config.ROBLOX_GROUP_ID);
  const group = createGroupService(deps.db, robloxGroup);
  const alert = deps.alert ?? discordAlerter(config.DISCORD_BOT_TOKEN, config.DISCORD_RANK_CHANNEL_ID);
  const points = createPoints(deps.db, group, alert);
  const scoutTraining = createScoutTraining(deps.db, group, alert);
  const assignments = createAssignments(deps.db, points, alert);
  const duty = { ...money, guildId: config.DISCORD_GUILD_ID, rooms: voiceRooms(config.DISCORD_BOT_TOKEN, config.DISCORD_GUILD_ID), promote: (id: number) => points.tryPromote(id) };
  // งวดเงิน คดี และการตรวจอัตโนมัติ ไม่ถี่กว่าทุก 30 วินาทีต่ออินสแตนซ์
  let dutyAt = 0;
  const runDuty = async (force = false) => {
    if (!force && Date.now() - dutyAt < 30_000) return;
    dutyAt = Date.now();
    await runWeekly(money).catch((e: Error) => console.error("weekly:", e.message));
    await dutyTick(duty).catch((e: Error) => console.error("court:", e.message));
  };
  const background = deps.background ?? ((task: Promise<unknown>) => void task.catch((err) => app.log.error(err)));
  // การฝึกเปลี่ยน = ป้ายนักเรียนในแมพอาจเปลี่ยน ส่งเบื้องหลังไม่ให้ปุ่มใน Discord ช้าเกิน 3 วินาที
  const training = createTraining(deps.db, points, alert, board, () => {
    if (stage.enabled) background(stage.sync());
  });

  if (deps.autoJobs) {
    // ต้องเรียก waitUntil ก่อนคำตอบถูกส่งออก จึงใช้ onSend
    app.addHook("onSend", async (req, _reply, payload) => {
      const url = req.routeOptions.url ?? "";
      if (url.startsWith("/api/") && !url.startsWith("/api/cron") && url !== INTERACTIONS_PATH) {
        background(jobs.kick());
        background(scoutTraining.runDue());
        background(runDuty());
      }
      return payload;
    });
  }

  const cronAllowed = (header: string | undefined) => {
    const expected = Buffer.from(`Bearer ${config.CRON_SECRET}`);
    const given = Buffer.from(String(header ?? ""));
    return !!config.CRON_SECRET && given.length === expected.length && timingSafeEqual(given, expected);
  };
  app.get("/api/cron", async (req, reply) => {
    if (!cronAllowed(req.headers.authorization)) return reply.code(401).send({ error: "unauthorized" });
    await runDuty(true);
    await jobs.daily();
    await scoutTraining.enforce().catch((err) => app.log.error(err));
    await points.promotePending().catch((err) => app.log.error(err));
    return { ok: true };
  });

  // ตัวตั้งเวลาวันอาทิตย์ 20:00 น. (ถ้าช้า คำขอจากเว็บหรือเกมจะจับรางวัลให้ก่อน)
  app.get("/api/cron/draw", async (req, reply) => {
    if (!cronAllowed(req.headers.authorization)) return reply.code(401).send({ error: "unauthorized" });
    await prizeTick();
    return { ok: true };
  });

  // พฤหัส 00:00 น. เวลาไทย (ถ้าช้า คำขอจากเว็บจะจ่ายงวดให้ก่อน)
  app.get("/api/cron/salary", async (req, reply) => {
    if (!cronAllowed(req.headers.authorization)) return reply.code(401).send({ error: "unauthorized" });
    await runWeekly(money);
    return { ok: true };
  });

  interactionRoutes(app, {
    db: deps.db,
    syncer,
    training,
    prizes: { roblox: deps.roblox, cloud, changed: () => prizeBoard.sync() },
    cards: { ...cards, roblox: deps.roblox, baseUrl: config.BASE_URL, changed: cardBoard },
    publicKeyHex: config.DISCORD_PUBLIC_KEY,
    guildId: config.DISCORD_GUILD_ID,
    appId: config.DISCORD_CLIENT_ID,
    background,
    afterCommand: async () => deps.notify?.(),
  });

  // ตรวจกุญแจใน onRequest คือก่อนอ่านเนื้อหาที่ส่งมา
  app.post(
    GAME_PERMISSION_PATH,
    { bodyLimit: 1024, onRequest: async (req) => checkGameAuth(config.GAME_LINK_SECRET, req.headers.authorization) },
    async (req) => gamePermission(deps.db, config.ROBLOX_UNIVERSE_ID, permissionSchema.parse(req.body)),
  );

  // เกมแจ้งผู้เล่นที่เข้ากลุ่มแล้วยังไม่มียศทหาร เว็บให้พลทหาร (OR-1) แทน
  app.post(
    GAME_RANK1_PATH,
    {
      bodyLimit: 1024,
      config: { rateLimit: { max: 120, timeWindow: "1 minute" } },
      onRequest: async (req) => checkGameAuth(config.GAME_LINK_SECRET, req.headers.authorization),
    },
    async (req) => group.ensureRank1(rank1Schema.parse(req.body).userId),
  );

  app.post(
    GAME_SCOUT_PATH,
    { bodyLimit: 1024, onRequest: async (req) => checkGameAuth(config.GAME_LINK_SECRET, req.headers.authorization) },
    async (req) => scoutPermission(deps.db, config.ROBLOX_UNIVERSE_ID, permissionSchema.parse(req.body)),
  );

  // บัญชีเงินในเกม: ส่งรายการโอน และรับเงินที่รอเข้ากระเป๋า
  app.post(
    GAME_BANK_PATH,
    {
      bodyLimit: 32 * 1024,
      config: { rateLimit: { max: 1200, timeWindow: "1 minute" } },
      onRequest: async (req) => checkGameAuth(config.GAME_LINK_SECRET, req.headers.authorization),
    },
    async (req) => {
      await drawDue(deps.db);
      const round = await currentRound(deps.db);
      const body = bankSyncSchema.parse(req.body);
      const out = await bankSync(deps.db, config.ROBLOX_UNIVERSE_ID, body, (users) => background(cloud.publish(BANK_TOPIC, { users })));
      const moved = body.transfers.filter((_, i) => out.transfers[i]!.ok);
      // ตรวจพลาดต้องไม่ทำให้เงินในเกมค้าง
      if (moved.length) await watchTransfers(money, moved).catch((err) => app.log.error(err));
      return { ...out, drawsAt: Math.floor(new Date(round.drawsAt).getTime() / 1000) };
    },
  );

  // บัตรประจำตัวของผู้เล่นที่ออนไลน์ และเปิดเลขบัตรของตัวเองด้วยรหัส
  app.post(
    GAME_IDCARD_PATH,
    {
      bodyLimit: 8 * 1024,
      config: { rateLimit: { max: 1200, timeWindow: "1 minute" } },
      onRequest: async (req) => checkGameAuth(config.GAME_LINK_SECRET, req.headers.authorization),
    },
    async (req) => gameCards(cards, config.ROBLOX_UNIVERSE_ID, gameCardSchema.parse(req.body)),
  );

  app.post(
    GAME_LINK_PATH,
    {
      bodyLimit: 48 * 1024,
      // หลายเซิร์ฟเวอร์ในเกมส่งบันทึกทุกไม่กี่วินาที ใช้ IP ของ Roblox ร่วมกัน
      config: { rateLimit: { max: 1200, timeWindow: "1 minute" } },
      onRequest: async (req) => checkGameAuth(config.GAME_LINK_SECRET, req.headers.authorization),
    },
    async (req) => {
      const event = gameEventSchema.parse(req.body);
      const fresh = await receiveGameEvent(deps.db, config.ROBLOX_UNIVERSE_ID, event);
      if (fresh && event.type === "feed") background(watchFeed(duty, event.data));
      return { ok: true, duplicate: !fresh };
    },
  );

  const systemCheck = deps.systemCheck ?? createSystemCheck(deps.db, config, robloxGroup, cloud);
  if (deps.autoGroupSync) {
    // รอซิงก์ก่อนตอบ หน้าแรกหลังอัปเดตจึงเห็นชื่อยศใหม่เลย (ไม่รวม cron ส่วน Discord มีเวลาจำกัดและใช้ POST)
    app.addHook("preHandler", async (req) => {
      const url = req.routeOptions.url ?? "";
      if (req.method === "GET" && url.startsWith("/api/") && !url.startsWith("/api/cron")) await group.ensure();
    });
  }
  authRoutes(app, { ...deps, group });
  linkRoutes(app, { db: deps.db, authed: authorizer(deps.db) });
  idCardRoutes(app, { ...cards, baseUrl: config.BASE_URL, authed: authorizer(deps.db) });
  salaryRoutes(app, { ...money, authed: authorizer(deps.db) });
  courtRoutes(app, { ...duty, authed: authorizer(deps.db) });
  prizeRoutes(app, { db: deps.db, config, cloud, authed: authorizer(deps.db), changed: () => background(prizeBoard.sync()) });
  apiRoutes(app, { ...deps, stage, points, assignments, training, scoutTraining, group, systemCheck, syncer, cloud, processUnits, notify: deps.autoJobs ? undefined : deps.notify });

  const webDir = fileURLToPath(new URL("../../dist/web/", import.meta.url));
  // บน Vercel ไฟล์หน้าเว็บเสิร์ฟจาก CDN และห้ามโหลด @fastify/static:
  // มัน require() แพ็กเกจแบบ ESM ซึ่ง runtime ของ Vercel ไม่รองรับ (ERR_REQUIRE_ESM)
  if (!process.env.VERCEL && existsSync(webDir)) {
    const { default: fastifyStatic } = await import("@fastify/static");
    await app.register(fastifyStatic, { root: webDir });
  }

  return app;
}
