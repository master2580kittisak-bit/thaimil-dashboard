/** ห้องและแผงบัตรประจำตัวใน Discord: บอทสร้างห้องเองครั้งแรก แล้วแก้ข้อความเดียวให้ตรงกับยอดล่าสุด */
import { createHash } from "node:crypto";
import type { Db } from "../db/index.js";
import { READ_ONLY } from "./gameFeed.js";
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

export function createCardBoard(db: Db, botToken: string, guildId: string, baseUrl: string) {
  async function call<T>(method: "GET" | "POST" | "PATCH", path: string, body?: object): Promise<T> {
    const res = await fetch(`https://discord.com/api/v10${path}`, {
      method,
      headers: { authorization: `Bot ${botToken}`, "content-type": "application/json", "x-audit-log-reason": "RTA web: id card channel" },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  }

  /** สร้างห้องครั้งเดียว วางไว้หมวดเดียวกับห้องจับรางวัล */
  async function room() {
    const [claim] = await db.query<{ near: string | null }>(
      `UPDATE id_card_board SET synced_at=now() WHERE channel_id IS NULL AND synced_at < now() - interval '10 minutes'
       RETURNING (SELECT channel_id FROM prize_board) AS near`,
    );
    if (!claim) return;
    const [me, channels] = await Promise.all([
      call<{ id: string }>("GET", "/users/@me"),
      call<{ id: string; name: string; type: number; parent_id: string | null }[]>("GET", `/guilds/${guildId}/channels`),
    ]);
    // เคยสร้างสำเร็จแต่บันทึกไม่ทัน: ใช้ห้องเดิม ไม่สร้างซ้ำ
    const channel =
      channels.find((c) => c.type === 0 && c.name === ROOM) ??
      (await call<{ id: string }>("POST", `/guilds/${guildId}/channels`, {
        name: ROOM,
        type: 0,
        topic: "ทำบัตรประจำตัว ดูบัตรของตัวเอง และเช็กบัตรคนอื่น (กดปุ่มด้านล่าง คำตอบเห็นเฉพาะคุณ)",
        parent_id: channels.find((c) => c.id === claim.near)?.parent_id ?? null,
        permission_overwrites: READ_ONLY(guildId, me.id),
      }));
    await db.query("UPDATE id_card_board SET channel_id=$1, synced_at='epoch'", [channel.id]);
  }

  return async function sync(): Promise<void> {
    if (!botToken || !guildId) return;
    try {
      await room();
    } catch (err) {
      console.error("Discord card room:", (err as Error).message);
      return;
    }
    const [stats] = await db.query<{ main: number; discord: number }>(
      `SELECT count(*) FILTER (WHERE kind='main')::int AS main, count(*) FILTER (WHERE kind='discord')::int AS discord
         FROM id_cards WHERE ready_at <= now() AND revoked_at IS NULL`,
    );
    const payload = renderCardBoard(stats!, baseUrl);
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    const [claim] = await db.query<{ channel_id: string; message_id: string | null }>(
      `UPDATE id_card_board SET hash=$1, synced_at=now()
        WHERE channel_id IS NOT NULL AND hash IS DISTINCT FROM $1 AND synced_at < now() - interval '10 seconds'
        RETURNING channel_id, message_id`,
      [hash],
    );
    if (!claim) return;
    try {
      if (claim.message_id) await call("PATCH", `/channels/${claim.channel_id}/messages/${claim.message_id}`, payload);
      else {
        const { id } = await call<{ id: string }>("POST", `/channels/${claim.channel_id}/messages`, { ...payload, nonce: "idcard-board", enforce_nonce: true });
        await db.query("UPDATE id_card_board SET message_id=$1", [id]);
      }
    } catch (err) {
      console.error("Discord card board:", (err as Error).message);
      await db.query("UPDATE id_card_board SET hash=NULL");
    }
  };
}
