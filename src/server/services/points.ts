/** คะแนนเลื่อนยศ ความประพฤติ และการเลื่อนยศอัตโนมัติผ่านกลุ่ม Roblox */
import sharp from "sharp";
import type { Db, Queryable } from "../db/index.js";
import { loadAccess, type Access } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import { rankCode, type GroupService } from "./group.js";
import {
  assignLevel,
  CONDUCT_BLOCK,
  CONDUCT_MAX,
  defaultThreshold,
  MAX_AWARD,
  OVERRIDE_LEVEL,
  staffLevel,
  STAFF_LEVEL,
  STEP_EDIT_LEVEL,
  TRAINER_TEAM,
  canLockZone,
} from "./levels.js";

const EVIDENCE_MAX_BYTES = 250 * 1024;
const MONTH_START = "(date_trunc('month', now() AT TIME ZONE 'Asia/Bangkok') AT TIME ZONE 'Asia/Bangkok')";

export interface Alert {
  title: string;
  fields: [string, string][];
  color: number;
  image?: Buffer;
}
export type Alerter = (alert: Alert) => Promise<boolean>;

export interface Score {
  userId: number;
  name: string;
  discordId: string | null;
  avatar: string | null;
  rank: string | null;
  inGroup: boolean;
  points: number;
  conduct: number;
  next: { rankId: number; name: string; required: number } | null;
  promoteError: string | null;
}

interface Step {
  id: number;
  name: string;
  groupRoleId: string;
  groupRoleName: string;
  groupRank: number;
  required: number | null;
}

const ladder = (q: Queryable) =>
  q.query<Step>(
    `SELECT r.id, r.name, g.id AS "groupRoleId", g.name AS "groupRoleName", g.rank AS "groupRank", r.points_required AS required
       FROM ranks r JOIN group_roles g ON g.id=r.group_role_id WHERE g.ladder ORDER BY g.rank`,
  );

/** คะแนนที่ต้องใช้เพื่อขึ้นยศนี้ (null = ต้องให้คนเลื่อนเอง) */
export function requiredFor(step: Pick<Step, "groupRoleName" | "required">): number | null {
  const fallback = defaultThreshold(rankCode(step.groupRoleName));
  if (fallback === null) return null; // นายทหารขึ้นไปไม่เลื่อนอัตโนมัติ ไม่ว่าจะตั้งค่าไว้อย่างไร
  const required = step.required ?? fallback;
  return required > 0 ? required : null;
}

async function scores(q: Queryable, where: string, params: unknown[]): Promise<(Score & { rankId: number | null })[]> {
  const rows = await q.query<{
    userId: number;
    name: string;
    discordId: string | null;
    avatar: string | null;
    rank: string | null;
    rankId: number | null;
    inGroup: boolean;
    points: number;
    lost: number;
    promoteError: string | null;
  }>(
    `SELECT u.id AS "userId", u.discord_name AS name, u.discord_id AS "discordId",
            CASE WHEN u.avatar_hidden THEN NULL ELSE u.avatar END AS avatar,
            r.name AS rank, u.rank_id AS "rankId", u.rank_from_group AS "inGroup", u.promote_error AS "promoteError",
            COALESCE((SELECT sum(amount) FROM point_entries p WHERE p.user_id=u.id AND p.epoch=u.points_epoch), 0)::int AS points,
            COALESCE((SELECT sum(amount) FROM conduct_entries c
                       WHERE c.user_id=u.id AND c.revoked_at IS NULL AND c.created_at >= ${MONTH_START}), 0)::int AS lost
       FROM users u LEFT JOIN ranks r ON r.id=u.rank_id
      WHERE ${where}`,
    params,
  );
  const steps = await ladder(q);
  return rows.map(({ lost, ...row }) => {
    const current = row.inGroup ? steps.find((s) => s.id === row.rankId) : undefined;
    const upper = current && steps.find((s) => s.groupRank > current.groupRank);
    const required = upper ? requiredFor(upper) : null;
    return {
      ...row,
      points: Math.max(0, row.points),
      conduct: Math.max(0, CONDUCT_MAX - lost),
      next: upper && required ? { rankId: upper.id, name: upper.name, required } : null,
    };
  });
}

const staffOf = (a: Access) => staffLevel(a);
/** ระดับของเป้าหมาย: นับทุกบทบาทที่ถืออยู่ */
const levelOfTarget = (a: Access) => Math.max(0, ...a.roles.map((r) => r.level));

export function createPoints(db: Db, group: GroupService, alert: Alerter) {
  async function access(userId: number) {
    const a = await loadAccess(db, userId);
    if (!a) throw new ActionError(404, "ไม่พบสมาชิก");
    return a;
  }

  /** ใครเห็นหลังบ้านครูฝึก และใครให้/หักคะแนนได้ */
  async function trainerInfo(userId: number) {
    const a = await access(userId);
    const staff = staffOf(a) >= STAFF_LEVEL;
    const [user] = await db.query<{ primary_team: string | null }>("SELECT primary_team FROM users WHERE id=$1", [userId]);
    const view =
      a.status === "active" &&
      (staff || user?.primary_team === TRAINER_TEAM || a.roles.some((r) => r.key === "trainer" || r.teamScope === TRAINER_TEAM));
    return { view, staff, zone: canLockZone(a, user?.primary_team ?? null), assign: assignLevel(a) > 0, editSteps: a.isOwner || a.level >= STEP_EDIT_LEVEL, override: a.isOwner || a.level >= OVERRIDE_LEVEL };
  }

  /** ผู้ให้/หักคะแนนต้องเป็น 500+ และอยู่ลำดับสูงกว่าเป้าหมาย */
  async function requireStaffOver(actorId: number, targetId: number) {
    const actor = await access(actorId);
    const target = await access(targetId);
    if (staffOf(actor) < STAFF_LEVEL) throw new ActionError(403, `ให้หรือหักคะแนนได้เฉพาะลำดับ ${STAFF_LEVEL} ขึ้นไป`);
    if (actorId === targetId) throw new ActionError(403, "ให้หรือหักคะแนนตัวเองไม่ได้");
    if (!actor.isOwner && staffOf(actor) <= levelOfTarget(target)) throw new ActionError(403, "จัดการได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");
    if (target.status !== "active") throw new ActionError(409, "สมาชิกคนนี้ยังไม่ได้เปิดใช้งาน หรือถูกระงับ");
    return { actor, target };
  }

  const score = async (userId: number) => {
    const [row] = await scores(db, "u.id=$1", [userId]);
    if (!row) throw new ActionError(404, "ไม่พบสมาชิก");
    return row;
  };

  /**
   * ถึงเกณฑ์แล้วเลื่อนยศในกลุ่มทันที
   * เรียกซ้ำได้ปลอดภัย: จองก่อนทำ และตรวจยศจริงในกลุ่มอีกครั้งก่อนปรับ
   */
  async function tryPromote(userId: number): Promise<{ promoted: string | null; error: string | null }> {
    const nothing = { promoted: null, error: null };
    const before = await score(userId);
    if (!before.next || before.points < before.next.required || before.conduct < CONDUCT_BLOCK) return nothing;
    const [active] = await db.query("SELECT 1 FROM users WHERE id=$1 AND status='active'", [userId]);
    if (!active) return nothing;
    const claimed = await db.query(
      `UPDATE users SET promoting_until=now() + interval '60 seconds'
        WHERE id=$1 AND (promoting_until IS NULL OR promoting_until < now()) RETURNING 1`,
      [userId],
    );
    if (!claimed.length) return nothing;
    try {
      const fresh = await score(userId);
      if (!fresh.next || fresh.points < fresh.next.required) return nothing;
      const steps = await ladder(db);
      const from = steps.find((s) => s.id === fresh.rankId)!;
      const to = steps.find((s) => s.id === fresh.next!.rankId)!;
      const result = await group.promote(userId, from.groupRoleId, to.groupRoleId);
      if (!result.changed) return nothing;
      await db.query("UPDATE users SET promote_error=$2 WHERE id=$1", [userId, result.warning]);
      await audit(db, {
        actorId: null,
        source: "system",
        action: "points.promote",
        targetId: userId,
        detail: { from: from.name, to: to.name, reason: `ครบ ${fresh.next.required} คะแนน`, ...(result.warning && { error: result.warning }) },
      });
      await alert({
        title: "🎖️ เลื่อนยศอัตโนมัติ",
        color: 0x34e3a6,
        fields: [["กำลังพล", fresh.name], ["ยศ", `${from.name} → ${to.name}`], ["คะแนน", `${fresh.points}/${fresh.next.required}`]],
      });
      return { promoted: to.name, error: result.warning };
    } catch (err) {
      const message = err instanceof ActionError ? err.message : "เกิดข้อผิดพลาดระหว่างเลื่อนยศ";
      if (!(err instanceof ActionError)) console.error("promote:", (err as Error).message);
      await db.query("UPDATE users SET promote_error=$2 WHERE id=$1", [userId, message]);
      return { promoted: null, error: message };
    } finally {
      await db.query("UPDATE users SET promoting_until=NULL WHERE id=$1", [userId]);
    }
  }

  return {
    trainerInfo,
    score,
    tryPromote,

    async board(search: string) {
      const rows = await scores(
        db,
        `u.status='active' AND ($1='' OR u.discord_name ILIKE '%' || $1 || '%')
          ORDER BY r.sort_order DESC NULLS LAST, points DESC, u.discord_name LIMIT 200`,
        [search],
      );
      return rows.map(({ promoteError: _hidden, ...row }) => row);
    },

    /** คะแนนทุกคนเห็นได้ ส่วนเหตุผลและหลักฐานเห็นเฉพาะเจ้าตัวกับครูฝึกหลังบ้าน */
    async detail(viewerId: number, userId: number) {
      const row = await score(userId);
      const full = viewerId === userId || (await trainerInfo(viewerId)).view;
      if (!full) return { score: { ...row, promoteError: null }, history: null, conduct: null };
      const history = await db.query(
        `SELECT p.id, p.amount, p.reason, p.created_at AS "createdAt", a.discord_name AS by,
                (p.epoch = u.points_epoch) AS current
           FROM point_entries p JOIN users u ON u.id=p.user_id LEFT JOIN users a ON a.id=p.given_by
          WHERE p.user_id=$1 ORDER BY p.id DESC LIMIT 50`,
        [userId],
      );
      const conduct = await db.query(
        `SELECT c.id, c.amount, c.reason, c.created_at AS "createdAt", a.discord_name AS by,
                c.revoked_at IS NOT NULL AS revoked, c.created_at >= ${MONTH_START} AS "thisMonth", c.evidence IS NOT NULL AS "hasImage"
           FROM conduct_entries c LEFT JOIN users a ON a.id=c.given_by
          WHERE c.user_id=$1 ORDER BY c.id DESC LIMIT 50`,
        [userId],
      );
      return { score: row, history, conduct };
    },

    async award(actorId: number, targetId: number, amount: number, reason: string) {
      const { actor } = await requireStaffOver(actorId, targetId);
      if (amount < 0 && !(actor.isOwner || actor.level >= OVERRIDE_LEVEL))
        throw new ActionError(403, `แก้คะแนนติดลบได้เฉพาะลำดับ ${OVERRIDE_LEVEL} ขึ้นไป`);
      if (!amount || Math.abs(amount) > MAX_AWARD) throw new ActionError(400, `ให้คะแนนได้ครั้งละ 1 ถึง ${MAX_AWARD}`);
      await db.tx(async (q) => {
        await q.query(
          `INSERT INTO point_entries (user_id,epoch,amount,reason,given_by)
           SELECT id, points_epoch, $2, $3, $4 FROM users WHERE id=$1`,
          [targetId, amount, reason, actorId],
        );
        await audit(q, {
          actorId,
          source: "web",
          action: "points.award",
          targetId,
          detail: { result: `${amount > 0 ? "+" : ""}${amount} คะแนน`, reason },
        });
      });
      return tryPromote(targetId);
    },

    async retry(actorId: number, targetId: number) {
      if (!(await trainerInfo(actorId)).staff) throw new ActionError(403, `ทำได้เฉพาะลำดับ ${STAFF_LEVEL} ขึ้นไป`);
      return tryPromote(targetId);
    },

    /** งานประจำวัน: เลื่อนคนที่ครบเกณฑ์แต่ค้าง (Roblox ล่ม หรือความประพฤติรีเซ็ตต้นเดือน) */
    async promotePending() {
      const rows = await scores(db, "u.status='active' AND u.rank_from_group", []);
      let promoted = 0;
      for (const row of rows) {
        if (!row.next || row.points < row.next.required || row.conduct < CONDUCT_BLOCK) continue;
        if ((await tryPromote(row.userId)).promoted) promoted++;
      }
      return promoted;
    },

    async deduct(actorId: number, targetId: number, amount: number, reason: string, image: Buffer) {
      await requireStaffOver(actorId, targetId);
      if (!Number.isInteger(amount) || amount < 1 || amount > CONDUCT_MAX) throw new ActionError(400, `หักได้ 1 ถึง ${CONDUCT_MAX} คะแนน`);
      const evidence = await evidenceImage(image);
      await db.tx(async (q) => {
        await q.query("INSERT INTO conduct_entries (user_id,amount,reason,evidence,given_by) VALUES ($1,$2,$3,$4,$5)", [
          targetId,
          amount,
          reason,
          evidence,
          actorId,
        ]);
        await audit(q, { actorId, source: "web", action: "conduct.deduct", targetId, detail: { result: `-${amount} คะแนน`, reason } });
      });
      const target = await score(targetId);
      const [giver] = await db.query<{ name: string }>("SELECT discord_name AS name FROM users WHERE id=$1", [actorId]);
      const notified = await alert({
        title: target.conduct === 0 ? "⛔ คะแนนความประพฤติหมด รอผู้บัญชาการพิจารณา" : "⚠️ หักคะแนนความประพฤติ",
        color: target.conduct < CONDUCT_BLOCK ? 0xff7a7a : 0xf2c75c,
        image: evidence,
        fields: [
          ["กำลังพล", target.name],
          ["หัก", `${amount} คะแนน (เหลือ ${target.conduct}/${CONDUCT_MAX})`],
          ["เหตุผล", reason],
          ["ผู้บันทึก", giver!.name],
        ],
      });
      return { conduct: target.conduct, notified };
    },

    async revoke(actorId: number, entryId: number) {
      const actor = await access(actorId);
      if (!(actor.isOwner || actor.level >= OVERRIDE_LEVEL))
        throw new ActionError(403, `ยกเลิกการหักคะแนนได้เฉพาะลำดับ ${OVERRIDE_LEVEL} ขึ้นไป`);
      const [row] = await db.query<{ user_id: number; amount: number }>("SELECT user_id,amount FROM conduct_entries WHERE id=$1", [entryId]);
      if (!row) throw new ActionError(404, "ไม่พบรายการ");
      if (row.user_id === actorId) throw new ActionError(403, "ยกเลิกรายการของตัวเองไม่ได้");
      const changed = await db.query("UPDATE conduct_entries SET revoked_at=now(), revoked_by=$2 WHERE id=$1 AND revoked_at IS NULL RETURNING 1", [
        entryId,
        actorId,
      ]);
      if (!changed.length) return;
      await audit(db, { actorId, source: "web", action: "conduct.revoke", targetId: row.user_id, detail: { result: `คืน ${row.amount} คะแนน` } });
      await tryPromote(row.user_id);
    },

    async evidence(viewerId: number, entryId: number): Promise<Buffer> {
      const [row] = await db.query<{ user_id: number; evidence: Uint8Array | null }>("SELECT user_id,evidence FROM conduct_entries WHERE id=$1", [entryId]);
      if (!row?.evidence || (row.user_id !== viewerId && !(await trainerInfo(viewerId)).view)) throw new ActionError(404, "ไม่พบรูป");
      return Buffer.from(row.evidence);
    },

    /** คนที่คะแนนความประพฤติหมด ให้ผู้บัญชาการพิจารณา */
    async zeroConduct() {
      const rows = await scores(
        db,
        `u.status='active' AND (SELECT COALESCE(sum(amount),0) FROM conduct_entries c
           WHERE c.user_id=u.id AND c.revoked_at IS NULL AND c.created_at >= ${MONTH_START}) >= ${CONDUCT_MAX}`,
        [],
      );
      return rows.map((r) => ({ userId: r.userId, name: r.name, rank: r.rank }));
    },

    async steps() {
      return (await ladder(db))
        .filter((s) => defaultThreshold(rankCode(s.groupRoleName)) !== null)
        .map((s) => ({ rankId: s.id, name: s.name, required: s.required ?? defaultThreshold(rankCode(s.groupRoleName))!, custom: s.required !== null }));
    },

    async setStep(actorId: number, rankId: number, required: number | null) {
      if (!(await trainerInfo(actorId)).editSteps) throw new ActionError(403, `ตั้งเกณฑ์ได้เฉพาะลำดับ ${STEP_EDIT_LEVEL} ขึ้นไป`);
      const step = (await ladder(db)).find((s) => s.id === rankId);
      if (!step || defaultThreshold(rankCode(step.groupRoleName)) === null) throw new ActionError(404, "ยศนี้ไม่ได้อยู่ในช่วงเลื่อนอัตโนมัติ");
      await db.query("UPDATE ranks SET points_required=$2 WHERE id=$1", [rankId, required]);
      await audit(db, {
        actorId,
        source: "web",
        action: "points.step",
        detail: { title: step.name, result: required === null ? "ค่าตั้งต้น" : required === 0 ? "ไม่เลื่อนอัตโนมัติ" : `${required} คะแนน` },
      });
    },
  };
}
export type Points = ReturnType<typeof createPoints>;

/** รูปหลักฐาน: แปลงใหม่ทั้งภาพ (ตัดข้อมูลแฝง) และย่อให้เล็ก */
export async function evidenceImage(input: Buffer): Promise<Buffer> {
  const bad = () => new ActionError(400, "แนบรูปหลักฐานเป็น JPG, PNG หรือ WebP ที่ไม่เสียหาย");
  const open = () => sharp(input, { limitInputPixels: 40_000_000 });
  const meta = await open().metadata().catch(() => {
    throw bad();
  });
  if (!["jpeg", "png", "webp"].includes(meta.format ?? "")) throw bad();
  for (const [size, quality] of [[1280, 75], [1280, 55], [960, 45], [720, 35]] as const) {
    const out = await open()
      .rotate()
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .webp({ quality })
      .toBuffer()
      .catch(() => {
        throw bad();
      });
    if (out.length <= EVIDENCE_MAX_BYTES) return out;
  }
  throw new ActionError(400, "รูปนี้บีบอัดให้เล็กพอไม่ได้ ลองใช้รูปอื่น");
}

/** ส่งแจ้งเตือนเข้าห้อง Discord (พลาดได้ ไม่ทำให้คำสั่งหลักล้ม) */
export function discordAlerter(botToken: string, channelId: string): Alerter {
  return async ({ title, fields, color, image }) => {
    if (!botToken || !channelId) return false;
    const form = new FormData();
    form.set(
      "payload_json",
      JSON.stringify({
        allowed_mentions: { parse: [] },
        embeds: [
          {
            title,
            color,
            // ข้อความมาจากผู้ใช้: ตัดความยาว และกันจัดรูปแบบ/ลิงก์ซ่อน
            fields: fields.map(([name, value]) => ({ name, value: value.replace(/[\\*_~`|>[\]()#<@]/g, "\\$&").slice(0, 1000) || "-" })),
            timestamp: new Date().toISOString(),
            ...(image && { image: { url: "attachment://evidence.webp" } }),
          },
        ],
      }),
    );
    if (image) form.set("files[0]", new Blob([new Uint8Array(image)], { type: "image/webp" }), "evidence.webp");
    try {
      const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
        method: "POST",
        headers: { authorization: `Bot ${botToken}` },
        body: form,
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) console.error(`Discord alert: HTTP ${res.status}`);
      return res.ok;
    } catch (err) {
      console.error("Discord alert:", (err as Error).message);
      return false;
    }
  };
}
