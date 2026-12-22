/** รับคำสั่งบอทแบบ HTTP Interactions (ไม่ต้องมีโปรเซสค้างต่อ Gateway) */
import { createPublicKey, verify, type KeyObject } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { Db } from "../db/index.js";
import { teamNames } from "../services/teamRegistry.js";
import type { TeamSyncer } from "../services/teamSync.js";
import { handleCommand, type BotRequest } from "./commands.js";
import type { TrainingService } from "../services/training.js";
import { cardModal, cardOpensNew, handleCardClick, parseCardId, type CardBotDeps } from "./cardButtons.js";
import { handlePrizeClick, opensNew, parsePrizeId, prizeModal, type PrizeDeps, type Reply } from "./prizeButtons.js";
import { applicationModal, handleTrainingClick, modalValues, parseCustomId } from "./trainingButtons.js";

export const INTERACTIONS_PATH = "/api/discord/interactions";
const PING = 1;
const COMMAND = 2;
const COMPONENT = 3;
const MODAL_SUBMIT = 5;
const AUTOCOMPLETE = 4;
const EPHEMERAL = 64;

function publicKey(hex: string): KeyObject {
  // คีย์ดิบ 32 ไบต์ของ Ed25519 ห่อด้วยหัว SPKI
  return createPublicKey({ key: Buffer.from(`302a300506032b6570032100${hex}`, "hex"), format: "der", type: "spki" });
}

export function validSignature(key: KeyObject, signature: string, timestamp: string, body: string): boolean {
  if (!/^[0-9a-f]{128}$/i.test(signature) || !timestamp) return false;
  return verify(null, Buffer.from(timestamp + body), key, Buffer.from(signature, "hex"));
}

export interface InteractionDeps {
  db: Db;
  syncer: TeamSyncer;
  training: TrainingService;
  prizes: Omit<PrizeDeps, "db"> & { changed: () => Promise<unknown> };
  cards: Omit<CardBotDeps, "db"> & { changed: () => Promise<unknown> };
  publicKeyHex: string;
  guildId: string;
  appId: string;
  /** ทำงานต่อหลังตอบ Discord แล้ว (บน Vercel คือ waitUntil) */
  background: (task: Promise<unknown>) => void;
  afterCommand: () => Promise<unknown>;
}

async function editReply(appId: string, token: string, reply: Reply) {
  const url = `https://discord.com/api/v10/webhooks/${appId}/${token}/messages/@original`;
  const { photo, ...message } = typeof reply === "string" ? { content: reply, photo: undefined } : reply;
  // attachments ว่าง = เอารูปของข้อความก่อนแก้ออก
  const json = JSON.stringify({ ...message, attachments: photo ? [{ id: 0, filename: "card.webp" }] : [], allowed_mentions: { parse: [] } });
  let body: string | FormData = json;
  if (photo) {
    body = new FormData();
    body.set("payload_json", json);
    body.set("files[0]", new Blob([new Uint8Array(photo)], { type: "image/webp" }), "card.webp");
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(url, {
      method: "PATCH",
      headers: photo ? undefined : { "content-type": "application/json" },
      body,
      signal: AbortSignal.timeout(10_000),
    });
    if (res.ok) return;
    // 404 = Discord ยังประมวลผลคำตอบแรกไม่เสร็จ
    if (res.status !== 404) break;
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.error("bot: ส่งคำตอบกลับ Discord ไม่สำเร็จ");
}

export function interactionRoutes(app: FastifyInstance, deps: InteractionDeps) {
  const key = deps.publicKeyHex ? publicKey(deps.publicKeyHex) : null;

  app.register(async (scope) => {
    // ต้องตรวจลายเซ็นกับข้อความดิบ จึงไม่ให้ Fastify แปลง JSON ก่อน
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser("application/json", { parseAs: "string" }, (_req, body, done) => done(null, body));

    // Discord ยิงจาก IP ชุดเดียวกันทุกคน จึงไม่จำกัดจำนวนที่นี่ (ลายเซ็นคือด่านกัน)
    scope.post(INTERACTIONS_PATH, { config: { rateLimit: false } }, async (req, reply) => {
      if (!key) return reply.code(503).send({ error: "ยังไม่ได้ตั้ง DISCORD_PUBLIC_KEY" });
      const body = typeof req.body === "string" ? req.body : "";
      const ok = validSignature(key, String(req.headers["x-signature-ed25519"] ?? ""), String(req.headers["x-signature-timestamp"] ?? ""), body);
      if (!ok) return reply.code(401).send({ error: "invalid request signature" });

      const i = JSON.parse(body);
      if (i.type === PING) return { type: 1 };

      const options: { name: string; value: string; focused?: boolean }[] = i.data?.options ?? [];
      const option = (name: string) => options.find((o) => o.name === name)?.value;

      if (i.type === AUTOCOMPLETE) {
        const typed = String(options.find((o) => o.focused)?.value ?? "").toLowerCase();
        const names = (await teamNames(deps.db)).filter((n) => n.toLowerCase().includes(typed)).slice(0, 25);
        return { type: 8, data: { choices: names.map((name) => ({ name, value: name })) } };
      }

      const prize = i.type === COMPONENT || i.type === MODAL_SUBMIT ? parsePrizeId(i.data?.custom_id) : null;
      const click = i.type === COMPONENT || i.type === MODAL_SUBMIT ? parseCustomId(i.data?.custom_id) : null;
      const card = i.type === COMPONENT || i.type === MODAL_SUBMIT ? parseCardId(i.data?.custom_id) : i.type === COMMAND && i.data?.name === "ยืนยันบัตร" ? "linkdo" : null;
      /** ค่าที่ส่งมากับบัตร: จากหน้าต่างพิมพ์ หรือจากคำสั่ง ไฟล์แนบเปลี่ยนเป็นลิงก์ให้แล้ว */
      const cardValues = (): Record<string, string> => {
        if (i.type === COMPONENT) return {};
        const url = (id: string) => i.data.resolved?.attachments?.[id]?.url as string | undefined;
        if (i.type === COMMAND) return { code: option("รหัส") ?? "", files: ["บัตรหลัก", "บัตรดิสคอร์ด"].map((n) => url(option(n) ?? "")).filter(Boolean).join("\n") };
        const files = (i.data.components as { component?: { custom_id: string; values?: string[]; value?: string } }[]).flatMap((c) => c.component ?? []);
        return {
          ...modalValues(i.data.components),
          ...Object.fromEntries(files.map((c) => [c.custom_id, c.values ? c.values.map(url).filter(Boolean).join("\n") : (c.value ?? "")])),
        };
      };
      if (i.type !== COMMAND && !click && !prize && !card) return reply.code(400).send({ error: "unsupported" });
      if (deps.guildId && i.guild_id !== deps.guildId)
        return { type: 4, data: { content: "บอทนี้ใช้ได้เฉพาะในเซิร์ฟเวอร์ของ ทหารสยาม | RTA", flags: EPHEMERAL } };
      if (click?.action === "apply" && i.type === COMPONENT) return applicationModal(click.trainingId);
      if (click && (click.action === "withdraw") !== (i.type === COMPONENT)) return reply.code(400).send({ error: "unsupported" });
      if (prize && i.type === COMPONENT) {
        const form = prizeModal(prize.action);
        if (form) return form;
      }
      if (card && i.type === COMPONENT) {
        const form = cardModal(card);
        if (form) return form;
      }
      const actorDiscordId = String(i.member?.user?.id ?? i.user?.id ?? "");

      // ต้องตอบภายใน 3 วินาที: ตอบ "กำลังคิด" ก่อน แล้วค่อยแก้ข้อความเมื่อทำเสร็จ
      const sent = new Promise<void>((resolve) => reply.raw.once("finish", () => resolve()));
      deps.background(
        sent
          .then(async () => {
            const content = card
              ? await handleCardClick({ db: deps.db, ...deps.cards }, card, actorDiscordId, cardValues())
              : prize
              ? await handlePrizeClick({ db: deps.db, ...deps.prizes }, prize, actorDiscordId, modalValues(i.data.components).value)
              : click
              ? await handleTrainingClick(deps.db, deps.training, click, actorDiscordId, modalValues(i.data.components))
              : await handleCommand(deps.db, deps.syncer, {
                  command: i.data.name as BotRequest["command"],
                  actorDiscordId,
                  targetDiscordId: option("สมาชิก"),
                  team: option("สังกัด"),
                });
            await editReply(deps.appId, i.token, content);
            if (card) await deps.cards.changed();
            if (prize) await deps.prizes.changed();
            else await deps.afterCommand();
          })
          .catch((err) => console.error("bot interaction:", (err as Error).message)),
      );
      // ปุ่มทำบัตรมีทั้งบนแผงสาธารณะและในคำตอบส่วนตัว (flags บอกว่าเป็นข้อความส่วนตัว)
      const inPrivate = !!((i.message?.flags ?? 0) & EPHEMERAL);
      if ((prize && !opensNew(prize.action)) || (card && inPrivate) || (card && !cardOpensNew(card))) return { type: 6 };
      return { type: 5, data: { flags: EPHEMERAL } };
    });
  });
}
