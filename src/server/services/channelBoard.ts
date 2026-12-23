/** ห้องประกาศถาวรใน Discord: บอทสร้างห้องเองครั้งแรก แล้วแก้ข้อความเดียวให้ตรงกับข้อมูลล่าสุด */
import { createHash } from "node:crypto";
import type { Db } from "../db/index.js";
import { READ_ONLY } from "./gameFeed.js";

interface Board {
  table: "id_card_board" | "app_board" | "finance_board" | "court_board";
  room: string;
  topic: string;
  /** ชื่อใน Audit Log (อังกฤษ) และในบันทึกข้อผิดพลาด */
  name: string;
  render: () => Promise<object> | object;
}

const VIEW = 1n << 10n, CONNECT = 1n << 20n, SPEAK = 1n << 21n;
export const COURT_ROOM = "⚖️・ศาลทหาร";

type Method = "GET" | "POST" | "PATCH";
interface Channel { id: string; name: string; type: number; parent_id: string | null }

const discord = (botToken: string, name: string) => async <T>(method: Method, path: string, body?: object): Promise<T> => {
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    method,
    headers: { authorization: `Bot ${botToken}`, "content-type": "application/json", "x-audit-log-reason": `RTA web: ${name} channel` },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
};

/** ห้องเสียงสำหรับนัดพิจารณาคดี: สร้างครั้งเดียว ทุกคนเข้าฟังได้ */
export function createCourtRoom(db: Db, botToken: string, guildId: string) {
  const call = discord(botToken, "court voice");
  return async function sync(): Promise<void> {
    if (!botToken || !guildId) return;
    const [claim] = await db.query<{ near: string | null }>(
      `UPDATE court_state SET room_at=now() WHERE room_id IS NULL AND room_at < now() - interval '10 minutes'
       RETURNING (SELECT channel_id FROM prize_board) AS near`,
    );
    if (!claim) return;
    const channels = await call<Channel[]>("GET", `/guilds/${guildId}/channels`);
    const allow = String(VIEW | CONNECT | SPEAK);
    const channel =
      channels.find((c) => c.type === 2 && c.name === COURT_ROOM) ??
      (await call<{ id: string }>("POST", `/guilds/${guildId}/channels`, {
        name: COURT_ROOM,
        type: 2,
        parent_id: channels.find((c) => c.id === claim.near)?.parent_id ?? null,
        permission_overwrites: [{ id: guildId, type: 0, allow, deny: "0" }],
      }));
    await db.query("UPDATE court_state SET room_id=$1", [channel.id]);
  };
}

export function createChannelBoard(db: Db, botToken: string, guildId: string, board: Board) {
  const call = discord(botToken, board.name);

  /** สร้างห้องครั้งเดียว วางไว้หมวดเดียวกับห้องจับรางวัล */
  async function room() {
    const [claim] = await db.query<{ near: string | null }>(
      `UPDATE ${board.table} SET synced_at=now() WHERE channel_id IS NULL AND synced_at < now() - interval '10 minutes'
       RETURNING (SELECT channel_id FROM prize_board) AS near`,
    );
    if (!claim) return;
    const [me, channels] = await Promise.all([
      call<{ id: string }>("GET", "/users/@me"),
      call<Channel[]>("GET", `/guilds/${guildId}/channels`),
    ]);
    // เคยสร้างสำเร็จแต่บันทึกไม่ทัน: ใช้ห้องเดิม ไม่สร้างซ้ำ
    const channel =
      channels.find((c) => c.type === 0 && c.name === board.room) ??
      (await call<{ id: string }>("POST", `/guilds/${guildId}/channels`, {
        name: board.room,
        type: 0,
        topic: board.topic,
        parent_id: channels.find((c) => c.id === claim.near)?.parent_id ?? null,
        permission_overwrites: READ_ONLY(guildId, me.id),
      }));
    await db.query(`UPDATE ${board.table} SET channel_id=$1, synced_at='epoch'`, [channel.id]);
  }

  return async function sync(): Promise<void> {
    if (!botToken || !guildId) return;
    try {
      await room();
    } catch (err) {
      console.error(`Discord ${board.name} room:`, (err as Error).message);
      return;
    }
    const payload = await board.render();
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    const [claim] = await db.query<{ channel_id: string; message_id: string | null }>(
      `UPDATE ${board.table} SET hash=$1, synced_at=now()
        WHERE channel_id IS NOT NULL AND hash IS DISTINCT FROM $1 AND synced_at < now() - interval '10 seconds'
        RETURNING channel_id, message_id`,
      [hash],
    );
    if (!claim) return;
    try {
      if (claim.message_id) await call("PATCH", `/channels/${claim.channel_id}/messages/${claim.message_id}`, payload);
      else {
        const { id } = await call<{ id: string }>("POST", `/channels/${claim.channel_id}/messages`, { ...payload, nonce: `${board.name}-board`, enforce_nonce: true });
        await db.query(`UPDATE ${board.table} SET message_id=$1`, [id]);
      }
    } catch (err) {
      console.error(`Discord ${board.name} board:`, (err as Error).message);
      await db.query(`UPDATE ${board.table} SET hash=NULL`);
    }
  };
}
