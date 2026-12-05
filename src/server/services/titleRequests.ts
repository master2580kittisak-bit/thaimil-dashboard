/** คำขอสร้าง Title ใหม่: ผู้มีสิทธิ์ขอ แล้วบอร์ดบริหารหรือเจ้าของอนุมัติจึงเข้าคลังในเกม */
import type { Db } from "../db/index.js";
import { can, loadAccess } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import type { GameControl } from "./gameControl.js";

export interface TitleInput {
  text: string;
  bg: string;
  fg: string;
  iconId: string;
  reason: string;
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

export function createTitleRequests(db: Db, game: Pick<GameControl, "run">) {
  async function access(userId: number) {
    const a = await loadAccess(db, userId);
    if (!a) throw new ActionError(404, "ไม่พบสมาชิก");
    return a;
  }

  return {
    async list(viewerId: number) {
      const viewer = await access(viewerId);
      if (!viewer.isExecutive && !can(viewer, "title.request")) throw new ActionError(403, "คุณไม่มีสิทธิ์เข้าส่วนนี้");
      const items = await db.query(
        `SELECT t.id, t.text, t.bg, t.fg, t.icon_id AS "iconId", t.reason, t.status, t.note, t.created_at AS "createdAt",
                t.requester_id AS "requesterId", r.discord_name AS requester, v.discord_name AS reviewer
           FROM title_requests t JOIN users r ON r.id=t.requester_id LEFT JOIN users v ON v.id=t.decided_by
          WHERE $1::boolean OR t.requester_id=$2
          ORDER BY (t.status='pending') DESC, t.id DESC LIMIT 100`,
        [viewer.isExecutive, viewerId],
      );
      return { items, canDecide: viewer.isExecutive, canRequest: can(viewer, "title.request"), userId: viewerId };
    },

    async submit(userId: number, input: TitleInput) {
      if (!can(await access(userId), "title.request")) throw new ActionError(403, "คุณไม่มีสิทธิ์ขอสร้าง Title");
      return db.tx(async (q) => {
        await q.query("SELECT id FROM users WHERE id=$1 FOR UPDATE", [userId]);
        const [count] = await q.query<{ n: number }>(
          "SELECT count(*)::int AS n FROM title_requests WHERE requester_id=$1 AND status IN ('pending','sending')",
          [userId],
        );
        if (count!.n >= 3) throw new ActionError(409, "มีคำขอรออนุมัติครบ 3 รายการแล้ว");
        const [row] = await q.query<{ id: number }>(
          "INSERT INTO title_requests (requester_id,text,bg,fg,icon_id,reason) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id",
          [userId, input.text, input.bg, input.fg, input.iconId, input.reason],
        );
        await audit(q, { actorId: userId, source: "web", action: "title.request", detail: { title: input.text } });
        return { id: row!.id };
      });
    },

    async cancel(userId: number, requestId: number) {
      const rows = await db.query(
        "UPDATE title_requests SET status='cancelled', decided_at=now() WHERE id=$1 AND requester_id=$2 AND status='pending' RETURNING 1",
        [requestId, userId],
      );
      if (!rows.length) throw new ActionError(404, "ไม่พบคำขอที่ยกเลิกได้");
    },

    async decide(actorId: number, requestId: number, approve: boolean, note: string) {
      if (!(await access(actorId)).isExecutive) throw new ActionError(403, "อนุมัติได้เฉพาะบอร์ดบริหารหรือเจ้าของ");
      if (!approve && note.length < 3) throw new ActionError(400, "ระบุเหตุผลที่ไม่อนุมัติ");
      const [row] = await db.query<{ requester_id: number; text: string; bg: string; fg: string; icon_id: string }>(
        "SELECT requester_id,text,bg,fg,icon_id FROM title_requests WHERE id=$1 AND status='pending'",
        [requestId],
      );
      if (!row) throw new ActionError(404, "ไม่พบคำขอที่รออนุมัติ");
      if (row.requester_id === actorId) throw new ActionError(403, "อนุมัติหรือปฏิเสธคำขอของตัวเองไม่ได้");
      // จองก่อน กันกดอนุมัติพร้อมกันแล้วสร้าง Title ซ้ำ
      const claimed = await db.query("UPDATE title_requests SET status='sending' WHERE id=$1 AND status='pending' RETURNING 1", [requestId]);
      if (!claimed.length) throw new ActionError(409, "มีคนกำลังดำเนินการคำขอนี้");
      try {
        if (approve) {
          const result = await game.run(actorId, {
            cmd: "def.save",
            kind: "title",
            id: null,
            text: row.text,
            bg: rgb(row.bg),
            fg: rgb(row.fg),
            iconId: row.icon_id,
          });
          if (!result.ok) throw new ActionError(502, `ยังบันทึกเข้าเกมไม่ได้ คำขอยังรออยู่: ${result.msg}`);
        }
        await db.query("UPDATE title_requests SET status=$2, decided_by=$3, decided_at=now(), note=$4 WHERE id=$1", [
          requestId,
          approve ? "approved" : "rejected",
          actorId,
          note,
        ]);
      } catch (err) {
        await db.query("UPDATE title_requests SET status='pending' WHERE id=$1 AND status='sending'", [requestId]);
        throw err;
      }
      await audit(db, {
        actorId,
        source: "web",
        action: approve ? "title.approve" : "title.reject",
        targetId: row.requester_id,
        detail: { title: row.text, ...(note && { reason: note }) },
      });
    },
  };
}
