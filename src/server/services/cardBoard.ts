/** ห้องและแผงบัตรประจำตัวใน Discord: ยอดบัตรเปลี่ยน ข้อความเปลี่ยนตาม */
import type { Db } from "../db/index.js";
import { createChannelBoard } from "./channelBoard.js";
import { CARD_MINUTES } from "./levels.js";

const ROOM = "🪪・บัตรประจำตัว";

export function renderCardBoard(stats: { main: number; discord: number }, baseUrl: string) {
  const button = (custom_id: string, label: string, style: number, emoji: string) => ({ type: 2, style, label, emoji: { name: emoji }, custom_id });
  return {
    allowed_mentions: { parse: [] as string[] },
    embeds: [
      {
        title: "🪪 สำนักทะเบียนทหารสยาม",
        description: "ทุกคนต้องมีบัตร 2 ใบ ใช้แสดงตัวในแมพและในเซิร์ฟเวอร์นี้",
        color: 0xe4bb5b,
        fields: [
          { name: "1️⃣ บัตรประจำตัว (หลัก)", value: "ผูก Roblox → ยืนยันตัวในแมพ → กรอกข้อมูลตัวละคร → ตั้งรหัสล็อกบัตร" },
          { name: "2️⃣ บัตรประจำตัวดิสคอร์ด", value: "มีบัตรหลักก่อน → ระบบตรวจว่าอยู่ในเซิร์ฟเวอร์ → ยืนยันด้วยรหัสล็อกบัตร" },
          { name: "3️⃣ เชื่อมบัตรกับ Discord", value: "โหลดรูปบัตรทั้ง 2 ใบจากเว็บ → แนบที่ปุ่มด้านล่าง → ระบบอ่าน QR → ยืนยัน → ลงลายมือชื่อรับเอกสารบนเว็บ" },
          { name: "⏳ รอทำบัตร", value: `ประมาณ ${CARD_MINUTES} นาทีต่อใบ`, inline: true },
          { name: "📇 ออกบัตรแล้ว", value: `หลัก **${stats.main}** ใบ\nดิสคอร์ด **${stats.discord}** ใบ`, inline: true },
          { name: "🔒 เลขบัตรเป็นความลับ", value: "คนอื่นไม่เห็นเลขของคุณ เปิดดูได้ด้วยรหัส 6 หลักของคุณ ผู้ดูแลระดับสูงเปิดได้เมื่อจำเป็น และระบบบันทึกทุกครั้ง" },
        ],
        footer: { text: "บัตรสำหรับเล่นในเกมเท่านั้น ห้ามใส่ชื่อจริง ข้อมูลจริง หรือเลขบัตรประชาชนจริง" },
      },
    ],
    components: [
      ...(baseUrl.startsWith("https://")
        ? [{ type: 1, components: [{ type: 2, style: 5, label: "แนะนำ: ทำบนเว็บ สะดวกกว่า เลือกรูปเองได้", emoji: { name: "⭐" }, url: `${baseUrl}/?page=idcard` }] }]
        : []),
      { type: 1, components: [button("idcard:main", "ทำบัตรหลัก", 3, "🪪"), button("idcard:discord", "ทำบัตรดิสคอร์ด", 1, "💬")] },
      { type: 1, components: [button("idcard:mine", "บัตรของฉัน", 2, "👤"), button("idcard:check", "เช็กบัตรคนอื่น", 2, "🔎"), button("idcard:linkform", "ยืนยันบัตร 2 ใบ", 3, "📎")] },
    ],
  };
}

export const createCardBoard = (db: Db, botToken: string, guildId: string, baseUrl: string) =>
  createChannelBoard(db, botToken, guildId, {
    table: "id_card_board",
    room: ROOM,
    topic: "ทำบัตรประจำตัว ดูบัตรของตัวเอง และเช็กบัตรคนอื่น (กดปุ่มด้านล่าง คำตอบเห็นเฉพาะคุณ)",
    name: "idcard",
    render: async () => {
      const [stats] = await db.query<{ main: number; discord: number }>(
        `SELECT count(*) FILTER (WHERE kind='main')::int AS main, count(*) FILTER (WHERE kind='discord')::int AS discord
           FROM id_cards WHERE ready_at <= now() AND revoked_at IS NULL`,
      );
      return renderCardBoard(stats!, baseUrl);
    },
  });
