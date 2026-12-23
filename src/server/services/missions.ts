/** ภารกิจอัตโนมัติ: นับเวลาประจำการจากเกม ตรวจครบเมื่อไรให้คะแนนเอง คนสั่งและคนตรวจคือระบบ */
import type { Db } from "../db/index.js";
import { missionsOf, type DutyFacts, type Mission } from "./courtRules.js";
import { ActionError } from "./errors.js";
import { nudge, type CardDeps } from "./idCards.js";

export type MissionDeps = CardDeps & { promote: (userId: number) => Promise<unknown> };
const TODAY = "(now() AT TIME ZONE 'Asia/Bangkok')::date";
export const CIVILIAN = ["ประชาชน", "นักโทษ"];
/** ขาดช่วงเกินนี้ถือว่าออกจากเกมไปแล้ว ไม่นับเวลา */
const GAP = "4 minutes";

const today = async (db: Db) => (await db.query<{ day: string }>(`SELECT ${TODAY}::text AS day`))[0]!.day;

/** แจ้งในเกมและหน้าเว็บ ไม่ส่งข้อความส่วนตัว เพราะเกิดทุกวัน */
async function brief(deps: CardDeps, items: { userId: number; text: string }[]) {
  if (!items.length) return;
  await deps.db.query("INSERT INTO player_notices (user_id,text) SELECT * FROM unnest($1::int[],$2::text[])", [items.map((i) => i.userId), items.map((i) => i.text)]);
  await nudge(deps, [...new Set(items.map((i) => i.userId))]);
}

async function facts(db: Db, userIds: number[], day: string, week: string) {
  return db.query<DutyFacts & { id: number }>(
    `SELECT u.id, COALESCE(d.seconds,0) AS seconds, COALESCE(d.unit_secs,0) AS unit, COALESCE(d.squad_secs,0) AS squad, COALESCE(d.evening_secs,0) AS evening,
            d.reported_at IS NOT NULL AS reported,
            (SELECT count(*)::int FROM game_feed g JOIN roblox_accounts a ON a.roblox_id=g.actor_id WHERE a.user_id=u.id AND g.kind='kill' AND g.actor_team=g.target_team
               AND g.target_id <> g.actor_id AND g.actor_team <> ALL($4) AND g.occurred_at >= $2::date::timestamp AT TIME ZONE 'Asia/Bangkok') AS "friendlyKills",
            (SELECT count(*)::int FROM duty_days w WHERE w.user_id=u.id AND w.day >= $3::date AND w.seconds >= 300) AS "weekDays",
            (SELECT COALESCE(sum(w.seconds),0)::int FROM duty_days w WHERE w.user_id=u.id AND w.day >= $3::date) AS "weekSeconds",
            (SELECT count(*)::int FROM training_applications t WHERE t.user_id=u.id AND t.attendance='present' AND t.checked_at >= $3::date::timestamp AT TIME ZONE 'Asia/Bangkok') AS "weekTrainings",
            (SELECT count(*)::int FROM assignment_members m WHERE m.user_id=u.id AND m.status='approved' AND m.reviewed_at >= $3::date::timestamp AT TIME ZONE 'Asia/Bangkok') AS "weekTasks"
       FROM users u LEFT JOIN duty_days d ON d.user_id=u.id AND d.day=$2::date
      WHERE u.id = ANY($1) AND u.status='active'`,
    [userIds, day, week, CIVILIAN],
  );
}

/** ให้คะแนนภารกิจที่ครบแล้ว แต่ละข้อได้ครั้งเดียว */
export async function settle(deps: MissionDeps, userIds: number[]): Promise<void> {
  if (!userIds.length) return;
  const { db } = deps;
  const day = await today(db);
  const set = missionsOf(day);
  const wins: { userId: number; ref: string; m: Mission }[] = [];
  for (const f of await facts(db, userIds, day, set.week)) {
    for (const m of set.daily) if (m.value(f) >= m.goal) wins.push({ userId: f.id, ref: `mission:${day}:${f.id}:${m.code}`, m });
    if (set.weekly.value(f) >= set.weekly.goal) wins.push({ userId: f.id, ref: `mission:w${set.week}:${f.id}:${set.weekly.code}`, m: set.weekly });
  }
  if (!wins.length) return;
  const fresh = await db.query<{ ref: string }>(
    `INSERT INTO point_entries (user_id,epoch,amount,reason,source,source_ref)
     SELECT u.id, u.points_epoch, w.amount, w.reason, 'mission', w.ref FROM unnest($1::int[],$2::int[],$3::text[],$4::text[]) AS w(user_id,amount,reason,ref) JOIN users u ON u.id=w.user_id
     ON CONFLICT (source_ref) DO NOTHING RETURNING source_ref AS ref`,
    [wins.map((w) => w.userId), wins.map((w) => w.m.points), wins.map((w) => `ภารกิจ: ${w.m.title}`), wins.map((w) => w.ref)],
  );
  const done = wins.filter((w) => fresh.some((f) => f.ref === w.ref));
  await brief(deps, done.map((w) => ({ userId: w.userId, text: `ภารกิจสำเร็จ: ${w.m.title} ได้ ${w.m.points} คะแนน` })));
  for (const id of new Set(done.map((w) => w.userId))) await deps.promote(id);
}

/** เกมส่งรายชื่อคนออนไลน์: นับเวลา แจ้งคำสั่งประจำวันครั้งแรก แล้วตรวจภารกิจ */
export async function onDuty(deps: MissionDeps, online: { id: string; team?: string | undefined }[]): Promise<void> {
  if (!online.length) return;
  const { db } = deps;
  const rows = await db.query<{ id: number }>(
    `WITH p AS (SELECT id, team, team IS NOT NULL AND team <> ALL($3) AS unit, count(*) OVER (PARTITION BY team) AS mates
                  FROM unnest($1::text[],$2::text[]) AS x(id,team)),
          live AS (SELECT DISTINCT ON (a.user_id) a.user_id, p.unit, p.unit AND p.mates >= 3 AS squad,
                          extract(hour FROM now() AT TIME ZONE 'Asia/Bangkok') BETWEEN 19 AND 21 AS evening
                     FROM p JOIN roblox_accounts a ON a.roblox_id=p.id JOIN users u ON u.id=a.user_id AND u.status='active' ORDER BY a.user_id),
          gain AS (SELECT l.*, CASE WHEN d.seen_at > now() - interval '${GAP}' THEN GREATEST(0, extract(epoch FROM now() - d.seen_at))::int ELSE 0 END AS s
                     FROM live l LEFT JOIN duty_days d ON d.user_id=l.user_id AND d.day=${TODAY})
     INSERT INTO duty_days AS d (user_id,day,seen_at) SELECT user_id, ${TODAY}, now() FROM gain
     ON CONFLICT (user_id,day) DO UPDATE SET seen_at=now(),
       seconds = d.seconds + (SELECT s FROM gain g WHERE g.user_id=d.user_id),
       unit_secs = d.unit_secs + (SELECT CASE WHEN unit THEN s ELSE 0 END FROM gain g WHERE g.user_id=d.user_id),
       squad_secs = d.squad_secs + (SELECT CASE WHEN squad THEN s ELSE 0 END FROM gain g WHERE g.user_id=d.user_id),
       evening_secs = d.evening_secs + (SELECT CASE WHEN evening THEN s ELSE 0 END FROM gain g WHERE g.user_id=d.user_id)
     RETURNING user_id AS id`,
    [online.map((o) => o.id), online.map((o) => o.team ?? null), CIVILIAN],
  );
  const ids = rows.map((r) => r.id);
  if (!ids.length) return;
  const news = await db.query<{ id: number }>(`UPDATE duty_days SET briefed_at=now() WHERE day=${TODAY} AND user_id=ANY($1) AND briefed_at IS NULL RETURNING user_id AS id`, [ids]);
  const set = missionsOf(await today(db));
  await brief(deps, news.map((n) => ({ userId: n.id, text: `คำสั่งวันนี้: ${set.daily.map((m) => m.title).join(" / ")}` })));
  await settle(deps, ids);
}

export async function reportIn(deps: MissionDeps, userId: number): Promise<void> {
  const [u] = await deps.db.query("SELECT 1 FROM users WHERE id=$1 AND status='active'", [userId]);
  if (!u) throw new ActionError(403, "บัญชียังไม่เปิดใช้งาน");
  await deps.db.query(`INSERT INTO duty_days (user_id,day,reported_at) VALUES ($1,${TODAY},now()) ON CONFLICT (user_id,day) DO UPDATE SET reported_at=COALESCE(duty_days.reported_at,now())`, [userId]);
  await settle(deps, [userId]);
}

export async function myMissions(deps: MissionDeps, userId: number) {
  await settle(deps, [userId]); // งานหรือการฝึกที่เพิ่งผ่านบนเว็บ
  const day = await today(deps.db);
  const set = missionsOf(day);
  const [[f], history, top] = await Promise.all([
    facts(deps.db, [userId], day, set.week),
    deps.db.query<{ reason: string; amount: number; at: string; ref: string }>("SELECT reason, amount, created_at AS at, source_ref AS ref FROM point_entries WHERE user_id=$1 AND source='mission' ORDER BY id DESC LIMIT 20", [userId]),
    deps.db.query<{ id: number; name: string; discordId: string | null; avatar: string | null; points: number }>(
      `SELECT u.id, u.discord_name AS name, u.discord_id AS "discordId", u.avatar, sum(p.amount)::int AS points FROM point_entries p JOIN users u ON u.id=p.user_id AND u.status='active'
        WHERE p.source='mission' AND p.created_at >= $1::date::timestamp AT TIME ZONE 'Asia/Bangkok' GROUP BY u.id ORDER BY points DESC, u.id LIMIT 5`, [set.week]),
  ]);
  const view = (m: Mission, ref: string) => {
    const value = f ? Math.min(m.goal, m.value(f)) : 0;
    return { code: m.code, title: m.title, hint: m.hint, points: m.points, goal: m.goal, unit: m.unit, value, done: value >= m.goal || history.some((h) => h.ref === ref) };
  };
  return {
    day,
    daily: set.daily.map((m) => view(m, `mission:${day}:${userId}:${m.code}`)),
    weekly: view(set.weekly, `mission:w${set.week}:${userId}:${set.weekly.code}`),
    history: history.map(({ ref: _ref, ...h }) => h),
    top,
  };
}
