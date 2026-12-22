/**
 * จับรางวัลประจำสัปดาห์ (ทุกวันอาทิตย์ 20:00 น.)
 * สิทธิ์ฟรีเท่านั้น: คนละ 1 สิทธิ์ และเพิ่มวันละ 1 เมื่อเข้าเล่นแมพ ไม่มีการจ่ายเงินจริง Robux หรือเงินในเกม
 * กฎชุมชน Roblox ห้ามใช้ของมีค่าในการเสี่ยงโชค ห้ามเพิ่มวิธีซื้อสิทธิ์
 * สุ่มจากเลขที่มีคนถือ จึงมีผู้ได้รางวัลเสมอ คนหนึ่งได้ไม่เกินหนึ่งรางวัลต่องวด
 */
import { randomInt } from "node:crypto";
import type { Db, Queryable } from "../db/index.js";
import { credit } from "./bank.js";
import { ActionError } from "./errors.js";

export const PRIZES = [
  { tier: 1, amount: 50_000, winners: 1 },
  { tier: 2, amount: 20_000, winners: 2 },
  { tier: 3, amount: 10_000, winners: 3 },
  { tier: 4, amount: 5_000, winners: 5 },
] as const;
export const MAX_RIGHTS = 5;
export const CLOSE_BEFORE_MS = 5 * 60_000;
const WEEK = 7 * 86_400_000;

export interface Round {
  id: number;
  startsAt: Date;
  drawsAt: Date;
}

/** วันอาทิตย์ 20:00 น. เวลาไทยถัดไป (13:00 UTC) */
export function nextDraw(after: number): Date {
  const d = new Date(after);
  d.setUTCHours(13, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  return d.getTime() > after ? d : new Date(d.getTime() + WEEK);
}

const openRound = async (q: Queryable, lock = "") =>
  (await q.query<Round>(`SELECT id, starts_at AS "startsAt", draws_at AS "drawsAt" FROM prize_rounds WHERE drawn_at IS NULL ${lock}`))[0];

export async function currentRound(q: Queryable, now = Date.now()): Promise<Round> {
  const round = await openRound(q);
  if (round) return round;
  await q.query("INSERT INTO prize_rounds (starts_at,draws_at) VALUES ($1,$2) ON CONFLICT DO NOTHING", [new Date(now), nextDraw(now)]);
  return (await openRound(q))!;
}

export const isClosed = (r: Round, now = Date.now()) => now >= new Date(r.drawsAt).getTime() - CLOSE_BEFORE_MS;

/** 1 สิทธิ์ฟรี + จำนวนวันที่เข้าเล่นในงวดนี้ */
async function rightsOf(q: Queryable, round: Round, robloxId: string): Promise<number> {
  const [row] = await q.query<{ days: number }>(
    `SELECT count(DISTINCT (occurred_at AT TIME ZONE 'Asia/Bangkok')::date)::int AS days
       FROM game_feed WHERE kind='join' AND actor_id=$1 AND occurred_at >= $2`,
    [robloxId, round.startsAt],
  );
  return Math.min(1 + row!.days, MAX_RIGHTS);
}

export async function myEntries(q: Queryable, round: Round, robloxId: string) {
  const [rights, rows] = await Promise.all([
    rightsOf(q, round, robloxId),
    q.query<{ number: string }>("SELECT number FROM prize_entries WHERE round_id=$1 AND roblox_id=$2 ORDER BY id", [round.id, robloxId]),
  ]);
  return { rights, numbers: rows.map((r) => r.number) };
}

/** เลขว่างสำหรับให้เลือก */
export async function suggest(q: Queryable, round: Round, count: number): Promise<string[]> {
  const picks = new Set<string>();
  while (picks.size < count + 4) picks.add(String(randomInt(1_000_000)).padStart(6, "0"));
  const taken = new Set((await q.query<{ number: string }>("SELECT number FROM prize_entries WHERE round_id=$1 AND number=ANY($2)", [round.id, [...picks]])).map((r) => r.number));
  return [...picks].filter((n) => !taken.has(n)).slice(0, count);
}

export interface Player {
  robloxId: string;
  username: string;
  discordId: string | null;
}

/** ใช้สิทธิ์หนึ่งครั้ง ไม่ระบุเลข = สุ่มให้ */
export async function enter(db: Db, player: Player, number?: string, now = Date.now()): Promise<{ number: string; left: number }> {
  if (number !== undefined && !/^\d{6}$/.test(number)) throw new ActionError(400, "ใส่เลข 6 หลัก เช่น 012345");
  await currentRound(db, now);
  return db.tx(async (q) => {
    // ล็อกงวดร่วมกัน: ระหว่างนี้จับรางวัลไม่ได้
    const round = await openRound(q, "FOR SHARE");
    if (!round || isClosed(round, now)) throw new ActionError(409, "งวดนี้ปิดรับแล้ว รอประกาศผลสักครู่ งวดใหม่เปิดหลังประกาศผล");
    if (player.discordId) {
      const [other] = await q.query<{ username: string }>(
        "SELECT username FROM prize_players WHERE round_id=$1 AND discord_id=$2 AND roblox_id<>$3",
        [round.id, player.discordId, player.robloxId],
      );
      if (other) throw new ActionError(409, `งวดนี้คุณใช้สิทธิ์ในชื่อ ${other.username} ไปแล้ว เปลี่ยนชื่อได้งวดหน้า`);
    }
    await q.query("INSERT INTO prize_players (round_id,roblox_id,username,discord_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [
      round.id, player.robloxId, player.username, player.discordId,
    ]);
    const [holder] = await q.query<{ discord_id: string | null }>(
      "SELECT discord_id FROM prize_players WHERE round_id=$1 AND roblox_id=$2 FOR UPDATE",
      [round.id, player.robloxId],
    );
    if (!holder) throw new ActionError(409, "งวดนี้คุณใช้สิทธิ์ในชื่ออื่นไปแล้ว");
    if (holder.discord_id && player.discordId && holder.discord_id !== player.discordId)
      throw new ActionError(409, "ชื่อในเกมนี้มีคนใช้สิทธิ์งวดนี้ไปแล้ว ถ้าเป็นชื่อของคุณ ให้ผูกบัญชี Roblox บนเว็บ แล้วแจ้งทีมงาน");
    if (!holder.discord_id && player.discordId)
      await q.query("UPDATE prize_players SET discord_id=$3 WHERE round_id=$1 AND roblox_id=$2", [round.id, player.robloxId, player.discordId]);

    const { rights, numbers } = await myEntries(q, round, player.robloxId);
    if (numbers.length >= rights)
      throw new ActionError(409, rights < MAX_RIGHTS ? "ใช้สิทธิ์ครบแล้ว เข้าเล่นแมพพรุ่งนี้จะได้เพิ่มอีก 1 สิทธิ์" : "ใช้สิทธิ์ครบ 5 ครั้งของงวดนี้แล้ว");
    for (const pick of number ? [number] : await suggest(q, round, 5)) {
      const [row] = await q.query("INSERT INTO prize_entries (round_id,roblox_id,number) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id", [round.id, player.robloxId, pick]);
      if (row) return { number: pick, left: rights - numbers.length - 1 };
    }
    throw new ActionError(409, number ? `เลข ${number} มีคนเลือกแล้ว ลองเลขอื่น` : "สุ่มเลขไม่สำเร็จ ลองอีกครั้ง");
  });
}

/** ถึงเวลาแล้วจับรางวัล คืนงวดที่จับได้ (เรียกซ้ำหรือพร้อมกันได้ จับครั้งเดียว) */
export async function drawDue(db: Db, now = Date.now()): Promise<number | null> {
  const round = await currentRound(db, now);
  if (new Date(round.drawsAt).getTime() > now) return null;
  return db.tx(async (q) => {
    const r = await openRound(q, "FOR UPDATE");
    if (!r || new Date(r.drawsAt).getTime() > now) return null;
    const pool = await q.query<{ id: number; robloxId: string; username: string }>(
      `SELECT e.id, e.roblox_id AS "robloxId", p.username FROM prize_entries e
         JOIN prize_players p ON p.round_id=e.round_id AND p.roblox_id=e.roblox_id WHERE e.round_id=$1 ORDER BY e.id`,
      [r.id],
    );
    if (!pool.length) {
      // ไม่มีคนร่วม: เลื่อนไปสัปดาห์หน้า
      await q.query("UPDATE prize_rounds SET draws_at=$2 WHERE id=$1", [r.id, nextDraw(now)]);
      return null;
    }
    // สับแบบ Fisher-Yates ด้วยตัวสุ่มของระบบรักษาความปลอดภัย
    for (let i = pool.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    const won = new Set<string>();
    const day = new Date(r.drawsAt).toLocaleDateString("th-TH", { dateStyle: "medium", timeZone: "Asia/Bangkok" });
    for (const prize of PRIZES) {
      for (let n = 0; n < prize.winners; n++) {
        const winner = pool.find((e) => !won.has(e.robloxId));
        if (!winner) break;
        won.add(winner.robloxId);
        await q.query("UPDATE prize_entries SET tier=$2, amount=$3 WHERE id=$1", [winner.id, prize.tier, prize.amount]);
        await credit(q, { robloxId: winner.robloxId, username: winner.username, amount: prize.amount, kind: "prize", note: `รางวัลที่ ${prize.tier} งวด ${day}` });
      }
    }
    await q.query("UPDATE prize_rounds SET drawn_at=now() WHERE id=$1", [r.id]);
    await q.query("INSERT INTO prize_rounds (starts_at,draws_at) VALUES ($1,$2)", [r.drawsAt, nextDraw(now)]);
    return r.id;
  });
}

export interface Winner {
  tier: number;
  amount: number;
  number: string;
  username: string;
  robloxId: string;
  discordId: string | null;
}
export const winnersOf = (q: Queryable, roundId: number) =>
  q.query<Winner>(
    `SELECT e.tier, e.amount, e.number, p.username, e.roblox_id AS "robloxId", p.discord_id AS "discordId"
       FROM prize_entries e JOIN prize_players p ON p.round_id=e.round_id AND p.roblox_id=e.roblox_id
      WHERE e.round_id=$1 AND e.tier IS NOT NULL ORDER BY e.tier, e.id`,
    [roundId],
  );

export async function roundStats(q: Queryable, roundId: number) {
  const [row] = await q.query<{ entries: number; players: number }>(
    "SELECT count(*)::int AS entries, count(DISTINCT roblox_id)::int AS players FROM prize_entries WHERE round_id=$1",
    [roundId],
  );
  return row!;
}

export async function pastRounds(q: Queryable, limit = 5) {
  const rounds = await q.query<{ id: number; drawsAt: Date }>('SELECT id, draws_at AS "drawsAt" FROM prize_rounds WHERE drawn_at IS NOT NULL ORDER BY id DESC LIMIT $1', [limit]);
  return Promise.all(
    rounds.map(async (r) => ({
      ...r,
      ...(await roundStats(q, r.id)),
      winners: (await winnersOf(q, r.id)).map(({ tier, amount, number, username }) => ({ tier, amount, number, username })),
    })),
  );
}
