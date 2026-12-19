/**
 * ข้อความประกาศฝึกใน Discord: ข้อความเดียวต่อการฝึก แก้ไขเมื่อจำนวนสมัคร ครูคุมฝึก หรือสถานะเปลี่ยน
 * ทุกการเปลี่ยนตั้ง discord_dirty แล้วค่อยส่ง ส่งไม่สำเร็จงานเบื้องหลังจะลองใหม่
 */
import type { Db, Queryable } from "../db/index.js";

const MAX_ATTEMPTS = 10;

export const TRAINING_STATUS = {
  open: "เปิดรับสมัคร",
  review: "ปิดการฝึกแล้ว รอตรวจผล",
  approved: "ผ่านการตรวจแล้ว",
  rejected: "ไม่ผ่านการตรวจ",
  cancelled: "ยกเลิกแล้ว",
} as const;
export type TrainingStatus = keyof typeof TRAINING_STATUS;

export interface BoardView {
  id: number;
  title: string;
  detail: string;
  course: string;
  fromName: string | null;
  toName: string | null;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  taken: number;
  status: TrainingStatus;
  trainers: string[];
}

export const rankRange = (from: string | null, to: string | null) =>
  from && to ? `${from} → ${to}` : from ? `ตั้งแต่ ${from} ขึ้นไป` : to ? `ต่ำกว่า ${to} → ${to}` : "ทุกยศ";

/** ข้อความมาจากผู้ใช้: กันจัดรูปแบบ ลิงก์ซ่อน และการแท็ก */
const clean = (s: string, max: number) => s.replace(/[\\*_~`|>[\]()#<@]/g, "\\$&").slice(0, max) || "-";
const stamp = (d: Date) => `<t:${Math.floor(new Date(d).getTime() / 1000)}:f>`;

export function renderTraining(v: BoardView, baseUrl: string, now = Date.now()) {
  const started = new Date(v.startsAt).getTime() <= now;
  const full = v.taken >= v.capacity;
  const open = v.status === "open" && !started;
  const state = v.status !== "open" ? TRAINING_STATUS[v.status] : started ? "ปิดรับสมัคร (ถึงเวลาฝึกแล้ว)" : full ? "เต็มแล้ว" : "เปิดรับสมัคร";
  const color = v.status === "cancelled" || v.status === "rejected" ? 0xff7a7a : v.status !== "open" ? 0x8a8f7a : open && !full ? 0x34e3a6 : 0xf2c75c;
  const filled = Math.round((Math.min(v.taken, v.capacity) / v.capacity) * 10);
  const custom = (action: string) => `train:${action}:${v.id}`;
  return {
    allowed_mentions: { parse: [] as string[] },
    embeds: [
      {
        title: `🎖️ ประกาศฝึก: ${clean(v.title, 200)}`,
        description: clean(v.detail, 1500),
        color,
        fields: [
          { name: "📘 หลักสูตร", value: clean(v.course, 200), inline: true },
          { name: "🪖 ยศ", value: clean(rankRange(v.fromName, v.toName), 300), inline: true },
          { name: "🕒 เวลา", value: `${stamp(v.startsAt)}\nถึง ${stamp(v.endsAt)}` },
          { name: "👥 สมัครแล้ว", value: `**${v.taken}/${v.capacity}** คน\n${"▰".repeat(filled)}${"▱".repeat(10 - filled)}`, inline: true },
          { name: "🎓 ครูคุมฝึก", value: clean(v.trainers.join(", ") || "ยังไม่มี", 900), inline: true },
          { name: "สถานะ", value: state },
        ],
        footer: { text: `ทหารสยาม | RTA · การฝึก #${v.id}` },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 3, label: "สมัครฝึก", custom_id: custom("apply"), disabled: !open || full },
          { type: 2, style: 2, label: "ถอนตัว", custom_id: custom("withdraw"), disabled: !open },
          // ปุ่มลิงก์ใช้ได้เฉพาะเว็บจริง (https)
          ...(baseUrl.startsWith("https://") ? [{ type: 2, style: 5, label: "ดูบนเว็บ", url: `${baseUrl}/?page=trainings` }] : []),
        ],
      },
    ],
  };
}

export async function boardView(q: Queryable, id: number): Promise<BoardView | null> {
  const [row] = await q.query<BoardView>(
    `SELECT t.id, t.title, t.detail, c.name AS course, t.from_name AS "fromName", t.to_name AS "toName",
            t.starts_at AS "startsAt", t.ends_at AS "endsAt", t.capacity, t.status,
            (SELECT count(*)::int FROM training_applications a
              WHERE a.training_id=t.id AND a.status='applied' AND a.attendance IS DISTINCT FROM 'absent') AS taken,
            COALESCE((SELECT json_agg(u.discord_name ORDER BY u.discord_name)
                        FROM training_trainers x JOIN users u ON u.id=x.user_id WHERE x.training_id=t.id), '[]') AS trainers
       FROM trainings t JOIN courses c ON c.id=t.course_id WHERE t.id=$1`,
    [id],
  );
  return row ?? null;
}

export const markDirty = (q: Queryable, id: number) =>
  q.query("UPDATE trainings SET discord_dirty=true, discord_attempts=0 WHERE id=$1", [id]);

export interface BoardConfig {
  botToken: string;
  channelId: string;
  baseUrl: string;
}

export function createTrainingBoard(db: Db, { botToken, channelId, baseUrl }: BoardConfig) {
  const enabled = !!botToken && !!channelId;

  function request(channel: string, message: string | null, body: object) {
    return fetch(`https://discord.com/api/v10/channels/${channel}/messages${message ? `/${message}` : ""}`, {
      method: message ? "PATCH" : "POST",
      headers: { authorization: `Bot ${botToken}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });
  }

  /** ส่งหรือแก้ข้อความของการฝึกนี้ คืน true เมื่อข้อความใน Discord เป็นปัจจุบัน */
  async function sync(id: number): Promise<boolean> {
    if (!enabled) return false;
    // วนอีกรอบถ้ามีการเปลี่ยนระหว่างกำลังส่ง
    for (let round = 0; round < 3; round++) {
      const [claim] = await db.query<{ channel: string | null; message: string | null }>(
        `UPDATE trainings SET discord_dirty=false, discord_lock_until=now() + interval '30 seconds'
          WHERE id=$1 AND discord_dirty AND (discord_lock_until IS NULL OR discord_lock_until < now())
          RETURNING discord_channel_id AS channel, discord_message_id AS message`,
        [id],
      );
      if (!claim) break;
      let failed = false;
      try {
        const view = await boardView(db, id);
        // การฝึกที่จบหรือเลยเวลาไปแล้วและไม่เคยประกาศ ไม่ต้องโพสต์ย้อนหลัง
        if (view && (claim.message || (view.status === "open" && new Date(view.startsAt).getTime() > Date.now()))) {
          const channel = claim.channel ?? channelId;
          const payload = renderTraining(view, baseUrl);
          // nonce กันโพสต์ซ้ำเมื่อรอบก่อนส่งถึงแล้วแต่คำตอบหาย
          const res = await request(channel, claim.message, claim.message ? payload : { ...payload, nonce: `training-${id}`, enforce_nonce: true });
          if (res.ok) {
            if (!claim.message) {
              const sent = (await res.json()) as { id?: string };
              if (sent.id) await db.query("UPDATE trainings SET discord_channel_id=$2, discord_message_id=$3 WHERE id=$1", [id, channel, sent.id]);
            }
          } else {
            console.error(`Discord training: HTTP ${res.status}`);
            // ข้อความถูกลบไปแล้ว: เลิกตาม ไม่โพสต์ซ้ำ
            failed = !(claim.message && res.status === 404);
          }
        }
      } catch (err) {
        console.error("Discord training:", (err as Error).message);
        failed = true;
      }
      await db.query(
        `UPDATE trainings SET discord_lock_until=NULL,
                discord_dirty = discord_dirty OR $2::boolean,
                discord_attempts = CASE WHEN $2::boolean THEN discord_attempts + 1 ELSE discord_attempts END
          WHERE id=$1`,
        [id, failed],
      );
      if (failed) return false;
    }
    const [row] = await db.query<{ ok: boolean }>(
      "SELECT (discord_message_id IS NOT NULL AND NOT discord_dirty) AS ok FROM trainings WHERE id=$1",
      [id],
    );
    return !!row?.ok;
  }

  return {
    enabled,
    sync,
    /** งานเบื้องหลัง: ปิดปุ่มเมื่อถึงเวลาเริ่ม และลองส่งข้อความที่ค้าง */
    async runDue() {
      if (!enabled) return;
      await db.query(
        `UPDATE trainings SET discord_dirty=true, discord_attempts=0, discord_started=true
          WHERE status='open' AND NOT discord_started AND starts_at <= now() AND discord_message_id IS NOT NULL`,
      );
      const due = await db.query<{ id: number }>(
        `SELECT id FROM trainings
          WHERE discord_dirty AND discord_attempts < $1 AND (discord_lock_until IS NULL OR discord_lock_until < now())
            AND (discord_message_id IS NOT NULL OR (status='open' AND starts_at > now()))
          ORDER BY id LIMIT 3`,
        [MAX_ATTEMPTS],
      );
      for (const { id } of due) await sync(id);
    },
  };
}
export type TrainingBoard = ReturnType<typeof createTrainingBoard>;
