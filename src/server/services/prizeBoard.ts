/** แผงจับรางวัลใน Discord: ข้อความเดียวที่แก้ตัวเลขเอง และโพสต์ประกาศผลทุกงวด */
import { createHash } from "node:crypto";
import type { Db } from "../db/index.js";
import { BANK_TOPIC } from "./bank.js";
import { esc } from "./gameFeed.js";
import type { OpenCloud } from "./openCloud.js";
import { CLOSE_BEFORE_MS, currentRound, drawDue, MAX_RIGHTS, PRIZES, roundStats, winnersOf, type Winner } from "./prizes.js";

const GOLD = 0xe4bb5b;
const MEDALS = ["", "🥇", "🥈", "🥉", "🎖️"];
const baht = (n: number) => `฿${n.toLocaleString("en-US")}`;
const unix = (d: Date | number) => Math.floor(new Date(d).getTime() / 1000);

export function renderBoard(round: { drawsAt: Date }, stats: { entries: number; players: number }, baseUrl: string) {
  const draw = unix(round.drawsAt);
  return {
    allowed_mentions: { parse: [] as string[] },
    embeds: [
      {
        title: "🎁 จับรางวัลประจำสัปดาห์ · ทหารสยาม",
        description: [
          `เลือกเลข 6 หลัก ลุ้นเงินในเกม **ฟรี** ไม่ต้องจ่ายอะไรเลย`,
          `จับรางวัล <t:${draw}:F> (<t:${draw}:R>)`,
        ].join("\n"),
        color: GOLD,
        fields: [
          { name: "รางวัล (เงินในเกม)", value: PRIZES.map((p) => `${MEDALS[p.tier]} รางวัลที่ ${p.tier} **${baht(p.amount)}** × ${p.winners}`).join("\n") },
          { name: "สิทธิ์", value: `ทุกคนได้ 1 สิทธิ์\nเข้าเล่นแมพวันละครั้ง +1\nสูงสุด ${MAX_RIGHTS} สิทธิ์ต่องวด`, inline: true },
          { name: "งวดนี้", value: `ผู้ร่วม **${stats.players}** คน\nเลขที่เลือกแล้ว **${stats.entries}**`, inline: true },
          { name: "รับเงินยังไง", value: `ระบบเติมเข้ากระเป๋าในเกมเอง ถ้าไม่ได้อยู่ในเกม เงินจะเข้าตอนเข้าเกมครั้งถัดไป\nปิดรับ <t:${draw - CLOSE_BEFORE_MS / 1000}:t>` },
        ],
        footer: { text: "กิจกรรมฟรี ไม่ใช่สลากกินแบ่งรัฐบาล ไม่มีการซื้อขายสิทธิ์" },
      },
    ],
    components: [
      {
        type: 1,
        components: [
          { type: 2, style: 3, label: "รับสิทธิ์ / เลือกเลข", emoji: { name: "🎟️" }, custom_id: "prize:open" },
          { type: 2, style: 1, label: "เช็กยอดเงินในเกม", emoji: { name: "💰" }, custom_id: "prize:check" },
          ...(baseUrl.startsWith("https://") ? [{ type: 2, style: 5, label: "เล่นบนเว็บ", url: `${baseUrl}/?page=prizes` }] : []),
        ],
      },
    ],
  };
}

export function renderResult(round: { drawsAt: Date }, stats: { entries: number; players: number }, winners: Winner[]) {
  const mention = winners.flatMap((w) => (w.discordId ? [w.discordId] : []));
  return {
    // แท็กเฉพาะผู้ได้รางวัลที่ร่วมผ่าน Discord
    allowed_mentions: { parse: [] as string[], users: [...new Set(mention)] },
    content: mention.length ? `ยินดีด้วย ${mention.map((id) => `<@${id}>`).join(" ")}` : "",
    embeds: [
      {
        title: "🏆 ผลจับรางวัลประจำสัปดาห์",
        description: `งวด <t:${unix(round.drawsAt)}:D> · ผู้ร่วม ${stats.players} คน จาก ${stats.entries} เลข`,
        color: GOLD,
        fields: PRIZES.flatMap((p) => {
          const rows = winners.filter((w) => w.tier === p.tier);
          return rows.length ? [{ name: `${MEDALS[p.tier]} รางวัลที่ ${p.tier} · ${baht(p.amount)}`, value: rows.map((w) => `\`${w.number}\` ${esc(w.username)}`).join("\n") }] : [];
        }),
        footer: { text: "เงินเข้ากระเป๋าในเกมอัตโนมัติ งวดใหม่เปิดรับแล้ว" },
      },
    ],
  };
}

export function createPrizeBoard(db: Db, botToken: string, baseUrl: string) {
  const request = (method: "POST" | "PATCH", path: string, body: object) =>
    fetch(`https://discord.com/api/v10/channels/${path}`, {
      method,
      headers: { authorization: `Bot ${botToken}`, "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8_000),
    });

  /** แก้แผงให้ตรงกับข้อมูลล่าสุด (ไม่ถี่กว่าทุก 10 วินาที) */
  async function sync() {
    if (!botToken) return;
    const round = await currentRound(db);
    const payload = renderBoard(round, await roundStats(db, round.id), baseUrl);
    const hash = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
    const [claim] = await db.query<{ channel_id: string; message_id: string | null }>(
      `UPDATE prize_board SET hash=$1, synced_at=now()
        WHERE channel_id IS NOT NULL AND hash IS DISTINCT FROM $1 AND synced_at < now() - interval '10 seconds'
        RETURNING channel_id, message_id`,
      [hash],
    );
    if (!claim) return;
    try {
      const res = await (claim.message_id
        ? request("PATCH", `${claim.channel_id}/messages/${claim.message_id}`, payload)
        : request("POST", `${claim.channel_id}/messages`, { ...payload, nonce: "prize-board", enforce_nonce: true }));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (!claim.message_id) await db.query("UPDATE prize_board SET message_id=$1", [((await res.json()) as { id: string }).id]);
    } catch (err) {
      console.error("Discord prize board:", (err as Error).message);
      await db.query("UPDATE prize_board SET hash=NULL");
    }
  }

  async function announce() {
    if (!botToken) return;
    const [r] = await db.query<{ id: number; drawsAt: Date; channel: string }>(
      `UPDATE prize_rounds SET announced_at=now(), announce_tries=announce_tries+1
        WHERE id=(SELECT id FROM prize_rounds WHERE drawn_at IS NOT NULL AND announced_at IS NULL AND announce_tries < 10 ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
          AND (SELECT channel_id FROM prize_board) IS NOT NULL
        RETURNING id, draws_at AS "drawsAt", (SELECT channel_id FROM prize_board) AS channel`,
    );
    if (!r) return;
    try {
      const res = await request("POST", `${r.channel}/messages`, {
        ...renderResult(r, await roundStats(db, r.id), await winnersOf(db, r.id)),
        nonce: `prize-result-${r.id}`,
        enforce_nonce: true,
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch (err) {
      console.error("Discord prize result:", (err as Error).message);
      await db.query("UPDATE prize_rounds SET announced_at=NULL WHERE id=$1", [r.id]);
    }
  }

  return { sync, announce };
}
export type PrizeBoard = ReturnType<typeof createPrizeBoard>;

/** จับรางวัลเมื่อถึงเวลา บอกเกมให้มารับเงิน แล้วอัปเดต Discord */
export async function runPrizes(db: Db, cloud: Pick<OpenCloud, "publish">, board: PrizeBoard) {
  const drawn = await drawDue(db);
  // เกมถามเองทุกนาทีอยู่แล้ว สะกิดไม่สำเร็จจึงไม่เป็นไร
  if (drawn) await cloud.publish(BANK_TOPIC, { users: (await winnersOf(db, drawn)).map((w) => w.robloxId) }).catch(() => {});
  await board.announce();
  await board.sync();
}
