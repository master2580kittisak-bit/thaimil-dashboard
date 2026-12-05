/** ส่งหลักฐานอบรมค่ายลูกเสือ อนุมัติ เส้นตาย 7 วัน และลดยศอัตโนมัติ */
import type { Db } from "../db/index.js";
import { can, loadAccess } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import type { GroupService } from "./group.js";
import { evidenceImage, type Alerter } from "./points.js";
import { MAX_EVIDENCE_IMAGES, needsScoutCert, SCOUT_GRACE_DAYS, scoutCertified, scoutEnforced } from "./scoutRankRule.js";

const RUN_EVERY_MS = 60_000;
/** ลดยศไม่เกินกี่คนต่อรอบ ที่เหลือทำรอบถัดไป */
const BATCH = 5;

export interface SubmissionInput {
  detail: string;
  trainedOn: string;
  trainer: string;
}

const SUBMISSION = `s.id, s.user_id AS "userId", s.status, s.detail, s.trained_on AS "trainedOn", s.trainer,
  s.sent_at AS "sentAt", s.reviewed_at AS "reviewedAt", s.review_note AS "reviewNote", v.discord_name AS reviewer,
  COALESCE((SELECT json_agg(i.id ORDER BY i.id) FROM scout_submission_images i WHERE i.submission_id=s.id), '[]') AS images`;

export function createScoutTraining(db: Db, group: GroupService, alert: Alerter) {
  let lastRun = 0;

  async function access(userId: number) {
    const a = await loadAccess(db, userId);
    if (!a) throw new ActionError(404, "ไม่พบสมาชิก");
    return a;
  }

  async function reviewer(userId: number) {
    const a = await access(userId);
    if (!can(a, "scout.review")) throw new ActionError(403, "เฉพาะผู้บัญชาการลูกเสือหรือผู้ตรวจ");
    return a;
  }

  const account = async (userId: number) =>
    (await db.query<{ roblox_id: string; username: string }>("SELECT roblox_id,username FROM roblox_accounts WHERE user_id=$1", [userId]))[0];

  /** ยศในกลุ่มตามที่เว็บรู้ล่าสุด (null = ไม่ได้อยู่ในกลุ่ม) */
  async function groupRank(userId: number): Promise<string | null> {
    const [row] = await db.query<{ name: string }>(
      `SELECT g.name FROM users u JOIN ranks r ON r.id=u.rank_id JOIN group_roles g ON g.id=r.group_role_id
        WHERE u.id=$1 AND u.rank_from_group`,
      [userId],
    );
    return row?.name ?? null;
  }

  async function status(userId: number) {
    const enforced = await scoutEnforced(db);
    const certified = await scoutCertified(db, userId);
    const rank = await groupRank(userId);
    const [deadline] = await db.query<{ warnedAt: Date; deadline: Date; demotedAt: Date | null; fromName: string | null }>(
      `SELECT warned_at AS "warnedAt", deadline, demoted_at AS "demotedAt", from_name AS "fromName" FROM scout_deadlines WHERE user_id=$1`,
      [userId],
    );
    const [cert] = certified
      ? await db.query<{ approvedAt: Date; by: string | null }>(
          `SELECT c.approved_at AS "approvedAt", a.discord_name AS by FROM scout_certifications c
             LEFT JOIN users a ON a.id=c.approved_by WHERE c.user_id=$1`,
          [userId],
        )
      : [];
    return {
      enforced,
      certified,
      certification: cert ?? null,
      linked: !!(await account(userId)),
      rank,
      /** true = ยศอยู่ในช่วงที่ต้องผ่านอบรมแต่ยังไม่ผ่าน */
      required: enforced && !certified && !!rank && needsScoutCert(rank),
      warnedAt: deadline?.warnedAt ?? null,
      deadline: deadline && !deadline.demotedAt ? deadline.deadline : null,
      demoted: deadline?.demotedAt && !certified ? { at: deadline.demotedAt, from: deadline.fromName } : null,
      graceDays: SCOUT_GRACE_DAYS,
      canReview: can(await access(userId), "scout.review"),
    };
  }

  /** เจ้าตัวเห็นคำเตือนแล้ว: เริ่มนับถอยหลัง (เรียกซ้ำไม่เลื่อนเส้นตาย) */
  async function seen(userId: number) {
    // อัปเดตยศจากกลุ่มก่อน ถ้าติดต่อ Roblox ไม่ได้ใช้ค่าล่าสุดที่มี
    await group.syncMember(userId).catch((err) => console.error("scout seen:", (err as Error).message));
    const now = await status(userId);
    const linked = await account(userId);
    if (!now.required || !linked) return now;
    await db.query(
      `INSERT INTO scout_deadlines (user_id,roblox_id,deadline) VALUES ($1,$2,now() + make_interval(days => $3))
       ON CONFLICT (user_id) DO UPDATE SET roblox_id=excluded.roblox_id, warned_at=now(), deadline=excluded.deadline,
         demoted_at=NULL, from_name=NULL, error=NULL, lease_until='-infinity'
       WHERE scout_deadlines.demoted_at IS NOT NULL`, // ถูกลดแล้วได้ยศกลับมาอีก = เริ่มนับรอบใหม่
      [userId, linked.roblox_id, SCOUT_GRACE_DAYS],
    );
    return status(userId);
  }

  const openOf = async (userId: number) =>
    (await db.query<{ id: number; status: string }>("SELECT id,status FROM scout_submissions WHERE user_id=$1 AND status IN ('draft','pending')", [userId]))[0];

  /** สร้างหรือแก้ร่าง (ยังไม่ถึงผู้ตรวจจนกว่าจะกดส่ง) */
  async function saveDraft(userId: number, input: SubmissionInput) {
    if (await scoutCertified(db, userId)) throw new ActionError(409, "คุณผ่านการอบรมแล้ว");
    const open = await openOf(userId);
    if (open?.status === "pending") throw new ActionError(409, "มีหลักฐานรอตรวจอยู่แล้ว");
    const values = [input.detail, input.trainedOn, input.trainer];
    if (open) {
      await db.query("UPDATE scout_submissions SET detail=$2, trained_on=$3, trainer=$4 WHERE id=$1", [open.id, ...values]);
      return { id: open.id };
    }
    const [row] = await db.query<{ id: number }>(
      "INSERT INTO scout_submissions (user_id,detail,trained_on,trainer) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING id",
      [userId, ...values],
    );
    if (!row) throw new ActionError(409, "มีรายการค้างอยู่แล้ว ลองโหลดหน้าใหม่");
    return { id: row.id };
  }

  async function ownDraft(userId: number, submissionId: number) {
    const [row] = await db.query("SELECT 1 FROM scout_submissions WHERE id=$1 AND user_id=$2 AND status='draft'", [submissionId, userId]);
    if (!row) throw new ActionError(404, "ไม่พบร่างหลักฐานของคุณ");
  }

  async function addImage(userId: number, submissionId: number, input: Buffer) {
    await ownDraft(userId, submissionId);
    const data = await evidenceImage(input);
    const rows = await db.query<{ id: number }>(
      `INSERT INTO scout_submission_images (submission_id,data) SELECT $1,$2
        WHERE (SELECT count(*) FROM scout_submission_images WHERE submission_id=$1) < $3 RETURNING id`,
      [submissionId, data, MAX_EVIDENCE_IMAGES],
    );
    if (!rows.length) throw new ActionError(409, `แนบได้ไม่เกิน ${MAX_EVIDENCE_IMAGES} รูป`);
    return { id: rows[0]!.id };
  }

  async function removeImage(userId: number, imageId: number) {
    await db.query(
      `DELETE FROM scout_submission_images i USING scout_submissions s
        WHERE i.id=$1 AND s.id=i.submission_id AND s.user_id=$2 AND s.status='draft'`,
      [imageId, userId],
    );
  }

  async function send(userId: number, submissionId: number) {
    await ownDraft(userId, submissionId);
    const linked = await account(userId);
    if (!linked) throw new ActionError(409, "ต้องเชื่อมบัญชี Roblox ก่อนส่งหลักฐาน");
    const [{ n }] = (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM scout_submission_images WHERE submission_id=$1", [
      submissionId,
    ])) as [{ n: number }];
    if (!n) throw new ActionError(400, "แนบรูปหลักฐานอย่างน้อย 1 รูป");
    const changed = await db.query(
      "UPDATE scout_submissions SET status='pending', sent_at=now(), roblox_id=$2 WHERE id=$1 AND status='draft' AND length(detail)>=10 RETURNING 1",
      [submissionId, linked.roblox_id],
    );
    if (!changed.length) throw new ActionError(400, "กรอกรายละเอียดการฝึกอย่างน้อย 10 ตัวอักษร");
    await audit(db, { actorId: userId, source: "web", action: "scout.submit", targetId: userId });
  }

  const mine = (userId: number) =>
    db.query(
      `SELECT ${SUBMISSION} FROM scout_submissions s LEFT JOIN users v ON v.id=s.reviewed_by
        WHERE s.user_id=$1 ORDER BY s.id DESC LIMIT 10`,
      [userId],
    );

  async function queue(actorId: number) {
    await reviewer(actorId);
    return db.query(
      `SELECT ${SUBMISSION}, u.discord_name AS name, r.username AS "robloxName", k.name AS rank, d.deadline
         FROM scout_submissions s
         JOIN users u ON u.id=s.user_id
         LEFT JOIN users v ON v.id=s.reviewed_by
         LEFT JOIN roblox_accounts r ON r.user_id=u.id
         LEFT JOIN ranks k ON k.id=u.rank_id
         LEFT JOIN scout_deadlines d ON d.user_id=u.id AND d.demoted_at IS NULL
        WHERE s.status='pending'
        ORDER BY d.deadline NULLS LAST, s.sent_at LIMIT 100`,
    );
  }

  async function review(actorId: number, submissionId: number, approve: boolean, note: string) {
    await reviewer(actorId);
    if (!approve && note.length < 3) throw new ActionError(400, "ระบุเหตุผลที่ไม่ผ่าน");
    const targetId = await db.tx(async (q) => {
      const [row] = await q.query<{ user_id: number; roblox_id: string; status: string }>(
        "SELECT user_id,roblox_id,status FROM scout_submissions WHERE id=$1 FOR UPDATE",
        [submissionId],
      );
      if (!row || row.status !== "pending") throw new ActionError(409, "รายการนี้ถูกตรวจไปแล้ว");
      if (row.user_id === actorId) throw new ActionError(403, "ตรวจหลักฐานของตัวเองไม่ได้");
      if (approve) {
        const [linked] = await q.query("SELECT 1 FROM roblox_accounts WHERE user_id=$1 AND roblox_id=$2", [row.user_id, row.roblox_id]);
        if (!linked) throw new ActionError(409, "ผู้ส่งเปลี่ยนบัญชี Roblox แล้ว ให้ส่งหลักฐานใหม่");
        await q.query(
          `INSERT INTO scout_certifications (user_id,roblox_id,approved_by) VALUES ($1,$2,$3)
           ON CONFLICT (user_id) DO UPDATE SET roblox_id=excluded.roblox_id, approved_by=excluded.approved_by, approved_at=now()`,
          [row.user_id, row.roblox_id, actorId],
        );
        await q.query("DELETE FROM scout_deadlines WHERE user_id=$1 AND demoted_at IS NULL", [row.user_id]);
      }
      await q.query("UPDATE scout_submissions SET status=$2, reviewed_by=$3, reviewed_at=now(), review_note=$4 WHERE id=$1", [
        submissionId,
        approve ? "approved" : "rejected",
        actorId,
        note,
      ]);
      await audit(q, {
        actorId,
        source: "web",
        action: approve ? "scout.approve" : "scout.reject",
        targetId: row.user_id,
        ...(note && { detail: { reason: note } }),
      });
      return row.user_id;
    });
    return { userId: targetId };
  }

  /** ถอนการรับรอง (กรณีอนุมัติผิด) */
  async function revoke(actorId: number, targetId: number, reason: string) {
    await reviewer(actorId);
    if (actorId === targetId) throw new ActionError(403, "ถอนการรับรองของตัวเองไม่ได้");
    const rows = await db.query("DELETE FROM scout_certifications WHERE user_id=$1 RETURNING 1", [targetId]);
    if (!rows.length) throw new ActionError(404, "สมาชิกคนนี้ยังไม่มีการรับรอง");
    await audit(db, { actorId, source: "web", action: "scout.revoke", targetId, detail: { reason } });
  }

  /** รายชื่อคนที่ผ่านแล้ว ใช้ติ๊กในทำเนียบและหน้าสมาชิก */
  const certifiedIds = async () =>
    (
      await db.query<{ id: number }>(
        "SELECT c.user_id AS id FROM scout_certifications c JOIN roblox_accounts r ON r.user_id=c.user_id AND r.roblox_id=c.roblox_id",
      )
    ).map((r) => r.id);

  /** ภาพรวมของผู้ตรวจ: สวิตช์กฎ คนที่กำลังนับถอยหลัง คนที่ถูกลด และจำนวนที่จะเข้าข่าย */
  async function overview(actorId: number) {
    const actor = await reviewer(actorId);
    const deadlines = await db.query(
      `SELECT d.user_id AS "userId", u.discord_name AS name, r.username AS "robloxName", d.deadline, d.demoted_at AS "demotedAt",
              d.from_name AS "fromName", d.error
         FROM scout_deadlines d JOIN users u ON u.id=d.user_id LEFT JOIN roblox_accounts r ON r.user_id=u.id
        ORDER BY d.demoted_at NULLS FIRST, d.deadline LIMIT 200`,
    );
    const ranked = await db.query<{ id: number; rank: string }>(
      `SELECT u.id, g.name AS rank FROM users u JOIN ranks k ON k.id=u.rank_id JOIN group_roles g ON g.id=k.group_role_id
        WHERE u.rank_from_group`,
    );
    const certified = new Set(await certifiedIds());
    return {
      enforced: await scoutEnforced(db),
      canToggle: actor.isExecutive,
      affected: ranked.filter((r) => needsScoutCert(r.rank) && !certified.has(r.id)).length,
      deadlines,
    };
  }

  async function setEnforced(actorId: number, enforced: boolean) {
    if (!(await access(actorId)).isExecutive) throw new ActionError(403, "เปิดหรือปิดกฎได้เฉพาะเจ้าของเว็บหรือบอร์ดบริหาร");
    await db.tx(async (q) => {
      await q.query("UPDATE scout_rule SET enforced=$1, changed_by=$2, changed_at=now()", [enforced, actorId]);
      // ปิดกฎ = ยกเลิกการนับถอยหลังทั้งหมด เปิดใหม่แล้วเริ่มนับใหม่เมื่อเจ้าตัวเห็นคำเตือน
      if (!enforced) await q.query("DELETE FROM scout_deadlines WHERE demoted_at IS NULL");
      await audit(q, { actorId, source: "web", action: "scout.rule", detail: { result: enforced ? "เปิดบังคับใช้" : "ปิดบังคับใช้" } });
    });
  }

  /** ลดยศคนที่ครบกำหนดแล้วยังไม่ผ่าน (แม้หลักฐานจะยังรอตรวจ) */
  async function enforce() {
    if (!(await scoutEnforced(db))) return { demoted: 0 };
    const due = await db.query<{ userId: number; robloxId: string }>(
      `UPDATE scout_deadlines SET lease_until=now() + interval '1 hour'
        WHERE user_id IN (SELECT user_id FROM scout_deadlines
                           WHERE demoted_at IS NULL AND deadline <= now() AND lease_until < now()
                           ORDER BY deadline LIMIT $1 FOR UPDATE SKIP LOCKED)
        RETURNING user_id AS "userId", roblox_id AS "robloxId"`,
      [BATCH],
    );
    let demoted = 0;
    for (const row of due) {
      try {
        if (await scoutCertified(db, row.userId)) {
          await db.query("DELETE FROM scout_deadlines WHERE user_id=$1", [row.userId]);
          continue;
        }
        const result = await group.scoutDemote(row.userId, row.robloxId);
        if (!result) {
          // ออกจากกลุ่มแล้ว หรือยศไม่เข้าข่ายแล้ว
          await db.query("DELETE FROM scout_deadlines WHERE user_id=$1", [row.userId]);
          continue;
        }
        if (result.warning) {
          // ถอดยศเดิมไม่ครบ: ยังไม่นับว่าลดสำเร็จ รอบถัดไปลองใหม่
          await db.query("UPDATE scout_deadlines SET error=$2 WHERE user_id=$1", [row.userId, result.warning]);
          continue;
        }
        await db.query("UPDATE scout_deadlines SET demoted_at=now(), from_name=$2, error=NULL WHERE user_id=$1", [row.userId, result.from]);
        await audit(db, {
          actorId: null,
          source: "system",
          action: "scout.demote",
          targetId: row.userId,
          detail: { from: result.from, to: result.to, reason: `ไม่ผ่านการอบรมค่ายลูกเสือภายใน ${SCOUT_GRACE_DAYS} วัน` },
        });
        demoted++;
        const [user] = await db.query<{ name: string }>("SELECT discord_name AS name FROM users WHERE id=$1", [row.userId]);
        await alert({
          title: "ลดยศอัตโนมัติ: ยังไม่ผ่านอบรมค่ายลูกเสือ",
          color: 0xff7a7a,
          fields: [["กำลังพล", user?.name ?? "-"], ["ยศ", `${result.from} → ${result.to}`]],
        });
      } catch (err) {
        const message = err instanceof ActionError ? err.message : "เกิดข้อผิดพลาดระหว่างลดยศ";
        if (!(err instanceof ActionError)) console.error("scout demote:", (err as Error).message);
        await db.query("UPDATE scout_deadlines SET error=$2 WHERE user_id=$1", [row.userId, message]);
      }
    }
    return { demoted };
  }

  async function image(viewerId: number, imageId: number): Promise<Buffer> {
    const [row] = await db.query<{ user_id: number; data: Uint8Array }>(
      "SELECT s.user_id, i.data FROM scout_submission_images i JOIN scout_submissions s ON s.id=i.submission_id WHERE i.id=$1",
      [imageId],
    );
    if (!row || (row.user_id !== viewerId && !can(await access(viewerId), "scout.review"))) throw new ActionError(404, "ไม่พบรูป");
    return Buffer.from(row.data);
  }

  return {
    status,
    seen,
    saveDraft,
    addImage,
    removeImage,
    send,
    mine,
    queue,
    review,
    revoke,
    certifiedIds,
    overview,
    setEnforced,
    enforce,
    image,
    /** เรียกหลังคำขอของผู้ใช้ ไม่ถี่กว่านาทีละครั้งต่ออินสแตนซ์ */
    async runDue() {
      if (Date.now() - lastRun < RUN_EVERY_MS) return;
      lastRun = Date.now();
      await enforce();
    },
  };
}
export type ScoutTraining = ReturnType<typeof createScoutTraining>;
