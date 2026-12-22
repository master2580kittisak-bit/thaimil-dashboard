/**
 * บันทึกในเกม: ฆ่า, ใส่กุญแจมือ/ปล่อยตัว, เข้า/ออกเกม
 * เกมส่งเป็นชุด (type "feed") ทุกไม่กี่วินาที พร้อมรายชื่อคนที่อยู่ในเซิร์ฟเวอร์ตอนนั้น
 * เว็บเก็บลงตาราง game_feed แล้วส่งเข้าห้อง Discord ที่ตั้งไว้ (ห้องอ่านอย่างเดียว คนทั่วไปพิมพ์ไม่ได้)
 */
import { z } from "zod";
import type { Db, Queryable } from "../db/index.js";
import { ActionError } from "./errors.js";

export const FEED_KINDS = ["kill", "arrest", "release", "join", "leave"] as const;
export type FeedKind = (typeof FEED_KINDS)[number];

const text = (max: number) => z.string().trim().max(max);
const player = z.object({
  id: z.string().regex(/^\d{1,20}$/),
  name: text(40).min(1),
  team: text(60).optional(),
});
// Roblox แปลงตารางว่างเป็น [] จึงรับทั้งสองแบบ
const items = z.array(
  z.object({
    kind: z.enum(FEED_KINDS),
    at: z.number().int(),
    actor: player.optional(),
    target: player.optional(),
    weapon: text(40).optional(),
    area: text(60).optional(),
    distance: z.number().min(0).max(100_000).optional(),
    seconds: z.number().int().min(0).max(30 * 86_400).optional(), // ปล่อยตัว: ถูกคุมกี่วินาที / ออกเกม: อยู่กี่วินาที
    headshot: z.boolean().optional(),
  }),
).max(40);

export const feedSchema = z.object({
  items: items.default([]),
  online: z.array(player).max(100).optional(),
});
export type FeedBatch = z.infer<typeof feedSchema>;

/** เก็บชุดข้อมูลจากเกม (เรียกหลังบันทึก game_events สำเร็จ id จึงไม่ซ้ำ) */
export async function saveFeed(q: Queryable, eventId: string, placeId: string, jobId: string, batch: FeedBatch, now = Date.now()) {
  const nowSec = Math.floor(now / 1000);
  for (const [seq, it] of batch.items.entries()) {
    // เวลาจากเกมต้องไม่ล้ำอนาคต และไม่เก่ากว่า 1 ชั่วโมง (เซิร์ฟเวอร์ค้างแล้วส่งย้อนหลัง)
    const at = Math.min(nowSec, Math.max(nowSec - 3600, it.at));
    const detail: Record<string, unknown> = {};
    if (it.weapon) detail.weapon = it.weapon;
    if (it.area) detail.area = it.area;
    if (it.distance !== undefined) detail.distance = Math.round(it.distance);
    if (it.seconds !== undefined) detail.seconds = it.seconds;
    if (it.headshot) detail.headshot = true;
    await q.query(
      `INSERT INTO game_feed (event_id,seq,kind,job_id,actor_id,actor_name,actor_team,target_id,target_name,target_team,detail,occurred_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,to_timestamp($12)) ON CONFLICT (event_id,seq) DO NOTHING`,
      [eventId, seq, it.kind, jobId, it.actor?.id ?? null, it.actor?.name ?? null, it.actor?.team ?? null,
        it.target?.id ?? null, it.target?.name ?? null, it.target?.team ?? null, JSON.stringify(detail), at],
    );
  }
  if (batch.online) {
    await q.query(
      `INSERT INTO game_servers (job_id,place_id,players,seen_at) VALUES ($1,$2,$3,now())
       ON CONFLICT (job_id) DO UPDATE SET players=EXCLUDED.players, seen_at=now()`,
      [jobId, placeId, JSON.stringify(batch.online)],
    );
  }
}

/** เซิร์ฟเวอร์ที่เงียบเกินนี้ถือว่าปิดแล้ว */
const SERVER_STALE = "5 minutes";
const TODAY = "date_trunc('day', now() AT TIME ZONE 'Asia/Bangkok') AT TIME ZONE 'Asia/Bangkok'";

export interface FeedQuery {
  kind?: FeedKind | "fight" | "police" | "presence";
  before?: number;
  search?: string;
}

const GROUPS: Record<string, FeedKind[]> = {
  fight: ["kill"],
  police: ["arrest", "release"],
  presence: ["join", "leave"],
};

export async function listFeed(q: Queryable, query: FeedQuery) {
  const kinds = query.kind ? (GROUPS[query.kind] ?? [query.kind]) : [...FEED_KINDS];
  const params: unknown[] = [kinds];
  let where = "f.kind = ANY($1::text[])";
  if (query.before) {
    params.push(query.before);
    where += ` AND f.id < $${params.length}`;
  }
  const search = query.search?.trim().slice(0, 40);
  if (search) {
    params.push(`%${search.replace(/[\\%_]/g, "\\$&")}%`);
    where += ` AND (f.actor_name ILIKE $${params.length} OR f.target_name ILIKE $${params.length})`;
  }
  const rows = await q.query(
    `SELECT f.id, f.kind, f.job_id AS "jobId", f.actor_id AS "actorId", f.actor_name AS "actorName", f.actor_team AS "actorTeam",
            f.target_id AS "targetId", f.target_name AS "targetName", f.target_team AS "targetTeam",
            f.detail, f.occurred_at AS "at", ua.user_id AS "actorUserId", ut.user_id AS "targetUserId"
       FROM game_feed f
       LEFT JOIN roblox_accounts ua ON ua.roblox_id=f.actor_id
       LEFT JOIN roblox_accounts ut ON ut.roblox_id=f.target_id
      WHERE ${where}
      ORDER BY f.id DESC LIMIT 60`,
    params,
  );
  return { items: rows, more: rows.length === 60 };
}

export async function feedOverview(q: Queryable) {
  const servers = await q.query<{ jobId: string; players: { id: string; name: string; team?: string }[]; seenAt: string }>(
    `SELECT job_id AS "jobId", players, seen_at AS "seenAt" FROM game_servers
      WHERE seen_at > now() - interval '${SERVER_STALE}' ORDER BY jsonb_array_length(players) DESC`,
  );
  const [today] = await q.query<{ kills: number; arrests: number; joins: number; players: number }>(
    `SELECT count(*) FILTER (WHERE kind='kill')::int AS kills,
            count(*) FILTER (WHERE kind='arrest')::int AS arrests,
            count(*) FILTER (WHERE kind='join')::int AS joins,
            count(DISTINCT actor_id) FILTER (WHERE kind='join')::int AS players
       FROM game_feed WHERE occurred_at >= ${TODAY}`,
  );
  const top = (kind: FeedKind) =>
    q.query<{ id: string; name: string; count: number }>(
      `SELECT actor_id AS id, max(actor_name) AS name, count(*)::int AS count FROM game_feed
        WHERE kind=$1 AND occurred_at >= ${TODAY} AND actor_id IS NOT NULL
        GROUP BY actor_id ORDER BY count DESC, max(id) DESC LIMIT 5`,
      [kind],
    );
  // 24 ช่อง ช่องสุดท้ายคือชั่วโมงล่าสุด
  const activity24h = Array.from({ length: 24 }, () => 0);
  const hourly = await q.query<{ ago: number; count: number }>(
    `SELECT floor(extract(epoch FROM now() - occurred_at) / 3600)::int AS ago, count(*)::int AS count
       FROM game_feed WHERE kind IN ('kill','arrest') AND occurred_at > now() - interval '24 hours' GROUP BY 1`,
  );
  for (const h of hourly) if (h.ago >= 0 && h.ago < 24) activity24h[23 - h.ago] = h.count;
  return {
    servers: servers.map((s) => ({ jobId: s.jobId, players: s.players, seenAt: s.seenAt })),
    online: servers.reduce((n, s) => n + s.players.length, 0),
    today: today ?? { kills: 0, arrests: 0, joins: 0, players: 0 },
    topKillers: await top("kill"),
    topArrests: await top("arrest"),
    activity24h,
  };
}

export const pruneFeed = async (q: Queryable) => {
  await q.query("DELETE FROM game_feed WHERE occurred_at < now() - interval '60 days'");
  await q.query("DELETE FROM game_servers WHERE seen_at < now() - interval '1 day'");
};

// ---------- Discord ----------

// ชื่อมาจากผู้เล่น: กันไม่ให้กลายเป็นลิงก์ แท็ก หรือจัดรูปแบบ
export const esc = (s: string | null | undefined) => (s ?? "?").replace(/[\\*_~`|>[\]()#<@:]/g, "\\$&");
const who = (name: string | null, team: string | null) => `**${esc(name)}**${team ? ` (${esc(team)})` : ""}`;
const dur = (sec: number) =>
  sec >= 3600 ? `${Math.floor(sec / 3600)} ชม. ${Math.round((sec % 3600) / 60)} นาที` : sec >= 60 ? `${Math.round(sec / 60)} นาที` : `${sec} วินาที`;

interface Row {
  id: number;
  kind: FeedKind;
  job_id: string;
  actor_name: string | null;
  actor_team: string | null;
  target_name: string | null;
  target_team: string | null;
  detail: { weapon?: string; area?: string; distance?: number; seconds?: number; headshot?: boolean };
  unix: number;
}

export function feedLine(r: Row): string {
  const d = r.detail;
  const t = `<t:${r.unix}:T>`;
  const where = d.area ? ` · 📍 ${esc(d.area)}` : "";
  switch (r.kind) {
    case "kill": {
      const how = [d.weapon && `🔫 ${esc(d.weapon)}`, d.distance !== undefined && `${d.distance} ม.`, d.headshot && "เข้าหัว"].filter(Boolean).join(" · ");
      return r.actor_name
        ? `${t} ☠️ ${who(r.actor_name, r.actor_team)} สังหาร ${who(r.target_name, r.target_team)}${how ? ` · ${how}` : ""}${where}`
        : `${t} ☠️ ${who(r.target_name, r.target_team)} เสียชีวิต${where}`;
    }
    case "arrest":
      return `${t} 🔗 ${who(r.actor_name, r.actor_team)} ใส่กุญแจมือ ${who(r.target_name, r.target_team)}${d.weapon ? ` · ${esc(d.weapon)}` : ""}${where}`;
    case "release":
      return `${t} 🔓 ${r.actor_name ? `${who(r.actor_name, r.actor_team)} ปล่อยตัว ` : ""}${who(r.target_name, r.target_team)}${r.actor_name ? "" : " ได้รับการปล่อยตัว"}${d.seconds !== undefined ? ` · ถูกคุม ${dur(d.seconds)}` : ""}${where}`;
    case "join":
      return `${t} 🟢 ${who(r.actor_name, r.actor_team)} เข้าเกม`;
    case "leave":
      return `${t} 🔴 ${who(r.actor_name, r.actor_team)} ออกจากเกม${d.seconds !== undefined ? ` · อยู่ ${dur(d.seconds)}` : ""}`;
  }
}

const CHANNELS = [
  { column: "kill_id", kinds: ["kill"], title: "☠️ บันทึกการสังหาร", color: 0xc0392b },
  { column: "arrest_id", kinds: ["arrest", "release"], title: "🔗 บันทึกการจับกุม", color: 0x2e6fd8 },
  { column: "presence_id", kinds: ["join", "leave"], title: "🚪 เข้า-ออกเกม", color: 0x3f9b5a },
] as const;

type Channels = { category_id: string | null; kill_id: string | null; arrest_id: string | null; presence_id: string | null };
export const feedChannels = async (q: Queryable) => (await q.query<Channels>("SELECT category_id, kill_id, arrest_id, presence_id FROM game_feed_channels"))[0];

type Fetch = typeof fetch;

/** ส่งบันทึกที่ยังไม่ได้ส่งเข้า Discord รวมหลายบรรทัดต่อข้อความ (กันชนลิมิตของ Discord) */
export function createFeedPoster(db: Db, botToken: string, http: Fetch = fetch) {
  let running = false;
  return async function flush(): Promise<void> {
    if (!botToken || running) return;
    running = true;
    try {
      const ch = await feedChannels(db);
      if (!ch) return;
      // เก่าเกิน 1 ชั่วโมงไม่ส่งแล้ว (เช่น ห้องยังไม่ได้ตั้ง)
      await db.query("UPDATE game_feed SET posted_at=now() WHERE posted_at IS NULL AND occurred_at < now() - interval '1 hour'");
      for (const c of CHANNELS) {
        const channelId = ch[c.column];
        if (!channelId) continue;
        const rows = await db.query<Row>(
          `UPDATE game_feed SET posted_at=now()
            WHERE id IN (SELECT id FROM game_feed WHERE posted_at IS NULL AND kind = ANY($1::text[]) ORDER BY id LIMIT 15 FOR UPDATE SKIP LOCKED)
            RETURNING id, kind, job_id, actor_name, actor_team, target_name, target_team, detail, extract(epoch FROM occurred_at)::int AS unix`,
          [c.kinds],
        );
        if (!rows.length) continue;
        rows.sort((a, b) => a.id - b.id);
        const servers = [...new Set(rows.map((r) => r.job_id.slice(0, 6)))].join(", ");
        const res = await http(`https://discord.com/api/v10/channels/${channelId}/messages`, {
          method: "POST",
          headers: { authorization: `Bot ${botToken}`, "content-type": "application/json" },
          body: JSON.stringify({
            allowed_mentions: { parse: [] },
            embeds: [
              {
                title: c.title,
                color: c.color,
                description: rows.map(feedLine).join("\n").slice(0, 4000),
                footer: { text: `ทหารสยาม | RTA · เซิร์ฟเวอร์ ${servers}` },
                timestamp: new Date().toISOString(),
              },
            ],
          }),
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null);
        if (res?.ok) continue;
        console.error(`Discord feed: HTTP ${res?.status ?? "network"}`);
        const ids = rows.map((r) => r.id);
        // 429/เน็ตหลุด ส่งใหม่รอบหน้า; อย่างอื่นลองได้ 3 ครั้งแล้วข้าม
        await db.query(
          `UPDATE game_feed SET post_attempts = post_attempts + $2,
                  posted_at = CASE WHEN post_attempts + $2 >= 3 THEN now() END
            WHERE id = ANY($1::bigint[])`,
          [ids, res && res.status !== 429 ? 1 : 0],
        );
        break;
      }
    } catch (err) {
      console.error("Discord feed:", (err as Error).message);
    } finally {
      running = false;
    }
  };
}

// ---------- ตั้งห้องใน Discord ----------

const VIEW = 1n << 10n, SEND = 1n << 11n, EMBED = 1n << 14n, HISTORY = 1n << 16n, REACT = 1n << 6n;
const THREADS = (1n << 35n) | (1n << 36n) | (1n << 38n);
// คนทั่วไป: ดูและอ่านย้อนหลังได้ แต่พิมพ์ ตอบกระทู้ หรือกดอีโมจิไม่ได้
export const READ_ONLY = (everyone: string, bot: string) => [
  { id: everyone, type: 0, allow: String(VIEW | HISTORY), deny: String(SEND | REACT | THREADS) },
  // บอทต้องถือสิทธิ์ที่ห้าม @everyone ไว้เองด้วย ไม่งั้นสร้างห้องในหมวดไม่ได้ (Discord 50013)
  { id: bot, type: 1, allow: String(VIEW | SEND | EMBED | HISTORY | REACT | THREADS), deny: "0" },
];

const SETUP = [
  { column: "kill_id", name: "☠️・บันทึกการสังหาร", topic: "ใครฆ่าใคร ด้วยอะไร ที่ไหน เวลาเท่าไร (บอทแจ้งอัตโนมัติจากในเกม)" },
  { column: "arrest_id", name: "🔗・บันทึกการจับกุม", topic: "ใครใส่กุญแจมือใคร เวลาไหน ที่ไหน และการปล่อยตัว (บอทแจ้งอัตโนมัติ)" },
  { column: "presence_id", name: "🚪・เข้า-ออกเกม", topic: "รายชื่อคนเข้าและออกจากเกม (บอทแจ้งอัตโนมัติ)" },
] as const;

/** สร้างหมวดและห้องอ่านอย่างเดียว 3 ห้อง (ห้องที่ยังอยู่ใช้ของเดิม) */
export async function setupFeedChannels(db: Db, botToken: string, guildId: string, http: Fetch = fetch) {
  if (!botToken || !guildId) throw new ActionError(503, "ยังไม่ได้ตั้งบอท Discord หรือ Server ID");
  const api = async <T>(path: string, init?: { method: string; body: unknown }) => {
    const res = await http(`https://discord.com/api/v10${path}`, {
      method: init?.method ?? "GET",
      headers: { authorization: `Bot ${botToken}`, "content-type": "application/json", "x-audit-log-reason": "RTA web: game feed channels" },
      body: init ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 403) throw new ActionError(403, "บอทยังไม่มีสิทธิ์ Manage Channels ในเซิร์ฟเวอร์ Discord ให้เปิดสิทธิ์นี้ที่บทบาทของบอทก่อน");
    if (!res.ok) throw new ActionError(502, `Discord ตอบกลับ HTTP ${res.status}`);
    return (await res.json()) as T;
  };
  const me = await api<{ id: string }>("/users/@me");
  const existing = await api<{ id: string; type: number }[]>(`/guilds/${guildId}/channels`);
  const alive = new Set(existing.map((c) => c.id));
  const saved = await feedChannels(db);
  const overwrites = READ_ONLY(guildId, me.id);

  let category = saved?.category_id && alive.has(saved.category_id) ? saved.category_id : null;
  if (!category)
    category = (await api<{ id: string }>(`/guilds/${guildId}/channels`, {
      method: "POST",
      body: { name: "📡 บันทึกในเกม", type: 4, permission_overwrites: overwrites },
    })).id;

  const ids: Record<string, string> = {};
  for (const s of SETUP) {
    const current = saved?.[s.column];
    if (current && alive.has(current)) {
      // ห้องเดิม: บังคับสิทธิ์อ่านอย่างเดียวซ้ำ เผื่อมีคนไปแก้
      await api(`/channels/${current}`, { method: "PATCH", body: { permission_overwrites: overwrites } });
      ids[s.column] = current;
      continue;
    }
    ids[s.column] = (await api<{ id: string }>(`/guilds/${guildId}/channels`, {
      method: "POST",
      body: { name: s.name, type: 0, topic: s.topic, parent_id: category, permission_overwrites: overwrites },
    })).id;
  }
  await db.query(
    "UPDATE game_feed_channels SET category_id=$1, kill_id=$2, arrest_id=$3, presence_id=$4, updated_at=now()",
    [category, ids.kill_id, ids.arrest_id, ids.presence_id],
  );
  return { categoryId: category, ...ids };
}
