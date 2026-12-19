/**
 * ในแมพ: ประกาศกลางจอ ป้ายนักเรียนเตรียมฝึก และล็อกโซนลานฝึก
 * ป้ายกับโซน: เว็บคำนวณสถานะทั้งก้อน เขียนลง DataStore "PlayerData" คีย์ GLOBAL_WEB_STAGE
 * แล้วส่ง { type = "state" } ทาง MessagingService "WebStage" เกมจึงไม่ต้องเรียกฐานข้อมูลของเว็บเอง
 * ประกาศ: ส่งทาง MessagingService อย่างเดียว เห็นเฉพาะเซิร์ฟเวอร์ที่เปิดอยู่
 * สคริปต์ฝั่งแมพ: Server.WebStage
 */
import { createHash, randomUUID } from "node:crypto";
import type { Db } from "../db/index.js";
import { loadAccess, type Access } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import { assignLevel, canLockZone, STAFF_LEVEL, TRAINER_TEAM } from "./levels.js";
import type { OpenCloud } from "./openCloud.js";
import { ANNOUNCE_COOLDOWN_SECONDS, ANNOUNCE_MAX, ANNOUNCE_MIN, LOCK_MINUTES, TRAINING_ZONES, type ZoneId } from "./stageOptions.js";

export const STAGE_TOPIC = "WebStage";
export const STAGE_KEY = "GLOBAL_WEB_STAGE";
/** เพดานของ MessagingService คือ 1 KB ต่อข้อความ */
const MAX_MESSAGE_BYTES = 1000;

export interface StageState {
  /** robloxId -> หลักสูตรที่เตรียมฝึก และเวลาหมดอายุ (วินาที) */
  students: Record<string, { c: string; u: number }>;
  /** โซนที่ล็อกอยู่: เวลาหมดอายุ และ robloxId ของผู้เข้าฝึก/ครูคุมฝึกที่เข้าได้ */
  zones: Partial<Record<ZoneId, { u: number; allow: string[] }>>;
  /** ครูฝึก/500+/กรมยุทธ เข้าได้ทุกโซน (ส่งเฉพาะตอนมีโซนล็อก) */
  staff: string[];
}

const hashOf = (s: StageState) => createHash("sha256").update(JSON.stringify(s)).digest("hex");
const EMPTY_HASH = hashOf({ students: {}, zones: {}, staff: [] });

/** ล็อกที่ยังมีผล: ยังไม่หมดเวลา และการฝึกที่ผูกไว้ยังเปิดอยู่ */
const ACTIVE_LOCKS = `FROM zone_locks z LEFT JOIN trainings k ON k.id=z.training_id
  WHERE z.expires_at > now() AND (z.training_id IS NULL OR k.status='open')`;
/** การฝึกที่ล็อกนี้ครอบคลุม */
const COVERED = `t.status='open' AND (t.id=z.training_id OR (z.training_id IS NULL AND t.starts_at < z.expires_at AND t.ends_at > z.locked_at))`;

export function createGameStage(db: Db, cloud: Pick<OpenCloud, "writeEntry" | "publish" | "keyOwner">, enabled: boolean) {
  async function actor(userId: number) {
    const access = await loadAccess(db, userId);
    if (!access) throw new ActionError(404, "ไม่พบสมาชิก");
    const [user] = await db.query<{ team: string | null }>("SELECT primary_team AS team FROM users WHERE id=$1", [userId]);
    return { access, zone: canLockZone(access, user!.team), announce: assignLevel(access) > 0 };
  }
  const requireEnabled = () => {
    if (!enabled) throw new ActionError(503, "ยังไม่ได้ตั้งค่า ROBLOX_API_KEY จึงส่งเข้าแมพไม่ได้");
  };

  async function snapshot(): Promise<StageState> {
    const students = await db.query<{ id: string; c: string; u: number }>(
      `SELECT DISTINCT ON (rb.roblox_id) rb.roblox_id AS id, c.name AS c,
              floor(extract(epoch FROM t.ends_at + interval '1 day'))::float8 AS u
         FROM training_applications a
         JOIN trainings t ON t.id=a.training_id JOIN courses c ON c.id=t.course_id
         JOIN users m ON m.id=a.user_id JOIN roblox_accounts rb ON rb.user_id=m.id
        WHERE a.status='applied' AND a.is_student AND a.attendance IS NULL AND t.status='open'
          AND t.ends_at > now() - interval '1 day' AND m.status='active'
        ORDER BY rb.roblox_id, t.starts_at, t.id`,
    );
    const locks = await db.query<{ zone: ZoneId; u: number }>(
      `SELECT z.zone_id AS zone, floor(extract(epoch FROM z.expires_at))::float8 AS u ${ACTIVE_LOCKS} ORDER BY z.zone_id`,
    );
    const state: StageState = { students: {}, zones: {}, staff: [] };
    for (const s of students) state.students[s.id] = { c: s.c, u: s.u };
    if (!locks.length) return state;

    const allowed = await db.query<{ zone: ZoneId; id: string }>(
      `SELECT DISTINCT z.zone_id AS zone, rb.roblox_id AS id
         FROM zone_locks z
         JOIN trainings t ON ${COVERED}
         JOIN (SELECT training_id, user_id FROM training_applications WHERE status='applied' AND attendance IS DISTINCT FROM 'absent'
               UNION SELECT training_id, user_id FROM training_trainers) p ON p.training_id=t.id
         JOIN users m ON m.id=p.user_id AND m.status='active'
         JOIN roblox_accounts rb ON rb.user_id=m.id
        WHERE z.expires_at > now()
        ORDER BY 1, 2`,
    );
    for (const l of locks) state.zones[l.zone] = { u: l.u, allow: allowed.filter((a) => a.zone === l.zone).map((a) => a.id) };

    const staff = await db.query<{ id: string }>(
      `SELECT rb.roblox_id AS id FROM users m JOIN roblox_accounts rb ON rb.user_id=m.id
        WHERE m.status='active' AND (m.primary_team=$1 OR EXISTS (
          SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id WHERE ur.user_id=m.id
             AND (r.key IN ('owner','chief') OR ur.team_scope=$1
                  OR (ur.team_scope='' AND (r.key='trainer' OR r.level >= $2)))))
        ORDER BY 1`,
      [TRAINER_TEAM, STAFF_LEVEL],
    );
    state.staff = staff.map((s) => s.id);
    return state;
  }

  const release = () => db.query("UPDATE game_stage SET lease_until='-infinity'");

  /** ส่งสถานะเข้าแมพถ้าต่างจากที่ส่งไปล่าสุด คืน false = ยังไม่ถึงแมพ (งานเบื้องหลังจะลองใหม่) */
  async function sync(): Promise<boolean> {
    if (!enabled) return false;
    // วนซ้ำเพื่อเก็บการเปลี่ยนแปลงที่เกิดระหว่างกำลังส่ง
    for (let round = 0; round < 3; round++) {
      const [claim] = await db.query<{ hash: string | null }>(
        "UPDATE game_stage SET lease_until=now() + interval '30 seconds' WHERE lease_until < now() RETURNING pushed_hash AS hash",
      );
      if (!claim) return false;
      try {
        const state = await snapshot();
        const hash = hashOf(state);
        if (hash === (claim.hash ?? EMPTY_HASH)) {
          await release();
          return true;
        }
        await cloud.writeEntry(STAGE_KEY, state);
        await cloud.publish(STAGE_TOPIC, { type: "state" });
        await db.query("UPDATE game_stage SET pushed_hash=$1, pushed_at=now(), error=NULL, lease_until='-infinity'", [hash]);
      } catch (err) {
        const message = err instanceof ActionError ? err.message : "ส่งเข้าแมพไม่สำเร็จ";
        console.error("game stage:", (err as Error).message);
        // ล้าง hash: อาจเขียน DataStore ไปแล้วแต่แจ้งเกมไม่สำเร็จ ต้องส่งใหม่แม้สถานะจะกลับเป็นเหมือนเดิม
        await db.query("UPDATE game_stage SET pushed_hash='', error=$1, lease_until='-infinity'", [message]);
        return false;
      }
    }
    return true;
  }

  return {
    enabled,
    sync,
    snapshot,

    async overview(userId: number) {
      const me = await actor(userId);
      if (!me.zone && !me.announce) throw new ActionError(403, "หน้านี้สำหรับครูฝึกและกรมยุทธศึกษาทหารบก");
      const locks = await db.query<{ zone: string; by: string | null; until: Date; trainingId: number | null; training: string | null }>(
        `SELECT z.zone_id AS zone, u.discord_name AS by, z.expires_at AS until, z.training_id AS "trainingId", k.title AS training
           ${ACTIVE_LOCKS.replace("WHERE", "LEFT JOIN users u ON u.id=z.locked_by WHERE")}`,
      );
      const trainings = await db.query(
        `SELECT t.id, t.title, t.starts_at AS "startsAt",
                count(a.id)::int AS applicants, count(a.id) FILTER (WHERE rb.user_id IS NULL)::int AS unlinked
           FROM trainings t
           LEFT JOIN training_applications a ON a.training_id=t.id AND a.status='applied' AND a.attendance IS DISTINCT FROM 'absent'
           LEFT JOIN roblox_accounts rb ON rb.user_id=a.user_id
          WHERE t.status='open' AND t.ends_at > now()
          GROUP BY t.id ORDER BY t.starts_at, t.id LIMIT 50`,
      );
      const announcements = me.announce
        ? await db.query(
            `SELECT g.id, g.text, g.sent_at AS "sentAt", u.discord_name AS by
               FROM game_announcements g LEFT JOIN users u ON u.id=g.sent_by ORDER BY g.id DESC LIMIT 10`,
          )
        : [];
      const [sent] = await db.query<{ hash: string | null; pushedAt: Date | null; error: string | null }>(
        'SELECT pushed_hash AS hash, pushed_at AS "pushedAt", error FROM game_stage',
      );
      const state = await snapshot();
      return {
        enabled,
        canAnnounce: me.announce,
        canZone: me.zone,
        zones: TRAINING_ZONES.map((z) => ({ ...z, lock: locks.find((l) => l.zone === z.id) ?? null })),
        trainings,
        students: Object.keys(state.students).length,
        announcements,
        sync: { pushedAt: sent!.pushedAt, error: sent!.error, pending: hashOf(state) !== (sent!.hash ?? EMPTY_HASH) },
      };
    },

    async announce(userId: number, input: string) {
      if (!(await actor(userId)).announce) throw new ActionError(403, `ประกาศในแมพได้เฉพาะครูฝึก หรือลำดับ ${STAFF_LEVEL} ขึ้นไป`);
      requireEnabled();
      const text = input.replace(/\s+/g, " ").trim();
      if (text.length < ANNOUNCE_MIN || text.length > ANNOUNCE_MAX)
        throw new ActionError(400, `ข้อความต้องยาว ${ANNOUNCE_MIN} ถึง ${ANNOUNCE_MAX} ตัวอักษร`);

      const [account] = await db.query<{ id: string; username: string }>(
        "SELECT roblox_id AS id, username FROM roblox_accounts WHERE user_id=$1",
        [userId],
      );
      const message = {
        type: "announce",
        id: randomUUID(),
        text,
        // ใช้ชื่อ Roblox (ผ่านการกรองของ Roblox แล้ว) ไม่ส่งชื่อ Discord เข้าเกม
        by: account?.username ?? "กองบัญชาการ",
        from: Number(account?.id ?? (await cloud.keyOwner())),
        at: Math.floor(Date.now() / 1000),
      };
      if (Buffer.byteLength(JSON.stringify(message)) > MAX_MESSAGE_BYTES) throw new ActionError(400, "ข้อความยาวเกินไป ลองย่อให้สั้นลง");

      const rowId = await db.tx(async (q) => {
        await q.query("SELECT 1 FROM game_stage FOR UPDATE");
        const recent = await q.query("SELECT 1 FROM game_announcements WHERE sent_at > now() - make_interval(secs => $1) LIMIT 1", [ANNOUNCE_COOLDOWN_SECONDS]);
        if (recent.length) throw new ActionError(429, `เพิ่งมีประกาศไป รอ ${ANNOUNCE_COOLDOWN_SECONDS} วินาทีแล้วลองใหม่`);
        const [row] = await q.query<{ id: number }>("INSERT INTO game_announcements (text,sent_by) VALUES ($1,$2) RETURNING id", [text, userId]);
        return row!.id;
      });
      try {
        await cloud.publish(STAGE_TOPIC, message);
      } catch (err) {
        await db.query("DELETE FROM game_announcements WHERE id=$1", [rowId]);
        throw err;
      }
      await audit(db, { actorId: userId, source: "web", action: "game.announce", detail: { title: text } });
    },

    async lock(userId: number, zoneId: string, input: { minutes: number; trainingId: number | null }) {
      if (!(await actor(userId)).zone) throw new ActionError(403, "ล็อกโซนได้เฉพาะครูฝึก กรมยุทธศึกษาทหารบก หรือลำดับ 800 ขึ้นไป");
      requireEnabled();
      const zone = TRAINING_ZONES.find((z) => z.id === zoneId);
      if (!zone) throw new ActionError(404, "ไม่พบโซน");
      if (!(LOCK_MINUTES as readonly number[]).includes(input.minutes)) throw new ActionError(400, "เลือกระยะเวลาจากรายการ");
      let training: string | undefined;
      if (input.trainingId !== null) {
        const [row] = await db.query<{ title: string }>("SELECT title FROM trainings WHERE id=$1 AND status='open'", [input.trainingId]);
        if (!row) throw new ActionError(409, "การฝึกนี้ปิดหรือยกเลิกไปแล้ว");
        training = row.title;
      }
      await db.query(
        `INSERT INTO zone_locks (zone_id,training_id,locked_by,expires_at) VALUES ($1,$2,$3,now() + make_interval(mins => $4))
         ON CONFLICT (zone_id) DO UPDATE SET training_id=excluded.training_id, locked_by=excluded.locked_by,
           locked_at=now(), expires_at=excluded.expires_at`,
        [zone.id, input.trainingId, userId, input.minutes],
      );
      await audit(db, {
        actorId: userId,
        source: "web",
        action: "zone.lock",
        detail: { title: zone.name, result: `${input.minutes} นาที${training ? ` · ${training}` : ""}` },
      });
      return { synced: await sync() };
    },

    async unlock(userId: number, zoneId: string) {
      if (!(await actor(userId)).zone) throw new ActionError(403, "ปลดล็อกโซนได้เฉพาะครูฝึก กรมยุทธศึกษาทหารบก หรือลำดับ 800 ขึ้นไป");
      requireEnabled();
      const zone = TRAINING_ZONES.find((z) => z.id === zoneId);
      if (!zone) throw new ActionError(404, "ไม่พบโซน");
      const removed = await db.query("DELETE FROM zone_locks WHERE zone_id=$1 RETURNING 1", [zone.id]);
      if (removed.length) await audit(db, { actorId: userId, source: "web", action: "zone.unlock", detail: { title: zone.name } });
      return { synced: await sync() };
    },

    /** ส่งสถานะซ้ำแม้ไม่เปลี่ยน (ใช้เมื่อในเกมไม่ตรงกับเว็บ) */
    async resend(userId: number) {
      const me = await actor(userId);
      if (!me.zone && !me.announce) throw new ActionError(403, "ไม่มีสิทธิ์ส่งสถานะเข้าแมพ");
      requireEnabled();
      await db.query("UPDATE game_stage SET pushed_hash=''");
      return { synced: await sync() };
    },
  };
}
export type GameStage = ReturnType<typeof createGameStage>;
