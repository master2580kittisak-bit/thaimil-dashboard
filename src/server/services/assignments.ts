/** งานที่มอบหมาย: สั่งงาน ส่งงานพร้อมหลักฐาน ตรวจงาน แล้วเข้าสมุดคะแนน */
import type { Db } from "../db/index.js";
import { loadAccess, type Access } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import { assignLevel, MAX_TASK_IMAGES, OVERRIDE_LEVEL, staffLevel, STAFF_LEVEL } from "./levels.js";
import { evidenceImage, type Alerter, type Points } from "./points.js";
import { teamNames } from "./teamRegistry.js";

export interface Audience {
  mode: "all" | "users" | "teams" | "ranks";
  userIds: number[];
  teams: string[];
  rankIds: number[];
  excludeIds: number[];
}
export interface NewAssignment {
  title: string;
  detail: string;
  points: number;
  dueAt: Date;
  audience: Audience;
}

interface Person {
  userId: number;
  name: string;
  team: string | null;
  rankId: number | null;
  rank: string | null;
  level: number;
}

// ลำดับของเป้าหมายนับทุกบทบาทที่ถืออยู่ (รวมบทบาทจำกัดกรม) แบบเดียวกับการให้คะแนน
const TARGET_LEVEL = `COALESCE((SELECT max(r2.level) FROM user_roles ur JOIN roles r2 ON r2.id=ur.role_id WHERE ur.user_id=u.id), 0)::int`;

const IMAGE_IDS = `COALESCE((SELECT json_agg(i.id ORDER BY i.id) FROM assignment_images i WHERE i.member_id=m.id), '[]')`;

const thaiTime = (d: Date) => d.toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "medium", timeStyle: "short" });

export function createAssignments(db: Db, points: Points, alert: Alerter) {
  async function access(userId: number) {
    const a = await loadAccess(db, userId);
    if (!a) throw new ActionError(404, "ไม่พบสมาชิก");
    return a;
  }

  async function requireAssigner(userId: number) {
    const a = await access(userId);
    if (!assignLevel(a)) throw new ActionError(403, `สั่งงานได้เฉพาะครูฝึก หรือลำดับ ${STAFF_LEVEL} ขึ้นไป`);
    return a;
  }

  async function requireReviewer(userId: number) {
    const a = await access(userId);
    if (staffLevel(a) < STAFF_LEVEL) throw new ActionError(403, `ตรวจงานได้เฉพาะลำดับ ${STAFF_LEVEL} ขึ้นไป`);
    return a;
  }

  /** คนที่ผู้สั่งมอบงานได้: ใช้งานอยู่ ไม่ใช่ตัวเอง และลำดับต่ำกว่า (เจ้าของเว็บสั่งได้ทุกคน) */
  async function eligible(actor: Access): Promise<Person[]> {
    const rows = await db.query<Person>(
      `SELECT u.id AS "userId", u.discord_name AS name, u.primary_team AS team, u.rank_id AS "rankId",
              r.name AS rank, ${TARGET_LEVEL} AS level
         FROM users u LEFT JOIN ranks r ON r.id=u.rank_id
        WHERE u.status='active' AND u.id<>$1 ORDER BY u.discord_name`,
      [actor.userId],
    );
    const mine = assignLevel(actor);
    return actor.isOwner ? rows : rows.filter((p) => mine > p.level);
  }

  /** แถวงานของผู้รับ พร้อมข้อมูลงาน (ใช้ตอนส่งและตรวจ) */
  async function work(workId: number) {
    const [row] = await db.query<{
      id: number;
      userId: number;
      status: string;
      name: string;
      assignmentId: number;
      title: string;
      points: number;
      dueAt: Date;
      cancelled: boolean;
    }>(
      `SELECT m.id, m.user_id AS "userId", m.status, u.discord_name AS name, a.id AS "assignmentId", a.title, a.points,
              a.due_at AS "dueAt", a.cancelled_at IS NOT NULL AS cancelled
         FROM assignment_members m JOIN assignments a ON a.id=m.assignment_id JOIN users u ON u.id=m.user_id
        WHERE m.id=$1`,
      [workId],
    );
    if (!row) throw new ActionError(404, "ไม่พบงาน");
    return row;
  }

  /** งานของตัวเองที่ยังแก้ได้ */
  async function ownEditable(userId: number, workId: number) {
    const row = await work(workId);
    if (row.userId !== userId) throw new ActionError(404, "ไม่พบงาน");
    if ((await access(userId)).status !== "active") throw new ActionError(403, "บัญชีนี้ยังไม่ได้เปิดใช้งาน");
    if (row.cancelled) throw new ActionError(409, "งานนี้ถูกยกเลิกแล้ว");
    if (row.status !== "pending" && row.status !== "returned") throw new ActionError(409, "งานนี้ส่งไปแล้ว แก้ไขไม่ได้");
    return row;
  }

  return {
    async options(actorId: number) {
      const actor = await requireAssigner(actorId);
      const members = (await eligible(actor)).map(({ level: _hidden, ...p }) => p);
      const ranks = await db.query<{ id: number; name: string }>("SELECT id, name FROM ranks ORDER BY sort_order");
      const used = new Set(members.map((m) => m.rankId));
      return { members, teams: await teamNames(db), ranks: ranks.filter((r) => used.has(r.id)) };
    },

    async create(actorId: number, input: NewAssignment) {
      const actor = await requireAssigner(actorId);
      if (input.dueAt.getTime() <= Date.now()) throw new ActionError(400, "กำหนดส่งต้องเป็นเวลาในอนาคต");
      const { mode, userIds, teams, rankIds, excludeIds } = input.audience;
      const known = await teamNames(db);
      if (mode === "teams" && teams.some((t) => !known.includes(t))) throw new ActionError(400, "ไม่มีสังกัดนี้");

      const people = await eligible(actor);
      if (mode === "users" && userIds.some((id) => !people.some((p) => p.userId === id)))
        throw new ActionError(403, "มีรายชื่อที่คุณมอบงานให้ไม่ได้ (ลำดับไม่ต่ำกว่าคุณ หรือยังไม่เปิดใช้งาน)");
      const chosen = people.filter(
        (p) =>
          !excludeIds.includes(p.userId) &&
          (mode === "all" ||
            (mode === "users" && userIds.includes(p.userId)) ||
            (mode === "teams" && !!p.team && teams.includes(p.team)) ||
            (mode === "ranks" && p.rankId !== null && rankIds.includes(p.rankId))),
      );
      if (!chosen.length) throw new ActionError(400, "ไม่มีผู้รับงานตามที่เลือก");

      const rankNames = mode === "ranks" ? await db.query<{ name: string }>("SELECT name FROM ranks WHERE id = ANY($1::int[]) ORDER BY sort_order", [rankIds]) : [];
      const label = {
        all: "ทุกคน",
        users: "รายบุคคล",
        teams: `สังกัด: ${teams.join(", ")}`,
        ranks: `ยศ: ${rankNames.map((r) => r.name).join(", ")}`,
      }[mode];
      const audience = `${label}${excludeIds.length ? ` (ยกเว้น ${excludeIds.length} คน)` : ""}`.slice(0, 500);

      const id = await db.tx(async (q) => {
        const [row] = await q.query<{ id: number }>(
          "INSERT INTO assignments (title,detail,points,due_at,audience,created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
          [input.title, input.detail, input.points, input.dueAt.toISOString(), audience, actorId],
        );
        await q.query("INSERT INTO assignment_members (assignment_id,user_id) SELECT $1, unnest($2::int[])", [row!.id, chosen.map((p) => p.userId)]);
        await audit(q, {
          actorId,
          source: "web",
          action: "assignment.create",
          detail: { title: input.title, result: `${chosen.length} คน · ${input.points} คะแนน` },
        });
        return row!.id;
      });

      const [giver] = await db.query<{ name: string }>("SELECT discord_name AS name FROM users WHERE id=$1", [actorId]);
      const names = chosen.slice(0, 15).map((p) => p.name).join(", ");
      const notified = await alert({
        title: "📋 มีงานมอบหมายใหม่",
        color: 0x4cc9ff,
        fields: [
          ["งาน", input.title],
          ["คะแนน", `${input.points} คะแนน`],
          ["กำหนดส่ง", `${thaiTime(input.dueAt)} น.`],
          ["ผู้รับ", `${audience} · ${chosen.length} คน\n${names}${chosen.length > 15 ? " และอื่นๆ" : ""}`],
          ["ผู้สั่งงาน", giver!.name],
        ],
      });
      return { id, count: chosen.length, notified };
    },

    /** 500+ เห็นงานทั้งหมด ครูฝึกเห็นเฉพาะงานที่ตัวเองสั่ง */
    async managed(actorId: number) {
      const actor = await requireAssigner(actorId);
      const all = staffLevel(actor) >= STAFF_LEVEL;
      const override = actor.isOwner || actor.level >= OVERRIDE_LEVEL;
      const rows = await db.query(
        `SELECT a.id, a.title, a.detail, a.points, a.due_at AS "dueAt", a.audience, a.created_at AS "createdAt",
                a.cancelled_at IS NOT NULL AS cancelled, a.created_by AS "createdBy", c.discord_name AS by,
                count(m.id)::int AS total,
                count(m.id) FILTER (WHERE m.status='submitted')::int AS submitted,
                count(m.id) FILTER (WHERE m.status='approved')::int AS approved
           FROM assignments a LEFT JOIN users c ON c.id=a.created_by LEFT JOIN assignment_members m ON m.assignment_id=a.id
          WHERE $1 OR a.created_by=$2
          GROUP BY a.id, c.discord_name ORDER BY a.id DESC LIMIT 100`,
        [all, actorId],
      );
      return rows.map(({ createdBy, ...row }) => ({ ...row, canCancel: !row.cancelled && (override || createdBy === actorId) }));
    },

    async members(actorId: number, assignmentId: number) {
      const actor = await requireAssigner(actorId);
      const [row] = await db.query<{ created_by: number | null }>("SELECT created_by FROM assignments WHERE id=$1", [assignmentId]);
      if (!row || (staffLevel(actor) < STAFF_LEVEL && row.created_by !== actorId)) throw new ActionError(404, "ไม่พบงาน");
      return db.query(
        `SELECT m.id, u.discord_name AS name, m.status, m.submitted_at AS "submittedAt", m.review_note AS "reviewNote"
           FROM assignment_members m JOIN users u ON u.id=m.user_id WHERE m.assignment_id=$1 ORDER BY u.discord_name`,
        [assignmentId],
      );
    },

    async cancel(actorId: number, assignmentId: number) {
      const actor = await requireAssigner(actorId);
      const [row] = await db.query<{ created_by: number | null; title: string }>("SELECT created_by, title FROM assignments WHERE id=$1", [assignmentId]);
      if (!row) throw new ActionError(404, "ไม่พบงาน");
      if (row.created_by !== actorId && !(actor.isOwner || actor.level >= OVERRIDE_LEVEL))
        throw new ActionError(403, `ยกเลิกได้เฉพาะผู้สั่งงาน หรือลำดับ ${OVERRIDE_LEVEL} ขึ้นไป`);
      const changed = await db.query("UPDATE assignments SET cancelled_at=now() WHERE id=$1 AND cancelled_at IS NULL RETURNING 1", [assignmentId]);
      if (changed.length) await audit(db, { actorId, source: "web", action: "assignment.cancel", detail: { title: row.title } });
    },

    mine(userId: number) {
      return db.query(
        `SELECT m.id, a.title, a.detail, a.points, a.due_at AS "dueAt", c.discord_name AS by, m.status, m.note,
                m.submitted_at AS "submittedAt", m.review_note AS "reviewNote", r.discord_name AS reviewer,
                a.cancelled_at IS NOT NULL AS cancelled, ${IMAGE_IDS} AS images
           FROM assignment_members m JOIN assignments a ON a.id=m.assignment_id
           LEFT JOIN users c ON c.id=a.created_by LEFT JOIN users r ON r.id=m.reviewed_by
          WHERE m.user_id=$1
          ORDER BY (a.cancelled_at IS NULL AND m.status IN ('pending','returned')) DESC, a.id DESC LIMIT 100`,
        [userId],
      );
    },

    async addImage(userId: number, workId: number, input: Buffer) {
      await ownEditable(userId, workId);
      const data = await evidenceImage(input);
      return db.tx(async (q) => {
        // ล็อกแถวก่อนนับ กันอัปพร้อมกันจนเกินจำนวน
        const [open] = await q.query("SELECT 1 FROM assignment_members WHERE id=$1 AND status IN ('pending','returned') FOR UPDATE", [workId]);
        if (!open) throw new ActionError(409, "งานนี้ส่งไปแล้ว แก้ไขไม่ได้");
        const [count] = await q.query<{ n: number }>("SELECT count(*)::int AS n FROM assignment_images WHERE member_id=$1", [workId]);
        if (count!.n >= MAX_TASK_IMAGES) throw new ActionError(400, `แนบรูปได้ไม่เกิน ${MAX_TASK_IMAGES} รูป`);
        const [row] = await q.query<{ id: number }>("INSERT INTO assignment_images (member_id,data) VALUES ($1,$2) RETURNING id", [workId, data]);
        return { id: row!.id };
      });
    },

    async removeImage(userId: number, imageId: number) {
      const [image] = await db.query<{ member_id: number }>("SELECT member_id FROM assignment_images WHERE id=$1", [imageId]);
      if (!image) throw new ActionError(404, "ไม่พบรูป");
      await ownEditable(userId, image.member_id);
      await db.query(
        `DELETE FROM assignment_images i USING assignment_members m
          WHERE i.id=$1 AND m.id=i.member_id AND m.status IN ('pending','returned')`,
        [imageId],
      );
    },

    /** หลักฐานเห็นได้เฉพาะเจ้าของงานกับผู้ตรวจ (500+) */
    async image(viewerId: number, imageId: number): Promise<Buffer> {
      const [row] = await db.query<{ user_id: number; data: Uint8Array }>(
        "SELECT m.user_id, i.data FROM assignment_images i JOIN assignment_members m ON m.id=i.member_id WHERE i.id=$1",
        [imageId],
      );
      if (!row || (row.user_id !== viewerId && staffLevel(await access(viewerId)) < STAFF_LEVEL)) throw new ActionError(404, "ไม่พบรูป");
      return Buffer.from(row.data);
    },

    async submit(userId: number, workId: number, note: string) {
      await ownEditable(userId, workId);
      const changed = await db.query(
        `UPDATE assignment_members SET status='submitted', note=$2, round=round+1, submitted_at=now()
          WHERE id=$1 AND status IN ('pending','returned') RETURNING 1`,
        [workId, note],
      );
      if (!changed.length) throw new ActionError(409, "งานนี้ส่งไปแล้ว");
    },

    async queue(reviewerId: number) {
      const reviewer = await requireReviewer(reviewerId);
      const rows = await db.query<{ level: number }>(
        `SELECT m.id, m.round, u.discord_name AS name, u.discord_id AS "discordId",
                CASE WHEN u.avatar_hidden THEN NULL ELSE u.avatar END AS avatar, k.name AS rank,
                a.title, a.detail, a.points, a.due_at AS "dueAt", m.note, m.submitted_at AS "submittedAt",
                m.submitted_at > a.due_at AS late, ${IMAGE_IDS} AS images, ${TARGET_LEVEL} AS level
           FROM assignment_members m JOIN assignments a ON a.id=m.assignment_id JOIN users u ON u.id=m.user_id
           LEFT JOIN ranks k ON k.id=u.rank_id
          WHERE m.status='submitted' AND a.cancelled_at IS NULL AND u.status='active' AND u.id<>$1
          ORDER BY m.submitted_at LIMIT 200`,
        [reviewerId],
      );
      const mine = staffLevel(reviewer);
      return rows.filter((r) => reviewer.isOwner || mine > r.level).map(({ level: _hidden, ...row }) => row);
    },

    async review(reviewerId: number, workId: number, input: { approve: boolean; reason: string; round: number }) {
      const reviewer = await requireReviewer(reviewerId);
      const row = await work(workId);
      const target = await access(row.userId);
      if (row.userId === reviewerId) throw new ActionError(403, "ตรวจงานของตัวเองไม่ได้");
      if (!reviewer.isOwner && staffLevel(reviewer) <= Math.max(0, ...target.roles.map((r) => r.level)))
        throw new ActionError(403, "ตรวจได้เฉพาะงานของคนที่ลำดับต่ำกว่าคุณ");
      if (target.status !== "active") throw new ActionError(409, "สมาชิกคนนี้ยังไม่ได้เปิดใช้งาน หรือถูกระงับ");
      if (!input.approve && input.reason.length < 3) throw new ActionError(400, "ใส่เหตุผลที่ตีกลับ");

      await db.tx(async (q) => {
        const changed = await q.query(
          `UPDATE assignment_members m SET status=$3, reviewed_by=$4, reviewed_at=now(), review_note=$5
             FROM assignments a
            WHERE m.id=$1 AND a.id=m.assignment_id AND a.cancelled_at IS NULL AND m.status='submitted' AND m.round=$2
            RETURNING m.id`,
          [workId, input.round, input.approve ? "approved" : "returned", reviewerId, input.reason || null],
        );
        if (!changed.length) throw new ActionError(409, "งานนี้ถูกตรวจ แก้ไข หรือยกเลิกไปแล้ว กรุณารีเฟรช");
        if (input.approve) {
          // source_ref ไม่ซ้ำ: งานชิ้นเดียวให้คะแนนคนเดิมได้ครั้งเดียว
          await q.query(
            `INSERT INTO point_entries (user_id,epoch,amount,reason,source,source_ref,given_by)
             SELECT id, points_epoch, $2, $3, 'assignment', $4, $5 FROM users WHERE id=$1`,
            [row.userId, row.points, `งาน: ${row.title}`, `assignment:${workId}`, reviewerId],
          );
        }
        await audit(q, {
          actorId: reviewerId,
          source: "web",
          action: input.approve ? "assignment.approve" : "assignment.return",
          targetId: row.userId,
          detail: { title: row.title, ...(input.approve && { result: `+${row.points} คะแนน` }), ...(input.reason && { reason: input.reason }) },
        });
      });

      if (!input.approve) return { promoted: null, error: null, notified: null };
      const [giver] = await db.query<{ name: string }>("SELECT discord_name AS name FROM users WHERE id=$1", [reviewerId]);
      const notified = await alert({
        title: "✅ อนุมัติงานแล้ว",
        color: 0x34e3a6,
        fields: [["กำลังพล", row.name], ["งาน", row.title], ["คะแนน", `+${row.points}`], ["ผู้ตรวจ", giver!.name]],
      });
      return { ...(await points.tryPromote(row.userId)), notified };
    },
  };
}
export type Assignments = ReturnType<typeof createAssignments>;
