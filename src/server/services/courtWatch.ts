/**
 * ผู้ช่วยตรวจการอัตโนมัติ: ดูเหตุจากเกมทันทีที่เกมส่งมา และตรวจงาน การฝึก การเงินทุก 5 นาที
 * เป็นกติกาตายตัว (OFFENCES ใน courtRules.ts) ไม่ใช่ AI ที่ตีความเอง เจ้าของเว็บและเจ้าของแมพได้รับการยกเว้น
 */
import { openCase, courtTick, type CourtDeps } from "./court.js";
import type { Offence } from "./courtRules.js";
import type { FeedBatch } from "./gameFeed.js";
import { CIVILIAN, onDuty, type MissionDeps } from "./missions.js";

export type DutyDeps = CourtDeps & MissionDeps;

/** เหตุเดิมใน 10 นาทีเดียวกันแนบสำนวนครั้งเดียว */
const slot = () => Math.floor(Date.now() / 600_000);

export async function watchFeed(deps: DutyDeps, batch: FeedBatch): Promise<void> {
  if (batch.online) await onDuty(deps, batch.online);
  const actors = [...new Set(batch.items.filter((i) => i.kind === "kill" || i.kind === "arrest").map((i) => i.actor?.id))].filter((x): x is string => !!x);
  const leavers = [...new Set(batch.items.filter((i) => i.kind === "leave").map((i) => i.actor?.id))].filter((x): x is string => !!x);
  if (!actors.length && !leavers.length) return;
  const { db } = deps;
  const [state] = await db.query("SELECT 1 FROM court_state WHERE paused_until IS NULL OR paused_until < now()");
  if (!state) return;

  if (actors.length) {
    // นับเฉพาะเหตุหลังจากที่เคยแนบสำนวนข้อหาเดียวกันไปแล้ว เหตุหนึ่งจึงเอาผิดซ้ำไม่ได้
    const since = (offence: Offence, minutes: number) =>
      `GREATEST(now() - interval '${minutes} minutes', (SELECT started_at FROM court_state), (SELECT max(at) FROM case_refs WHERE user_id=a.user_id AND offence='${offence}'))`;
    const rows = await db.query<{ id: number; friendly: number; friendlyNames: string; hunt: number; huntName: string | null; spree: number; rearrest: number; rearrestName: string | null }>(
      `SELECT a.user_id AS id, f.n AS friendly, f.names AS "friendlyNames", COALESCE(h.n,0) AS hunt, h.name AS "huntName", s.n AS spree, COALESCE(r.n,0) AS rearrest, r.name AS "rearrestName"
         FROM roblox_accounts a
         CROSS JOIN LATERAL (SELECT count(*)::int AS n, COALESCE(string_agg(DISTINCT target_name, ', '),'') AS names FROM game_feed WHERE kind='kill' AND actor_id=a.roblox_id AND target_id<>actor_id
              AND actor_team=target_team AND actor_team <> ALL($2) AND occurred_at > ${since("friendly", 10)}) f
         LEFT JOIN LATERAL (SELECT count(*)::int AS n, max(target_name) AS name FROM game_feed WHERE kind='kill' AND actor_id=a.roblox_id AND target_id<>actor_id
              AND occurred_at > ${since("hunt", 10)} GROUP BY target_id ORDER BY 1 DESC LIMIT 1) h ON true
         CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM game_feed WHERE kind='kill' AND actor_id=a.roblox_id AND target_id<>actor_id AND occurred_at > ${since("spree", 5)}) s
         LEFT JOIN LATERAL (SELECT count(*)::int AS n, max(target_name) AS name FROM game_feed WHERE kind='arrest' AND actor_id=a.roblox_id AND target_id<>actor_id
              AND occurred_at > ${since("rearrest", 15)} GROUP BY target_id ORDER BY 1 DESC LIMIT 1) r ON true
        WHERE a.roblox_id = ANY($1)`,
      [actors, CIVILIAN],
    );
    for (const r of rows) {
      const open = (offence: Offence, text: string) => openCase(deps, r.id, offence, `feed:${offence}:${r.id}:${slot()}`, text);
      if (r.friendly >= 2) await open("friendly", `สังหารคนสังกัดเดียวกัน ${r.friendly} ครั้งใน 10 นาที: ${r.friendlyNames}`);
      if (r.hunt >= 4) await open("hunt", `สังหาร ${r.huntName} ${r.hunt} ครั้งใน 10 นาที`);
      if (r.spree >= 10) await open("spree", `สังหาร ${r.spree} ครั้งใน 5 นาที`);
      if (r.rearrest >= 3) await open("rearrest", `ใส่กุญแจมือ ${r.rearrestName} ${r.rearrest} ครั้งใน 15 นาที`);
    }
  }

  if (leavers.length) {
    const rows = await db.query<{ id: number; arrest: number; by: string | null; seconds: number }>(
      `SELECT a.user_id AS id, g.id AS arrest, g.actor_name AS by, extract(epoch FROM l.occurred_at - g.occurred_at)::int AS seconds
         FROM roblox_accounts a
         JOIN LATERAL (SELECT occurred_at FROM game_feed WHERE kind='leave' AND actor_id=a.roblox_id ORDER BY id DESC LIMIT 1) l ON true
         JOIN LATERAL (SELECT * FROM game_feed WHERE kind='arrest' AND target_id=a.roblox_id AND occurred_at BETWEEN l.occurred_at - interval '2 minutes' AND l.occurred_at ORDER BY id DESC LIMIT 1) g ON true
        WHERE a.roblox_id = ANY($1) AND g.occurred_at > (SELECT started_at FROM court_state)
          AND NOT EXISTS (SELECT 1 FROM game_feed x WHERE x.kind='release' AND x.target_id=a.roblox_id AND x.occurred_at >= g.occurred_at AND x.id > g.id)`,
      [leavers],
    );
    for (const r of rows) await openCase(deps, r.id, "escape", `arrest:${r.arrest}`, `ออกจากเกม ${r.seconds} วินาทีหลังถูก ${r.by ?? "เจ้าหน้าที่"} ใส่กุญแจมือ`);
  }
}

/** งานค้าง ขาดฝึก และเรื่องเงินที่ผู้บังคับบัญชายืนยันแล้ว */
async function sweep(deps: DutyDeps): Promise<void> {
  const { db } = deps;
  const [turn] = await db.query("UPDATE court_state SET swept_at=now() WHERE swept_at < now() - interval '5 minutes' RETURNING 1");
  if (!turn) return;
  const rows = await db.query<{ id: number; offence: Offence; ref: string; text: string }>(
    `WITH s AS (SELECT GREATEST(started_at, now() - interval '3 days') AS t FROM court_state)
     SELECT * FROM (
       SELECT m.user_id AS id, 'neglect' AS offence, 'task:' || m.id AS ref, 'ไม่ส่งงาน "' || x.title || '" ภายในกำหนด' AS text
         FROM assignment_members m JOIN assignments x ON x.id=m.assignment_id, s WHERE m.status='pending' AND x.cancelled_at IS NULL AND x.due_at < now() AND x.due_at > s.t
       UNION ALL
       SELECT p.user_id, 'absent', 'training:' || p.id, 'ไม่มาฝึก "' || t.title || '" ที่สมัครไว้'
         FROM training_applications p JOIN trainings t ON t.id=p.training_id, s WHERE p.attendance='absent' AND t.status<>'cancelled' AND p.checked_at > s.t
       UNION ALL
       SELECT m.user_id, 'money', 'money:' || m.id, m.rule || ': ' || m.detail FROM money_alerts m, s WHERE m.status='upheld' AND m.user_id IS NOT NULL AND m.decided_at > s.t
     ) e WHERE NOT EXISTS (SELECT 1 FROM case_refs r WHERE r.ref=e.ref) LIMIT 50`,
  );
  for (const r of rows) await openCase(deps, r.id, r.offence, r.ref, r.text);
}

export async function dutyTick(deps: DutyDeps): Promise<void> {
  await sweep(deps).catch((e: Error) => console.error("court sweep:", e.message));
  await courtTick(deps);
}
