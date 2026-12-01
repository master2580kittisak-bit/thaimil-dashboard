import { existsSync } from "node:fs";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().default(3000),
  BASE_URL: z.url().transform((u) => u.replace(/\/+$/, "")),
  DATABASE_URL: z.string().default(""),
  DISCORD_CLIENT_ID: z.string().min(1),
  DISCORD_CLIENT_SECRET: z.string().min(1),
  OWNER_DISCORD_ID: z.string().regex(/^\d{17,20}$/, "ต้องเป็นตัวเลข User ID ของ Discord"),
  // ว่างได้: เว็บยังรันได้ แต่จะตรวจสถานะการฝึกไม่ได้
  // ว่างได้: ไม่ตรวจว่าอยู่ในเซิร์ฟเวอร์ Discord
  DISCORD_GUILD_ID: z.string().trim().regex(/^(\d{17,20})?$/, "ต้องเป็นตัวเลข Server ID").default(""),
  // สำหรับรับคำสั่งบอทแบบ HTTP Interactions (ว่าง = ปิดคำสั่งบอท)
  DISCORD_PUBLIC_KEY: z.string().trim().regex(/^([0-9a-fA-F]{64})?$/, "ต้องเป็น Public Key 64 ตัวอักษรฐานสิบหก").default(""),
  // รหัสสำหรับ /api/cron (ว่าง = ปิด)
  CRON_SECRET: z.string().trim().refine((v) => v === "" || v.length >= 16, "ต้องยาวอย่างน้อย 16 ตัวอักษร").default(""),
  // กุญแจที่เกมใช้เรียกเว็บ ต้องตรงกับ Secret ชื่อ WebLinkKey ในเกม (ว่าง = ปิดช่องทางนี้)
  GAME_LINK_SECRET: z.string().trim().refine((v) => v === "" || v.length >= 32, "ต้องยาวอย่างน้อย 32 ตัวอักษร").default(""),
  // ว่างได้: ไม่ส่ง Log เข้า Discord
  DISCORD_BOT_TOKEN: z.string().trim().default(""),
  DISCORD_LOG_CHANNEL_ID: z.string().trim().regex(/^(\d{17,20})?$/, "ต้องเป็นตัวเลข Channel ID").default(""),
  // ห้องแจ้งเตือนเลื่อนยศและความประพฤติ (ไม่ใช่ความลับ)
  DISCORD_RANK_CHANNEL_ID: z.string().trim().regex(/^(\d{17,20})?$/, "ต้องเป็นตัวเลข Channel ID").default("1562967943086735493"),
  // ห้องประกาศฝึก (ว่าง = ไม่ประกาศเข้า Discord ใช้บนเว็บได้ตามปกติ)
  DISCORD_TRAINING_CHANNEL_ID: z.string().trim().regex(/^(\d{17,20})?$/, "ต้องเป็นตัวเลข Channel ID").default(""),
  ROBLOX_GROUP_ID: z.string().regex(/^\d+$/).default("1073699718"),
  // คีย์ของบัญชีที่จัดการกลุ่ม ใช้กับ Group API เท่านั้น (ว่าง = ใช้ ROBLOX_API_KEY)
  // ROBLOX_API_KEY ใช้กับแมพ/Universe
  ROBLOX_GROUP_API_KEY: z.string().trim().default(""),
  ROBLOX_API_KEY: z.string().trim().default(""),
  ROBLOX_UNIVERSE_ID: z.string().regex(/^\d+$/).default("10774632477"),
});

export type Config = z.infer<typeof schema>;

export function loadConfig(): Config {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    // แสดงเฉพาะชื่อตัวแปร ไม่พิมพ์ค่า
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`);
    throw new Error(`ค่าใน .env ไม่ครบหรือไม่ถูกต้อง:\n${lines.join("\n")}`);
  }
  const cfg = parsed.data;
  if (cfg.NODE_ENV === "production") {
    if (!cfg.DATABASE_URL) throw new Error("production ต้องตั้ง DATABASE_URL");
    if (!cfg.BASE_URL.startsWith("https://")) throw new Error("production ต้องใช้ BASE_URL แบบ https");
  }
  return cfg;
}
