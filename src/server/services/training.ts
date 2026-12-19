/** การฝึก: หลักสูตร ประกาศฝึก ใบสมัคร เช็กชื่อ ปิดการฝึก และตรวจผลเข้าสมุดคะแนน */
import { z } from "zod";
import type { Db, Queryable } from "../db/index.js";
import { loadAccess, type Access } from "./access.js";
import { logActivity } from "./activity.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import {
  assignLevel,
  ATTENDANCE_EARLY_MINUTES,
  isStudentApplicant,
  MAX_AWARD,
  MAX_TRAINEES,
  MAX_TRAINING_DAYS,
  MAX_TRAINING_IMAGES,
  OVERRIDE_LEVEL,
  staffLevel,
  STAFF_LEVEL,
  TRAINING_REVIEW_LEVEL,
} from "./levels.js";
import { evidenceImage, type Alerter, type Points } from "./points.js";
import { markDirty, rankRange, type TrainingBoard, type TrainingStatus } from "./trainingBoard.js";

/** ใบสมัคร: ใช้ตรวจทั้งจากเว็บและจากแบบฟอร์มใน Discord */
export const applicationSchema = z.object({
  reason: z.string().trim().min(10).max(500),
  experience: z.string().trim().max(500).default(""),
  note: z.string().trim().max(200).default(""),
});
export type ApplicationInput = z.infer<typeof applicationSchema>;

export interface CourseInput {
  name: string;
  detail: string;
  points: number;
  active: boolean;
}
export interface NewTraining {
  courseId: number;
  title: string;
  detail: string;
  fromRankId: number | null;
  toRankId: number | null;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  trainerIds: number[];
}

interface Training {
  id: number;
  title: string;
  status: TrainingStatus;
  course: string;
  startsAt: Date;
  endsAt: Date;
  capacity: number;
  createdBy: number | null;
  fromOrder: number | null;
  fromName: string | null;
  toOrder: number | null;
  toName: string | null;
}

const SEAT = "a.status='applied' AND a.attendance IS DISTINCT FROM 'absent'";
const TAKEN = `(SELECT count(*)::int FROM training_applications a WHERE a.training_id=t.id AND ${SEAT})`;
const TRAINERS = `COALESCE((SELECT json_agg(json_build_object('userId', u.id, 'name', u.discord_name) ORDER BY u.discord_name)
                             FROM training_trainers x JOIN users u ON u.id=x.user_id WHERE x.training_id=t.id), '[]')`;
const IMAGES = `COALESCE((SELECT json_agg(i.id ORDER BY i.id) FROM training_images i WHERE i.training_id=t.id), '[]')`;
/** คอลัมน์พื้นฐานของการฝึกที่ทุกหน้าใช้ */
const CARD = `t.id, t.title, t.detail, t.status, c.name AS course, c.points AS "coursePoints", t.from_name AS "fromName",
  t.to_name AS "toName", t.starts_at AS "startsAt", t.ends_at AS "endsAt", t.capacity, t.close_note AS "closeNote",
  t.review_note AS "reviewNote", ${TAKEN} AS taken, ${TRAINERS} AS trainers`;
const FROM = "FROM trainings t JOIN courses c ON c.id=t.course_id";
const ROSTER = `SELECT a.id, a.user_id AS "userId", u.discord_name AS name, u.discord_id AS "discordId",
    CASE WHEN u.avatar_hidden THEN NULL ELSE u.avatar END AS avatar, a.rank_name AS rank, rb.username AS roblox,
    a.reason, a.experience, a.note, a.points, a.conduct, a.is_student AS student, a.source, a.applied_at AS "appliedAt",
    a.attendance, a.result, a.awarded, u.status AS "memberStatus"
  FROM training_applications a JOIN users u ON u.id=a.user_id LEFT JOIN roblox_accounts rb ON rb.user_id=u.id
 WHERE a.training_id=$1 AND a.status='applied' ORDER BY a.applied_at, a.id`;

const thaiTime = (d: Date) => new Date(d).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });
const levelOfTarget = (a: Access) => Math.max(0, ...a.roles.map((r) => r.level));
const isReviewer = (a: Access) => a.status === "active" && (a.isOwner || a.level >= TRAINING_REVIEW_LEVEL);
const isOverride = (a: Access) => a.status === "active" && (a.isOwner || a.level >= OVERRIDE_LEVEL);

/** เหตุผลที่สมัครไม่ได้เพราะยศ (null = ยศผ่าน) */
function rankProblem(t: Pick<Training, "fromOrder" | "fromName" | "toOrder" | "toName">, order: number | null) {
  if (t.fromOrder === null && t.toOrder === null) return null;
  if (order !== null && (t.fromOrder === null || order >= t.fromOrder) && (t.toOrder === null || order < t.toOrder)) return null;
  return `ยศของคุณไม่ตรงเงื่อนไข (${rankRange(t.fromName, t.toName)})`;
}

export function createTraining(db: Db, points: Points, alert: Alerter, board: TrainingBoard, changed: () => void = () => {}) {
  async function access(userId: number) {
    const a = await loadAccess(db, userId);
    if (!a) throw new ActionError(404, "ไม่พบสมาชิก");
    return a;
  }
  async function requireActive(userId: number) {
    const a = await access(userId);
    if (a.status !== "active") throw new ActionError(403, "บัญชีนี้ยังไม่ได้เปิดใช้งาน หรือถูกระงับ");
    return a;
  }
  async function requireTrainer(userId: number) {
    const a = await access(userId);
    if (!assignLevel(a)) throw new ActionError(403, `จัดการการฝึกได้เฉพาะครูฝึก หรือลำดับ ${STAFF_LEVEL} ขึ้นไป`);
    return a;
  }
  async function requireStaff(userId: number) {
    const a = await access(userId);
    if (staffLevel(a) < STAFF_LEVEL) throw new ActionError(403, `สร้างหลักสูตรได้เฉพาะลำดับ ${STAFF_LEVEL} ขึ้นไป (รวมเจ้ากรมทุกกรม)`);
    return a;
  }
  async function requireReviewer(userId: number) {
    const a = await access(userId);
    if (!isReviewer(a)) throw new ActionError(403, `ตรวจผลการฝึกได้เฉพาะลำดับ ${TRAINING_REVIEW_LEVEL} ขึ้นไป`);
    return a;
  }

  async function load(q: Queryable, id: number, lock = false): Promise<Training> {
    const [row] = await q.query<Training>(
      `SELECT t.id, t.title, t.status, c.name AS course, t.starts_at AS "startsAt", t.ends_at AS "endsAt", t.capacity,
              t.created_by AS "createdBy", t.from_order AS "fromOrder", t.from_name AS "fromName",
              t.to_order AS "toOrder", t.to_name AS "toName"
         ${FROM} WHERE t.id=$1 ${lock ? "FOR UPDATE OF t" : ""}`,
      [id],
    );
    if (!row) throw new ActionError(404, "ไม่พบการฝึก");
    return row;
  }

  const supervises = async (q: Queryable, trainingId: number, userId: number) =>
    (await q.query("SELECT 1 FROM training_trainers WHERE training_id=$1 AND user_id=$2", [trainingId, userId])).length > 0;

  /** ผู้ดูแลการฝึก: ผู้สร้าง ครูคุมฝึก (ที่ยังมีสิทธิ์ครูฝึกอยู่) หรือ 800+ */
  async function requireManager(userId: number, trainingId: number) {
    const actor = await access(userId);
    const training = await load(db, trainingId);
    const involved = assignLevel(actor) > 0 && (training.createdBy === userId || (await supervises(db, trainingId, userId)));
    if (!involved && !isOverride(actor)) throw new ActionError(403, `จัดการได้เฉพาะครูคุมฝึก ผู้ประกาศ หรือลำดับ ${OVERRIDE_LEVEL} ขึ้นไป`);
    return { actor, training };
  }
  const mustBeOpen = (t: Training) => {
    if (t.status !== "open") throw new ActionError(409, "การฝึกนี้ปิดหรือยกเลิกไปแล้ว");
  };

  /** อัปเดตข้อความ Discord (พลาดได้ งานเบื้องหลังจะลองใหม่) */
  const publish = (id: number) => {
    changed();
    return board.sync(id).catch((err) => {
      console.error("training board:", (err as Error).message);
      return false;
    });
  };

  const nameOf = async (userId: number) =>
    (await db.query<{ name: string }>("SELECT discord_name AS name FROM users WHERE id=$1", [userId]))[0]!.name;

  /** คนที่เป็นครูคุมฝึกได้: ใช้งานอยู่ และมีสิทธิ์ครูฝึกหรือ 500+ */
  async function trainerCandidates() {
    const rows = await db.query<{ userId: number; name: string }>(
      `SELECT u.id AS "userId", u.discord_name AS name FROM users u
        WHERE u.status='active' AND EXISTS (SELECT 1 FROM user_roles ur JOIN roles r ON r.id=ur.role_id
               WHERE ur.user_id=u.id AND (r.key='chief' OR (r.key='trainer' AND ur.team_scope='') OR (ur.team_scope='' AND r.level >= $1)))
        ORDER BY u.discord_name`,
      [STAFF_LEVEL],
    );
    return rows;
  }

  async function ranks() {
    return db.query<{ id: number; name: string; order: number }>('SELECT id, name, sort_order AS "order" FROM ranks ORDER BY sort_order, id');
  }

  async function applicant(userId: number) {
    const [row] = await db.query<{ order: number | null; tier: string | null; team: string | null }>(
      `SELECT r.sort_order AS "order", r.tier, u.primary_team AS team
         FROM users u LEFT JOIN ranks r ON r.id=u.rank_id WHERE u.id=$1`,
      [userId],
    );
    if (!row) throw new ActionError(404, "ไม่พบสมาชิก");
    return row;
  }

  return {
    // ---------- หลักสูตร ----------
    async courses(viewerId: number) {
      const viewer = await requireTrainer(viewerId);
      const canCreate = staffLevel(viewer) >= STAFF_LEVEL;
      const rows = await db.query<CourseInput & { id: number; createdBy: number | null; by: string | null; used: number }>(
        `SELECT c.id, c.name, c.detail, c.points, c.active, c.created_by AS "createdBy", u.discord_name AS by,
                (SELECT count(*)::int FROM trainings t WHERE t.course_id=c.id) AS used
           FROM courses c LEFT JOIN users u ON u.id=c.created_by ORDER BY c.active DESC, c.name`,
      );
      return {
        canCreate,
        items: rows.map(({ createdBy, ...row }) => ({ ...row, canEdit: isOverride(viewer) || (canCreate && createdBy === viewerId) })),
      };
    },

    async saveCourse(actorId: number, courseId: number | null, input: CourseInput) {
      const actor = await requireStaff(actorId);
      if (courseId !== null) {
        const [old] = await db.query<{ createdBy: number | null }>('SELECT created_by AS "createdBy" FROM courses WHERE id=$1', [courseId]);
        if (!old) throw new ActionError(404, "ไม่พบหลักสูตร");
        if (old.createdBy !== actorId && !isOverride(actor)) throw new ActionError(403, `แก้ได้เฉพาะผู้สร้างหลักสูตร หรือลำดับ ${OVERRIDE_LEVEL} ขึ้นไป`);
      }
      const [same] = await db.query("SELECT 1 FROM courses WHERE lower(name)=lower($1) AND id IS DISTINCT FROM $2::int", [input.name, courseId]);
      if (same) throw new ActionError(409, "มีหลักสูตรชื่อนี้แล้ว");
      const values = [input.name, input.detail, input.points, input.active];
      const [row] =
        courseId === null
          ? await db.query<{ id: number }>("INSERT INTO courses (name,detail,points,active,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id", [...values, actorId])
          : await db.query<{ id: number }>("UPDATE courses SET name=$1, detail=$2, points=$3, active=$4 WHERE id=$5 RETURNING id", [...values, courseId]);
      await audit(db, {
        actorId,
        source: "web",
        action: courseId === null ? "course.create" : "course.update",
        detail: { title: input.name, result: `${input.points} คะแนน${input.active ? "" : " · ปิดใช้"}` },
      });
      return { id: row!.id };
    },

    // ---------- ประกาศฝึก ----------
    async options(actorId: number) {
      await requireTrainer(actorId);
      return {
        courses: await db.query("SELECT id, name, points FROM courses WHERE active ORDER BY name"),
        ranks: await ranks(),
        trainers: await trainerCandidates(),
        me: actorId,
        discord: board.enabled,
      };
    },

    async create(actorId: number, input: NewTraining) {
      await requireTrainer(actorId);
      const start = input.startsAt.getTime();
      if (start <= Date.now()) throw new ActionError(400, "เวลาเริ่มต้องเป็นเวลาในอนาคต");
      if (input.endsAt.getTime() <= start) throw new ActionError(400, "เวลาจบต้องหลังเวลาเริ่ม");
      if (input.endsAt.getTime() - start > MAX_TRAINING_DAYS * 86_400_000) throw new ActionError(400, `การฝึกหนึ่งครั้งยาวได้ไม่เกิน ${MAX_TRAINING_DAYS} วัน`);
      if (!Number.isInteger(input.capacity) || input.capacity < 1 || input.capacity > MAX_TRAINEES)
        throw new ActionError(400, `จำนวนรับได้ 1 ถึง ${MAX_TRAINEES} คน`);
      const [course] = await db.query<{ name: string }>("SELECT name FROM courses WHERE id=$1 AND active", [input.courseId]);
      if (!course) throw new ActionError(400, "ไม่พบหลักสูตร หรือหลักสูตรถูกปิดใช้");

      const all = await ranks();
      const rank = (id: number | null) => {
        if (id === null) return null;
        const found = all.find((r) => r.id === id);
        if (!found) throw new ActionError(400, "ไม่พบยศที่เลือก ลองรีเฟรชหน้า");
        return found;
      };
      const from = rank(input.fromRankId);
      const to = rank(input.toRankId);
      if (from && to && to.order <= from.order) throw new ActionError(400, "ยศปลายทางต้องสูงกว่ายศต้นทาง");

      const trainerIds = [...new Set(input.trainerIds)];
      if (!trainerIds.length) throw new ActionError(400, "เลือกครูคุมฝึกอย่างน้อย 1 คน");
      const allowed = new Set((await trainerCandidates()).map((t) => t.userId));
      if (trainerIds.some((id) => !allowed.has(id))) throw new ActionError(400, "ครูคุมฝึกต้องเป็นครูฝึกหรือลำดับ 500+ ที่ใช้งานอยู่");

      const id = await db.tx(async (q) => {
        const [row] = await q.query<{ id: number }>(
          `INSERT INTO trainings (course_id,title,detail,from_order,from_name,to_order,to_name,starts_at,ends_at,capacity,created_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
          [input.courseId, input.title, input.detail, from?.order ?? null, from?.name ?? null, to?.order ?? null, to?.name ?? null,
            input.startsAt.toISOString(), input.endsAt.toISOString(), input.capacity, actorId],
        );
        await q.query("INSERT INTO training_trainers (training_id,user_id) SELECT $1, unnest($2::int[])", [row!.id, trainerIds]);
        await audit(q, {
          actorId,
          source: "web",
          action: "training.create",
          detail: { title: input.title, result: `${course.name} · ${thaiTime(input.startsAt)} · รับ ${input.capacity} คน` },
        });
        return row!.id;
      });
      return { id, notified: await publish(id) };
    },

    /** หน้าประกาศฝึกของสมาชิก: การฝึกที่ยังเปิดอยู่ พร้อมเหตุผลถ้าสมัครไม่ได้ */
    async open(userId: number) {
      await requireActive(userId);
      const me = await applicant(userId);
      const rows = await db.query<Record<string, any>>(
        `SELECT ${CARD}, t.created_by AS "createdBy", t.from_order AS "fromOrder", t.to_order AS "toOrder",
                m.status AS "myStatus", m.attendance AS "myAttendance"
           ${FROM} LEFT JOIN training_applications m ON m.training_id=t.id AND m.user_id=$1
          WHERE t.status='open' AND t.ends_at > now() - interval '1 day'
          ORDER BY t.starts_at, t.id LIMIT 100`,
        [userId],
      );
      return rows.map(({ createdBy, fromOrder, toOrder, myStatus, myAttendance, closeNote: _c, reviewNote: _r, coursePoints, ...row }) => {
        const applied = myStatus === "applied" && myAttendance !== "absent";
        const started = new Date(row.startsAt).getTime() <= Date.now();
        const blocked = applied
          ? null
          : myAttendance === "absent"
            ? "ครูคุมฝึกถอนคุณออกแล้ว (ไม่มาฝึก)"
            : started
              ? "ปิดรับสมัครแล้ว (ถึงเวลาฝึกแล้ว)"
              : createdBy === userId || row.trainers.some((t: { userId: number }) => t.userId === userId)
                ? "คุณเป็นผู้ดูแลการฝึกนี้"
                : row.taken >= row.capacity
                  ? "เต็มแล้ว"
                  : rankProblem({ fromOrder, toOrder, fromName: row.fromName, toName: row.toName }, me.order);
        return { ...row, coursePoints, applied, started, blocked };
      });
    },

    async apply(userId: number, trainingId: number, input: ApplicationInput, source: "web" | "bot" = "web") {
      await requireActive(userId);
      const me = await applicant(userId);
      const score = await points.score(userId);
      await db.tx(async (q) => {
        // ล็อกแถวการฝึกก่อนนับที่ว่าง และแถวผู้สมัครกันสมัครเวลาซ้อนพร้อมกัน
        const t = await load(q, trainingId, true);
        await q.query("SELECT 1 FROM users WHERE id=$1 FOR UPDATE", [userId]);
        mustBeOpen(t);
        if (new Date(t.startsAt).getTime() <= Date.now()) throw new ActionError(409, "ปิดรับสมัครแล้ว (ถึงเวลาฝึกแล้ว)");
        if (t.createdBy === userId || (await supervises(q, trainingId, userId))) throw new ActionError(409, "คุณเป็นผู้ดูแลการฝึกนี้ จึงสมัครไม่ได้");
        const [mine] = await q.query<{ status: string }>("SELECT status FROM training_applications WHERE training_id=$1 AND user_id=$2", [trainingId, userId]);
        if (mine?.status === "applied") throw new ActionError(409, "คุณสมัครการฝึกนี้แล้ว");
        const problem = rankProblem(t, me.order);
        if (problem) throw new ActionError(403, problem);
        const [seats] = await q.query<{ n: number }>(`SELECT count(*)::int AS n FROM training_applications a WHERE a.training_id=$1 AND ${SEAT}`, [trainingId]);
        if (seats!.n >= t.capacity) throw new ActionError(409, "การฝึกนี้เต็มแล้ว");
        const [clash] = await q.query<{ title: string }>(
          `SELECT t.title FROM training_applications a JOIN trainings t ON t.id=a.training_id
            WHERE a.user_id=$1 AND a.training_id<>$2 AND ${SEAT} AND t.status='open' AND t.starts_at < $4 AND t.ends_at > $3 LIMIT 1`,
          [userId, trainingId, new Date(t.startsAt).toISOString(), new Date(t.endsAt).toISOString()],
        );
        if (clash) throw new ActionError(409, `เวลาชนกับการฝึก "${clash.title}" ที่คุณสมัครไว้`);
        await q.query(
          `INSERT INTO training_applications (training_id,user_id,reason,experience,note,rank_name,points,conduct,is_student,source)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
           ON CONFLICT (training_id,user_id) DO UPDATE SET status='applied', reason=excluded.reason, experience=excluded.experience,
             note=excluded.note, rank_name=excluded.rank_name, points=excluded.points, conduct=excluded.conduct,
             is_student=excluded.is_student, source=excluded.source, applied_at=now()`,
          [trainingId, userId, input.reason, input.experience, input.note, score.rank, score.points, score.conduct, isStudentApplicant(me.tier, me.team), source],
        );
        await logActivity(q, userId, "training.apply", { title: t.title }, source);
        await markDirty(q, trainingId);
      });
      await publish(trainingId);
      return { student: isStudentApplicant(me.tier, me.team) };
    },

    async withdraw(userId: number, trainingId: number, source: "web" | "bot" = "web") {
      await requireActive(userId);
      await db.tx(async (q) => {
        const t = await load(q, trainingId, true);
        mustBeOpen(t);
        if (new Date(t.startsAt).getTime() <= Date.now()) throw new ActionError(409, "การฝึกเริ่มแล้ว ถอนตัวเองไม่ได้ ให้แจ้งครูคุมฝึก");
        const changed = await q.query(
          "UPDATE training_applications SET status='withdrawn' WHERE training_id=$1 AND user_id=$2 AND status='applied' AND attendance IS NULL RETURNING 1",
          [trainingId, userId],
        );
        if (!changed.length) throw new ActionError(409, "คุณไม่ได้สมัครการฝึกนี้ หรือถูกเช็กชื่อไปแล้ว");
        await logActivity(q, userId, "training.withdraw", { title: t.title }, source);
        await markDirty(q, trainingId);
      });
      await publish(trainingId);
    },

    /** การฝึกของฉัน */
    mine(userId: number) {
      return db.query(
        `SELECT ${CARD}, m.attendance, m.result, m.awarded, m.is_student AS student, m.applied_at AS "appliedAt",
                m.reason, m.experience, m.note, m.status AS "myStatus"
           ${FROM} JOIN training_applications m ON m.training_id=t.id AND m.user_id=$1
          ORDER BY (t.status='open' AND m.status='applied') DESC, t.starts_at DESC, t.id DESC LIMIT 100`,
        [userId],
      );
    },

    /** ชื่อหลักสูตรที่กำลังเป็นนักเรียนอยู่ (หายเมื่อถอนตัว ถูกเช็กชื่อ หรือการฝึกปิด) */
    async studentOf(userId: number): Promise<string | null> {
      const [row] = await db.query<{ course: string }>(
        `SELECT c.name AS course FROM training_applications a JOIN trainings t ON t.id=a.training_id JOIN courses c ON c.id=t.course_id
          WHERE a.user_id=$1 AND a.status='applied' AND a.is_student AND a.attendance IS NULL AND t.status='open' AND t.ends_at > now() - interval '1 day'
          ORDER BY t.starts_at LIMIT 1`,
        [userId],
      );
      return row?.course ?? null;
    },

    // ---------- จัดการการฝึก ----------
    async managed(actorId: number) {
      const actor = await requireTrainer(actorId);
      const rows = await db.query<Record<string, any>>(
        `SELECT ${CARD}, t.created_by AS "createdBy" ${FROM}
          ORDER BY (t.status IN ('open','review')) DESC, t.starts_at DESC, t.id DESC LIMIT 100`,
      );
      return rows.map(({ createdBy, ...row }) => {
        const supervising = row.trainers.some((t: { userId: number }) => t.userId === actorId);
        return { ...row, supervising, canManage: supervising || createdBy === actorId || isOverride(actor) };
      });
    },

    async detail(actorId: number, trainingId: number) {
      const actor = await access(actorId);
      const training = await load(db, trainingId);
      const manager = isOverride(actor) || (assignLevel(actor) > 0 && (training.createdBy === actorId || (await supervises(db, trainingId, actorId))));
      if (!manager && !isReviewer(actor)) throw new ActionError(404, "ไม่พบการฝึก");
      const [card] = await db.query<Record<string, any>>(`SELECT ${CARD}, ${IMAGES} AS images ${FROM} WHERE t.id=$1`, [trainingId]);
      return {
        training: card,
        roster: await db.query(ROSTER, [trainingId]),
        canManage: manager,
        canCancel: training.status === "open" && (training.createdBy === actorId || isOverride(actor)),
        attendanceOpen: Date.now() >= new Date(training.startsAt).getTime() - ATTENDANCE_EARLY_MINUTES * 60_000,
        started: new Date(training.startsAt).getTime() <= Date.now(),
      };
    },

    /** ครูฝึกเข้า/ออกจากการคุมฝึก */
    async setTrainer(actorId: number, trainingId: number, join: boolean) {
      await requireTrainer(actorId);
      await db.tx(async (q) => {
        const t = await load(q, trainingId, true);
        mustBeOpen(t);
        if (join) {
          const [applied] = await q.query("SELECT 1 FROM training_applications WHERE training_id=$1 AND user_id=$2 AND status='applied'", [trainingId, actorId]);
          if (applied) throw new ActionError(409, "คุณสมัครเป็นผู้ฝึกอยู่ ให้ถอนตัวก่อน");
          await q.query("INSERT INTO training_trainers (training_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [trainingId, actorId]);
        } else {
          const others = await q.query("SELECT 1 FROM training_trainers WHERE training_id=$1 AND user_id<>$2", [trainingId, actorId]);
          if (!others.length) throw new ActionError(409, "เป็นครูคุมฝึกคนสุดท้าย ให้คนอื่นเข้ามาคุมก่อน");
          await q.query("DELETE FROM training_trainers WHERE training_id=$1 AND user_id=$2", [trainingId, actorId]);
        }
        await logActivity(q, actorId, join ? "training.trainer_join" : "training.trainer_leave", { title: t.title });
        await markDirty(q, trainingId);
      });
      await publish(trainingId);
    },

    /** เช็กชื่อ: มา / ไม่มา (ถอนออก) / ล้างค่า */
    async attendance(actorId: number, applicationId: number, value: "present" | "absent" | null) {
      const [app] = await db.query<{ trainingId: number; userId: number }>(
        'SELECT training_id AS "trainingId", user_id AS "userId" FROM training_applications WHERE id=$1',
        [applicationId],
      );
      if (!app) throw new ActionError(404, "ไม่พบใบสมัคร");
      await requireManager(actorId, app.trainingId);
      await db.tx(async (q) => {
        const t = await load(q, app.trainingId, true);
        mustBeOpen(t);
        if (Date.now() < new Date(t.startsAt).getTime() - ATTENDANCE_EARLY_MINUTES * 60_000)
          throw new ActionError(409, `เช็กชื่อได้ตั้งแต่ ${ATTENDANCE_EARLY_MINUTES} นาทีก่อนเวลาเริ่ม`);
        // คืนที่ให้คนที่ถูกถอน: ต้องยังมีที่ว่าง
        if (value !== "absent") {
          const [seats] = await q.query<{ n: number }>(
            `SELECT count(*)::int AS n FROM training_applications a WHERE a.training_id=$1 AND a.id<>$2 AND ${SEAT}`,
            [app.trainingId, applicationId],
          );
          if (seats!.n >= t.capacity) throw new ActionError(409, "การฝึกเต็มแล้ว คืนที่ให้ไม่ได้");
        }
        const changed = await q.query(
          `UPDATE training_applications SET attendance=$2::text, checked_by=$3, checked_at=now()
            WHERE id=$1 AND status='applied' RETURNING 1`,
          [applicationId, value, actorId],
        );
        if (!changed.length) throw new ActionError(409, "ผู้สมัครถอนตัวไปแล้ว");
        await markDirty(q, app.trainingId);
      });
      await publish(app.trainingId);
    },

    async addImage(actorId: number, trainingId: number, input: Buffer) {
      const { training } = await requireManager(actorId, trainingId);
      mustBeOpen(training);
      const data = await evidenceImage(input);
      return db.tx(async (q) => {
        mustBeOpen(await load(q, trainingId, true));
        const [count] = await q.query<{ n: number }>("SELECT count(*)::int AS n FROM training_images WHERE training_id=$1", [trainingId]);
        if (count!.n >= MAX_TRAINING_IMAGES) throw new ActionError(400, `แนบรูปได้ไม่เกิน ${MAX_TRAINING_IMAGES} รูป`);
        const [row] = await q.query<{ id: number }>("INSERT INTO training_images (training_id,data) VALUES ($1,$2) RETURNING id", [trainingId, data]);
        return { id: row!.id };
      });
    },

    async removeImage(actorId: number, imageId: number) {
      const [image] = await db.query<{ trainingId: number }>('SELECT training_id AS "trainingId" FROM training_images WHERE id=$1', [imageId]);
      if (!image) throw new ActionError(404, "ไม่พบรูป");
      const { training } = await requireManager(actorId, image.trainingId);
      mustBeOpen(training);
      await db.query("DELETE FROM training_images i USING trainings t WHERE i.id=$1 AND t.id=i.training_id AND t.status='open'", [imageId]);
    },

    /** หลักฐานเห็นได้เฉพาะผู้ดูแลการฝึกและผู้ตรวจ */
    async image(viewerId: number, imageId: number): Promise<Buffer> {
      const [row] = await db.query<{ trainingId: number; data: Uint8Array }>(
        'SELECT training_id AS "trainingId", data FROM training_images WHERE id=$1',
        [imageId],
      );
      if (!row) throw new ActionError(404, "ไม่พบรูป");
      if (!isReviewer(await access(viewerId)))
        await requireManager(viewerId, row.trainingId).catch(() => {
          throw new ActionError(404, "ไม่พบรูป");
        });
      return Buffer.from(row.data);
    },

    async close(actorId: number, trainingId: number, note: string) {
      await requireManager(actorId, trainingId);
      const done = await db.tx(async (q) => {
        const t = await load(q, trainingId, true);
        mustBeOpen(t);
        if (new Date(t.startsAt).getTime() > Date.now()) throw new ActionError(409, "ยังไม่ถึงเวลาเริ่มฝึก ปิดการฝึกไม่ได้ (ถ้าไม่จัดแล้วให้กดยกเลิก)");
        const [count] = await q.query<{ present: number; unchecked: number; images: number }>(
          `SELECT count(*) FILTER (WHERE attendance='present')::int AS present,
                  count(*) FILTER (WHERE attendance IS NULL)::int AS unchecked,
                  (SELECT count(*)::int FROM training_images WHERE training_id=$1) AS images
             FROM training_applications WHERE training_id=$1 AND status='applied'`,
          [trainingId],
        );
        if (count!.unchecked) throw new ActionError(409, `ยังเช็กชื่อไม่ครบ เหลือ ${count!.unchecked} คน`);
        if (!count!.present) throw new ActionError(409, "ไม่มีคนมาฝึก ให้ยกเลิกการฝึกแทน");
        if (!count!.images) throw new ActionError(409, "แนบรูปหลักฐานอย่างน้อย 1 รูปก่อนปิดการฝึก");
        await q.query("UPDATE trainings SET status='review', closed_by=$2, closed_at=now(), close_note=$3 WHERE id=$1", [trainingId, actorId, note || null]);
        await audit(q, { actorId, source: "web", action: "training.close", detail: { title: t.title, result: `มาฝึก ${count!.present} คน` } });
        await markDirty(q, trainingId);
        return { title: t.title, present: count!.present };
      });
      await publish(trainingId);
      const notified = await alert({
        title: "📝 มีการฝึกรอตรวจผล",
        color: 0xf2c75c,
        fields: [["การฝึก", done.title], ["มาฝึก", `${done.present} คน`], ["ผู้ปิดการฝึก", await nameOf(actorId)]],
      });
      return { notified };
    },

    async cancel(actorId: number, trainingId: number, reason: string) {
      const { actor, training } = await requireManager(actorId, trainingId);
      if (training.createdBy !== actorId && !isOverride(actor))
        throw new ActionError(403, `ยกเลิกได้เฉพาะผู้ประกาศ หรือลำดับ ${OVERRIDE_LEVEL} ขึ้นไป`);
      await db.tx(async (q) => {
        mustBeOpen(await load(q, trainingId, true));
        await q.query("UPDATE trainings SET status='cancelled', closed_by=$2, closed_at=now(), close_note=$3 WHERE id=$1", [trainingId, actorId, reason]);
        await audit(q, { actorId, source: "web", action: "training.cancel", detail: { title: training.title, reason } });
        await markDirty(q, trainingId);
      });
      await publish(trainingId);
    },

    // ---------- ตรวจผล ----------
    async queue(reviewerId: number) {
      const reviewer = await requireReviewer(reviewerId);
      const rows = await db.query<Record<string, any>>(
        `SELECT ${CARD}, ${IMAGES} AS images, t.created_by AS "createdBy", t.closed_at AS "closedAt", k.discord_name AS "closedBy"
           ${FROM} LEFT JOIN users k ON k.id=t.closed_by WHERE t.status='review' ORDER BY t.closed_at, t.id LIMIT 50`,
      );
      const out = [];
      for (const { createdBy, ...row } of rows) {
        const roster = await db.query<{ userId: number; attendance: string }>(ROSTER, [row.id]);
        const involved = createdBy === reviewerId || row.trainers.some((t: { userId: number }) => t.userId === reviewerId);
        const blocked = roster.some((r) => r.userId === reviewerId)
          ? "คุณเป็นผู้ฝึกในรอบนี้ ต้องให้คนอื่นตรวจ"
          : involved && !reviewer.isOwner
            ? "คุณเป็นผู้ประกาศหรือครูคุมฝึกรอบนี้ ต้องให้คนอื่นตรวจ"
            : null;
        out.push({ ...row, roster: roster.filter((r) => r.attendance === "present"), blocked });
      }
      return out;
    },

    async review(reviewerId: number, trainingId: number, input: { approve: boolean; passedIds: number[]; points: number; reason: string }) {
      const reviewer = await requireReviewer(reviewerId);
      const training = await load(db, trainingId);
      if (input.reason.length < 3) throw new ActionError(400, "ใส่เหตุผลอย่างน้อย 3 ตัวอักษร");
      if (!Number.isInteger(input.points) || input.points < 0 || input.points > MAX_AWARD) throw new ActionError(400, `ให้คะแนนได้ 0 ถึง ${MAX_AWARD}`);
      if (!reviewer.isOwner && (training.createdBy === reviewerId || (await supervises(db, trainingId, reviewerId))))
        throw new ActionError(403, "ตรวจการฝึกที่ตัวเองประกาศหรือคุมไม่ได้");

      const present = await db.query<{ id: number; userId: number; name: string; memberStatus: string; attendance: string }>(ROSTER, [trainingId]);
      if (present.some((p) => p.userId === reviewerId)) throw new ActionError(403, "ตรวจการฝึกที่ตัวเองเข้าฝึกไม่ได้");
      const attended = present.filter((p) => p.attendance === "present");
      const passedIds = new Set(input.approve ? input.passedIds : []);
      const passed = attended.filter((p) => passedIds.has(p.id));
      if (passed.length !== passedIds.size) throw new ActionError(400, "มีรายชื่อที่ไม่ได้มาฝึกในรอบนี้");
      if (input.approve && !passed.length) throw new ActionError(400, "เลือกคนที่ผ่านอย่างน้อย 1 คน หรือกดไม่ผ่านทั้งรอบ");
      for (const p of passed) {
        if (p.memberStatus !== "active") throw new ActionError(409, `${p.name} ไม่ได้เปิดใช้งานอยู่ ให้เอาติ๊กออก`);
        if (!reviewer.isOwner && staffLevel(reviewer) <= levelOfTarget(await access(p.userId)))
          throw new ActionError(403, `${p.name} มีลำดับไม่ต่ำกว่าคุณ ให้คนที่ลำดับสูงกว่าตรวจรอบนี้`);
      }

      await db.tx(async (q) => {
        const changed = await q.query(
          "UPDATE trainings SET status=$2, reviewed_by=$3, reviewed_at=now(), review_note=$4 WHERE id=$1 AND status='review' RETURNING 1",
          [trainingId, input.approve ? "approved" : "rejected", reviewerId, input.reason],
        );
        if (!changed.length) throw new ActionError(409, "การฝึกนี้ถูกตรวจไปแล้ว กรุณารีเฟรช");
        const ids = passed.map((p) => p.id);
        await q.query(
          `UPDATE training_applications SET result = CASE WHEN id = ANY($2::int[]) THEN 'passed' ELSE 'failed' END,
                  awarded = CASE WHEN id = ANY($2::int[]) THEN $3::int ELSE 0 END
            WHERE training_id=$1 AND status='applied'`,
          [trainingId, ids, input.points],
        );
        for (const p of passed) {
          if (input.points > 0)
            // source_ref ไม่ซ้ำ: การฝึกรอบเดียวให้คะแนนคนเดิมได้ครั้งเดียว
            await q.query(
              `INSERT INTO point_entries (user_id,epoch,amount,reason,source,source_ref,given_by)
               SELECT id, points_epoch, $2, $3, 'training', $4, $5 FROM users WHERE id=$1`,
              [p.userId, input.points, `ฝึก: ${training.title} · ${input.reason}`, `training:${p.id}`, reviewerId],
            );
          await audit(q, {
            actorId: reviewerId,
            source: "web",
            action: "training.pass",
            targetId: p.userId,
            detail: { title: training.title, result: `+${input.points} คะแนน` },
          });
        }
        await audit(q, {
          actorId: reviewerId,
          source: "web",
          action: input.approve ? "training.approve" : "training.reject",
          detail: { title: training.title, reason: input.reason, ...(input.approve && { result: `ผ่าน ${passed.length}/${attended.length} คน` }) },
        });
        await markDirty(q, trainingId);
      });
      await publish(trainingId);

      const notified = await alert({
        title: input.approve ? "🎓 ผลการฝึก: ผ่าน" : "❌ ผลการฝึก: ไม่ผ่าน",
        color: input.approve ? 0x34e3a6 : 0xff7a7a,
        fields: [
          ["การฝึก", `${training.title} (${training.course})`],
          ...(input.approve
            ? ([["ผู้ผ่าน", `${passed.length} คน · +${input.points} คะแนน\n${passed.slice(0, 20).map((p) => p.name).join(", ")}${passed.length > 20 ? " และอื่นๆ" : ""}`]] as [string, string][])
            : []),
          ["เหตุผล", input.reason],
          ["ผู้ตรวจ", await nameOf(reviewerId)],
        ],
      });

      // เลื่อนยศเรียก Roblox ทีละคน: จำกัดเวลาไว้ ที่เหลืองานรายวันจะเลื่อนให้
      const deadline = Date.now() + 25_000;
      const promoted: string[] = [];
      const errors: string[] = [];
      let deferred = 0;
      for (const p of input.points > 0 ? passed : []) {
        if (Date.now() > deadline) {
          deferred++;
          continue;
        }
        const result = await points.tryPromote(p.userId);
        if (result.promoted) promoted.push(`${p.name} → ${result.promoted}`);
        if (result.error) errors.push(`${p.name}: ${result.error}`);
      }
      return { passed: passed.length, promoted, errors, deferred, notified };
    },
  };
}
export type TrainingService = ReturnType<typeof createTraining>;
