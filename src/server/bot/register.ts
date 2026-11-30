/** ลงทะเบียน Slash Commands: รัน `npm run register-commands` ครั้งเดียว (หรือเมื่อคำสั่งเปลี่ยน) */
import { existsSync } from "node:fs";
import { COMMANDS } from "./definitions.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const { DISCORD_CLIENT_ID: appId, DISCORD_BOT_TOKEN: token, DISCORD_GUILD_ID: guildId } = process.env;
if (!appId || !token) {
  console.error("ต้องมี DISCORD_CLIENT_ID และ DISCORD_BOT_TOKEN ใน .env");
  process.exit(1);
}

// มี Server ID = ขึ้นทันที, ไม่มี = ลงแบบ global
const path = guildId ? `applications/${appId}/guilds/${guildId}/commands` : `applications/${appId}/commands`;
const res = await fetch(`https://discord.com/api/v10/${path}`, {
  method: "PUT",
  headers: { authorization: `Bot ${token}`, "content-type": "application/json" },
  body: JSON.stringify(COMMANDS),
});
if (!res.ok) {
  console.error(`ลงทะเบียนไม่สำเร็จ: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`);
  process.exit(1);
}
console.log(`ลงทะเบียนแล้ว ${COMMANDS.length} คำสั่ง ${guildId ? "ในเซิร์ฟเวอร์ของคุณ" : "แบบ global"}`);
