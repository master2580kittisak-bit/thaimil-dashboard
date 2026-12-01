import type { Db } from "../db/index.js";
import { can, loadAccess, outranks } from "./access.js";
import { audit, type Source } from "./audit.js";
import { TEAM_ANY_LEVEL, TEAM_SELF_LEVEL } from "./levels.js";
import { ActionError } from "./errors.js";
import type { RobloxApi } from "./roblox.js";
import { assertTeam } from "./teamRegistry.js";

/**
 * หลังเขียนสำเร็จจะตรวจซ้ำตามช่วงนี้ (วินาที): เซิร์ฟเวอร์เกมเซฟข้อมูลจาก session ทับได้
 * ถ้าข้อความ TeamUnlock ไปไม่ถึงและผู้เล่นยังออนไลน์อยู่
 */
export const RECHECK_SECONDS = [60, 600, 3600, 21600, 86400];
export const MAX_ATTEMPTS = 8;

/** บันทึกความต้องการ (ตรวจสิทธิ์ + Log) ยังไม่ยิง Roblox: ใช้ร่วมกันทั้งเว็บและบอท */
export function requestTeam(
  db: Db,
  actorId: number,
  targetId: number,
  team: string,
  unlocked: boolean,
  source: Source = "web",
): Promise<{ robloxId: string }> {
  return db.tx(async (q) => {
    await assertTeam(q, team);
    const actor = await loadAccess(q, actorId);
    const target = await loadAccess(q, targetId);
    if (!target) throw new ActionError(404, "ไม่พบสมาชิก");
    if (!actor || !can(actor, unlocked ? "team.unlock" : "team.lock", team))
      throw new ActionError(403, "คุณไม่มีสิทธิ์จัดการสังกัดนี้");
    // ข้ามลำดับได้ (นับเฉพาะบทบาทที่ไม่จำกัดกรม):
    // ของตัวเอง ตั้งแต่ผู้บัญชาการสูงสุด / ปลดล็อกให้ทุกคน ตั้งแต่บอร์ดบริหาร
    // ส่วนการล็อกของคนอื่นยังต้องลำดับสูงกว่า กันบอร์ดล็อกกันเองหรือล็อกเจ้าของเว็บ
    const override = actorId === targetId ? actor.level >= TEAM_SELF_LEVEL : unlocked && actor.level >= TEAM_ANY_LEVEL;
    if (!override && !outranks(actor, target, team)) throw new ActionError(403, "จัดการได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");
    if (unlocked && target.status === "suspended") throw new ActionError(409, "สมาชิกถูกระงับ ปลดล็อกสังกัดไม่ได้");
    const [account] = await q.query<{ roblox_id: string; username: string }>(
      "SELECT roblox_id,username FROM roblox_accounts WHERE user_id=$1",
      [targetId],
    );
    if (!account) throw new ActionError(409, "สมาชิกยังไม่ได้เชื่อมบัญชี Roblox");

    await q.query(
      `INSERT INTO team_unlocks (roblox_id,team_name,unlocked,user_id,changed_by,next_run_at)
       VALUES ($1,$2,$3,$4,$5,now())
       ON CONFLICT (roblox_id,team_name) DO UPDATE SET unlocked=excluded.unlocked, user_id=excluded.user_id,
         changed_by=excluded.changed_by, status='pending', stage=0, attempts=0, next_run_at=now(),
         last_error=NULL, version=team_unlocks.version+1, updated_at=now()`,
      [account.roblox_id, team, unlocked, targetId, actorId],
    );
    await audit(q, {
      actorId,
      source,
      action: unlocked ? "team.unlock" : "team.lock",
      targetId,
      detail: { team, roblox: account.username },
    });
    return { robloxId: account.roblox_id };
  });
}

interface Job {
  roblox_id: string;
  team_name: string;
  unlocked: boolean;
  user_id: number | null;
  stage: number;
  attempts: number;
  version: number;
}

export function createSyncer(db: Db, roblox: RobloxApi) {
  // ทำทีละงาน: การแก้หลายสังกัดของคนเดียวกันพร้อมกันจะเขียนทับกันเอง
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn);
    queue = next.catch(() => {});
    return next;
  };

  async function run(robloxId: string, team: string): Promise<void> {
    const [job] = await db.query<Job>(
      // จองงาน 2 นาที: อินสแตนซ์อื่นจะไม่หยิบซ้ำ ถ้าตายกลางคันจะถูกลองใหม่เอง
      `UPDATE team_unlocks SET next_run_at = now() + interval '2 minutes'
        WHERE roblox_id=$1 AND team_name=$2 AND next_run_at <= now()
        RETURNING roblox_id,team_name,unlocked,user_id,stage,attempts,version`,
      [robloxId, team],
    );
    if (!job) return;
    const key = [job.roblox_id, job.team_name, job.version];

    try {
      let write = job.stage === 0;
      if (!write) {
        const state = await roblox.readPlayerState(job.roblox_id);
        write = state.unlockedTeams.includes(job.team_name) !== job.unlocked;
        if (write)
          await audit(db, {
            actorId: null,
            source: "system",
            action: "team.resync",
            targetId: job.user_id ?? undefined,
            detail: { team: job.team_name },
          });
      }
      if (write) await roblox.setTeam(job.roblox_id, job.team_name, job.unlocked);
      // รอบตรวจแรกส่งข้อความซ้ำ เผื่อรอบแรกไปไม่ถึง
      if (write || job.stage === 1) await roblox.publishTeam(job.roblox_id, job.team_name, job.unlocked);

      const delay = RECHECK_SECONDS[job.stage] ?? null;
      const done = await db.query(
        `UPDATE team_unlocks SET status='synced', stage=stage+1, attempts=0, last_error=NULL,
                next_run_at = CASE WHEN $4::int IS NULL THEN NULL ELSE now() + make_interval(secs => $4::int) END
          WHERE roblox_id=$1 AND team_name=$2 AND version=$3 RETURNING 1`,
        [...key, delay],
      );
      if (done.length)
        await db.query(
          `UPDATE roblox_accounts SET unlocked_teams =
             CASE WHEN $3::boolean THEN (unlocked_teams - $2::text) || to_jsonb($2::text) ELSE unlocked_teams - $2::text END
            WHERE roblox_id=$1`,
          [job.roblox_id, job.team_name, job.unlocked],
        );
    } catch (err) {
      const message = err instanceof ActionError ? err.message : "เกิดข้อผิดพลาดภายใน";
      if (!(err instanceof ActionError)) console.error("team sync:", (err as Error).message);
      const attempts = job.attempts + 1;
      const giveUp = attempts >= MAX_ATTEMPTS;
      const backoff = giveUp ? null : Math.min(30 * 2 ** (attempts - 1), 3600);
      const failed = await db.query(
        `UPDATE team_unlocks SET attempts=$4, last_error=$5, status=$6,
                next_run_at = CASE WHEN $7::int IS NULL THEN NULL ELSE now() + make_interval(secs => $7::int) END
          WHERE roblox_id=$1 AND team_name=$2 AND version=$3 RETURNING 1`,
        [...key, attempts, message, giveUp ? "failed" : "pending", backoff],
      );
      if (giveUp && failed.length)
        await audit(db, {
          actorId: null,
          source: "system",
          action: "team.sync_failed",
          targetId: job.user_id ?? undefined,
          detail: { team: job.team_name, error: message },
        });
    }
  }

  return {
    run: (robloxId: string, team: string) => serial(() => run(robloxId, team)),
    async runDue(): Promise<void> {
      const due = await db.query<{ roblox_id: string; team_name: string }>(
        "SELECT roblox_id,team_name FROM team_unlocks WHERE next_run_at <= now() ORDER BY next_run_at LIMIT 20",
      );
      for (const j of due) await serial(() => run(j.roblox_id, j.team_name));
    },
  };
}

export type TeamSyncer = ReturnType<typeof createSyncer>;
