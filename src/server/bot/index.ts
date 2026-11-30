import {
  ApplicationCommandOptionType,
  Client,
  Events,
  GatewayIntentBits,
  InteractionContextType,
  MessageFlags,
  type ApplicationCommandDataResolvable,
} from "discord.js";
import type { Db } from "../db/index.js";
import type { TeamSyncer } from "../services/teamSync.js";
import { teamNames } from "../services/teamRegistry.js";
import { handleCommand, type BotRequest } from "./commands.js";

const member = (required: boolean) => ({
  type: ApplicationCommandOptionType.User as const,
  name: "สมาชิก",
  description: required ? "สมาชิกที่ต้องการจัดการ" : "ไม่ระบุ = ตัวเอง",
  required,
});
const team = {
  type: ApplicationCommandOptionType.String as const,
  name: "สังกัด",
  description: "สังกัดในแมพ",
  required: true,
  autocomplete: true as const,
};
const contexts = [InteractionContextType.Guild]; // ใช้ใน DM ไม่ได้

export const COMMANDS: ApplicationCommandDataResolvable[] = [
  { name: "เช็ก", description: "ดูข้อมูลสมาชิก", options: [member(false)], contexts },
  { name: "ปลดล็อก", description: "ปลดล็อกสังกัดในแมพ", options: [member(true), team], contexts },
  { name: "ล็อก", description: "ล็อกสังกัดในแมพ", options: [member(true), team], contexts },
  { name: "ประวัติ", description: "ดูประวัติ 10 รายการล่าสุด", options: [member(false)], contexts },
];

export interface BotOptions {
  token: string;
  /** ตั้งไว้ = ลงคำสั่งเฉพาะเซิร์ฟเวอร์นี้ (ขึ้นทันที) และไม่รับคำสั่งจากที่อื่น */
  guildId: string;
  db: Db;
  syncer: TeamSyncer;
  notify: () => Promise<void>;
}

export async function startBot({ token, guildId, db, syncer, notify }: BotOptions): Promise<Client> {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  client.on(Events.Error, (err) => console.error("bot:", err.message));

  client.once(Events.ClientReady, async (ready) => {
    try {
      await ready.application.commands.set(COMMANDS, ...((guildId ? [guildId] : []) as [string]));
      console.log(`bot: พร้อมใช้งาน (${ready.user.tag}) ลงคำสั่ง ${COMMANDS.length} รายการ`);
    } catch (err) {
      console.error("bot: ลงคำสั่งไม่สำเร็จ (เชิญบอทด้วย scope applications.commands แล้วหรือยัง)", (err as Error).message);
    }
  });

  client.on(Events.InteractionCreate, async (interaction) => {
    if (interaction.isAutocomplete()) {
      const typed = interaction.options.getFocused().toLowerCase();
      const names = (await teamNames(db).catch(() => [])).filter((n) => n.toLowerCase().includes(typed)).slice(0, 25);
      await interaction.respond(names.map((name) => ({ name, value: name }))).catch(() => {});
      return;
    }
    if (!interaction.isChatInputCommand()) return;
    try {
      // เห็นคำตอบเฉพาะคนสั่ง และต้องตอบรับภายใน 3 วินาที
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      if (guildId && interaction.guildId !== guildId) {
        await interaction.editReply("บอทนี้ใช้ได้เฉพาะในเซิร์ฟเวอร์ของชีวิตทหารไทย");
        return;
      }
      const content = await handleCommand(db, syncer, {
        command: interaction.commandName as BotRequest["command"],
        actorDiscordId: interaction.user.id,
        targetDiscordId: interaction.options.getUser("สมาชิก")?.id,
        team: interaction.options.getString("สังกัด") ?? undefined,
      });
      await interaction.editReply({ content, allowedMentions: { parse: [] } });
      void notify();
    } catch (err) {
      console.error("bot interaction:", (err as Error).message);
    }
  });

  await client.login(token);
  return client;
}
