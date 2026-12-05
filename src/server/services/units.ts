/** ขอตั้งหน่วยใหม่ -> อนุมัติ -> อัปตราขึ้น Roblox -> ส่งรายชื่อหน่วยเข้าแมพ */
import sharp from "sharp";
import type { Db, Queryable } from "../db/index.js";
import { can, loadAccess, type Access } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import { canCreateUnit, UNIT_CREATE_DENIED } from "./levels.js";
import type { OpenCloud } from "./openCloud.js";
import { teamNames } from "./teamRegistry.js";

export const MAX_UNITS = 13;
const RESERVED = ["ประชาชน", "นักโทษ"];
/** คีย์ที่สคริปต์ TeamSelect.CustomTeams ในแมพอ่าน */
export const UNITS_KEY = "GLOBAL_CUSTOM_TEAMS";

export interface UnitInput {
  name: string;
  en: string;
  description: string;
  color: string;
}

const deny = (message: string) => new ActionError(403, message);
/** ลำดับ 800+ หรือได้สิทธิ์ขอตั้งหน่วย (เช่น ผู้บัญชาการลูกเสือ) ทุกคำขอยังต้องรอผู้อนุมัติ */
const mayRequestUnit = (a: Access) => canCreateUnit(a) || can(a, "unit.request");

async function actorOf(q: Queryable, id: number) {
  const access = await loadAccess(q, id);
  if (!access) throw deny("ไม่พบผู้สั่งงาน");
  return access;
}

async function checkName(q: Queryable, name: string) {
  // แมพรับชื่อทีมยาวไม่เกิน 80 ไบต์ (ภาษาไทยตัวละ 3 ไบต์)
  if (Buffer.byteLength(name) > 80) throw new ActionError(400, "ชื่อหน่วยยาวเกินไป (ภาษาไทยได้ประมาณ 26 ตัวอักษร)");
  if (!/^[\p{L}\p{M}\p{N} .'()-]{3,}$/u.test(name)) throw new ActionError(400, "ชื่อหน่วยใช้ได้เฉพาะตัวอักษร ตัวเลข ช่องว่าง . ' ( ) -");
  const taken = [...(await teamNames(q)), ...RESERVED].map((n) => n.toLowerCase());
  const pending = await q.query("SELECT 1 FROM units WHERE status IN ('pending','approved') AND lower(name)=lower($1)", [name]);
  if (taken.includes(name.toLowerCase()) || pending.length) throw new ActionError(409, "มีหน่วยหรือคำขอชื่อนี้แล้ว");
}

export function submitUnit(db: Db, userId: number, input: UnitInput): Promise<number> {
  return db.tx(async (q) => {
    // ลำดับของคนที่ยังไม่เปิดใช้งานหรือถูกระงับเป็น 0 จึงถูกกันด้วยกฎเดียวกัน
    if (!mayRequestUnit(await actorOf(q, userId))) throw deny(UNIT_CREATE_DENIED);
    if ((await q.query("SELECT 1 FROM units WHERE requester_id=$1 AND status='pending'", [userId])).length)
      throw new ActionError(409, "คุณมีคำขอที่รออนุมัติอยู่แล้ว");
    await checkName(q, input.name);
    const [row] = await q.query<{ id: number }>(
      "INSERT INTO units (requester_id,name,en,description,color) VALUES ($1,$2,$3,$4,$5) RETURNING id",
      [userId, input.name, input.en, input.description, input.color],
    );
    await audit(q, { actorId: userId, source: "web", action: "unit.request", detail: { team: input.name } });
    return row!.id;
  });
}

export async function saveUnitEmblem(db: Db, userId: number, unitId: number, input: Buffer) {
  if (!mayRequestUnit(await actorOf(db, userId))) throw deny(UNIT_CREATE_DENIED);
  const bad = () => new ActionError(400, "รองรับเฉพาะรูป JPG, PNG หรือ WebP ที่ไม่เสียหาย");
  const open = () => sharp(input, { limitInputPixels: 40_000_000 });
  const meta = await open().metadata().catch(() => {
    throw bad();
  });
  if (!["jpeg", "png", "webp"].includes(meta.format ?? "")) throw bad();
  const png = await open()
    .rotate()
    .resize({ width: 512, height: 512, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png({ compressionLevel: 9 })
    .toBuffer()
    .catch(() => {
      throw bad();
    });
  const done = await db.query("UPDATE units SET emblem=$3 WHERE id=$1 AND requester_id=$2 AND status='pending' RETURNING 1", [unitId, userId, png]);
  if (!done.length) throw deny("แก้ตราได้เฉพาะคำขอของคุณที่ยังรออนุมัติ");
}

export async function readUnitEmblem(db: Db, viewerId: number, unitId: number): Promise<Buffer | null> {
  const viewer = await actorOf(db, viewerId);
  const [row] = await db.query<{ emblem: Uint8Array | null; requester_id: number; status: string }>(
    "SELECT emblem, requester_id, status FROM units WHERE id=$1",
    [unitId],
  );
  const allowed = row && (row.status === "approved" || row.requester_id === viewerId || can(viewer, "unit.approve"));
  return allowed && row.emblem ? Buffer.from(row.emblem) : null;
}

export async function listUnits(db: Db, viewerId: number) {
  const viewer = await actorOf(db, viewerId);
  const all = can(viewer, "unit.approve");
  const units = await db.query(
    `SELECT u.id, u.name, u.en, u.description, u.color, u.status, u.reason, u.asset_id AS "assetId",
            u.asset_error AS "assetError", (u.asset_operation IS NOT NULL) AS uploading, (u.emblem IS NOT NULL) AS "hasEmblem",
            u.requester_id AS "requesterId", r.discord_name AS requester, v.discord_name AS reviewer,
            u.created_at AS "createdAt", u.decided_at AS "decidedAt"
       FROM units u LEFT JOIN users r ON r.id=u.requester_id LEFT JOIN users v ON v.id=u.reviewer_id
      WHERE $1::boolean OR u.requester_id=$2
      ORDER BY (u.status='pending') DESC, u.id DESC LIMIT 100`,
    [all, viewerId],
  );
  const [sync] = await db.query('SELECT dirty, error, synced_at AS "syncedAt" FROM unit_sync');
  return { units, canApprove: all, canCreate: mayRequestUnit(viewer), isOwner: viewer.isExecutive, sync };
}

export function cancelUnit(db: Db, userId: number, unitId: number) {
  return db.tx(async (q) => {
    const done = await q.query<{ name: string }>(
      "UPDATE units SET status='cancelled', decided_at=now() WHERE id=$1 AND requester_id=$2 AND status='pending' RETURNING name",
      [unitId, userId],
    );
    if (!done.length) throw new ActionError(404, "ไม่พบคำขอที่ยกเลิกได้");
    await audit(q, { actorId: userId, source: "web", action: "unit.cancel", detail: { team: done[0]!.name } });
  });
}

export function decideUnit(db: Db, actorId: number, unitId: number, approve: boolean, options: { assetId?: string; reason?: string }) {
  return db.tx(async (q) => {
    await q.query("SELECT id FROM roles WHERE key='owner' FOR UPDATE");
    if (!can(await actorOf(q, actorId), "unit.approve")) throw deny("คุณไม่มีสิทธิ์อนุมัติหน่วย");
    const [unit] = await q.query<{ name: string; requester_id: number | null; status: string }>(
      "SELECT name, requester_id, status FROM units WHERE id=$1 FOR UPDATE",
      [unitId],
    );
    if (!unit || unit.status !== "pending") throw new ActionError(404, "ไม่พบคำขอที่รออนุมัติ");
    if (unit.requester_id === actorId) throw deny("อนุมัติหรือปฏิเสธคำขอของตัวเองไม่ได้");
    if (approve) {
      const [count] = await q.query<{ n: number }>("SELECT count(*)::int AS n FROM units WHERE status='approved'");
      if (count!.n >= MAX_UNITS) throw new ActionError(409, `มีหน่วยใหม่ครบ ${MAX_UNITS} หน่วยแล้ว`);
    }
    await q.query("UPDATE units SET status=$2, reviewer_id=$3, reason=$4, asset_id=$5, decided_at=now() WHERE id=$1", [
      unitId,
      approve ? "approved" : "rejected",
      actorId,
      options.reason || null,
      approve ? (options.assetId ?? null) : null,
    ]);
    if (approve) await q.query("UPDATE unit_sync SET dirty=true, error=NULL");
    await audit(q, {
      actorId,
      source: "web",
      action: approve ? "unit.approve" : "unit.reject",
      targetId: unit.requester_id ?? undefined,
      detail: { team: unit.name, ...(options.reason && { reason: options.reason }) },
    });
  });
}

/** ยุบหน่วย (เฉพาะเจ้าของเว็บ) เผื่ออนุมัติผิด */
export function removeUnit(db: Db, actorId: number, unitId: number) {
  return db.tx(async (q) => {
    if (!(await actorOf(q, actorId)).isExecutive) throw deny("เฉพาะเจ้าของเว็บหรือบอร์ดบริหาร");
    const [unit] = await q.query<{ name: string }>("UPDATE units SET status='removed' WHERE id=$1 AND status='approved' RETURNING name", [unitId]);
    if (!unit) throw new ActionError(404, "ไม่พบหน่วย");
    await q.query("UPDATE users SET primary_team=NULL WHERE primary_team=$1", [unit.name]);
    await q.query("DELETE FROM user_roles WHERE team_scope=$1", [unit.name]);
    await q.query("DELETE FROM team_emblems WHERE team=$1", [unit.name]);
    await q.query("UPDATE team_unlocks SET next_run_at=NULL WHERE team_name=$1", [unit.name]);
    await q.query("UPDATE unit_sync SET dirty=true, error=NULL");
    await audit(q, { actorId, source: "web", action: "unit.remove", detail: { team: unit.name } });
  });
}

/** ขออัปโหลดตราอีกครั้ง หรือใส่ Asset ID เอง */
export async function setUnitAsset(db: Db, actorId: number, unitId: number, assetId: string | null) {
  if (!can(await actorOf(db, actorId), "unit.approve")) throw deny("คุณไม่มีสิทธิ์จัดการหน่วย");
  const done = await db.query<{ name: string }>(
    "UPDATE units SET asset_id=$2, asset_operation=NULL, asset_error=NULL WHERE id=$1 AND status='approved' RETURNING name",
    [unitId, assetId],
  );
  if (!done.length) throw new ActionError(404, "ไม่พบหน่วย");
  await db.query("UPDATE unit_sync SET dirty=true, error=NULL");
  await audit(db, { actorId, source: "web", action: "unit.emblem", detail: { team: done[0]!.name } });
}

/** งานเบื้องหลัง: อัปตราที่ยังไม่มี Asset ID แล้วส่งรายชื่อหน่วยเข้าแมพ */
export function createUnitWorker(db: Db, cloud: OpenCloud) {
  let running: Promise<void> | null = null;

  async function emblems() {
    const todo = await db.query<{ id: number; name: string; emblem: Uint8Array; asset_operation: string | null }>(
      `SELECT id, name, emblem, asset_operation FROM units
        WHERE status='approved' AND asset_id IS NULL AND emblem IS NOT NULL AND asset_error IS NULL`,
    );
    for (const unit of todo) {
      // เก็บตราไว้แสดงบนเว็บด้วย
      const webp = await sharp(Buffer.from(unit.emblem)).resize(256, 256).webp().toBuffer();
      await db.query("INSERT INTO team_emblems (team,data) VALUES ($1,$2) ON CONFLICT (team) DO NOTHING", [unit.name, webp]);
      try {
        const result = unit.asset_operation
          ? await cloud.checkUpload(unit.asset_operation)
          : await cloud.uploadImage(unit.name, Buffer.from(unit.emblem));
        if (result.error) {
          await db.query("UPDATE units SET asset_error=$2, asset_operation=NULL WHERE id=$1", [unit.id, result.error]);
        } else if (result.done && result.assetId) {
          await db.query("UPDATE units SET asset_id=$2, asset_operation=NULL WHERE id=$1", [unit.id, result.assetId]);
          await db.query("UPDATE unit_sync SET dirty=true");
        } else {
          // จำเลขงานไว้ จะได้ไม่อัปโหลดซ้ำ
          await db.query("UPDATE units SET asset_operation=$2 WHERE id=$1", [unit.id, result.operation]);
        }
      } catch (err) {
        const message = err instanceof ActionError ? err.message : "อัปโหลดไม่สำเร็จ";
        await db.query("UPDATE units SET asset_error=$2 WHERE id=$1", [unit.id, message]);
      }
    }
  }

  async function sync() {
    const [state] = await db.query<{ dirty: boolean }>("SELECT dirty FROM unit_sync");
    if (!state?.dirty) return;
    await db.query("UPDATE unit_sync SET dirty=false");
    try {
      const teams = await db.query<{ name: string; en: string; description: string; color: string; asset_id: string | null }>(
        "SELECT name, en, description, color, asset_id FROM units WHERE status='approved' ORDER BY id",
      );
      await cloud.writeEntry(UNITS_KEY, {
        // บัญชีที่ใช้เรียกตัวกรองข้อความในเกม
        filterUserId: Number(await cloud.keyOwner()),
        teams: teams.map((t) => ({
          name: t.name,
          en: t.en || "SPECIAL UNIT",
          desc: t.description,
          color: [1, 3, 5].map((i) => parseInt(t.color.slice(i, i + 2), 16)),
          assetId: t.asset_id ?? "",
        })),
      });
      await cloud.publish("CustomTeams", { reload: true });
      await db.query("UPDATE unit_sync SET error=NULL, synced_at=now()");
    } catch (err) {
      // ตั้งธงกลับ รอบถัดไปลองใหม่
      await db.query("UPDATE unit_sync SET dirty=true, error=$1", [err instanceof ActionError ? err.message : "ส่งเข้าแมพไม่สำเร็จ"]);
    }
  }

  /** เรียกซ้อนได้: รอบที่กำลังทำอยู่ใช้ร่วมกัน */
  return function process(): Promise<void> {
    running ??= (async () => {
      try {
        // กันหลายอินสแตนซ์อัปโหลดรูปเดียวกันซ้ำ
        const lock = await db.query(
          "UPDATE unit_sync SET locked_until = now() + interval '2 minutes' WHERE locked_until IS NULL OR locked_until < now() RETURNING 1",
        );
        if (!lock.length) return;
        try {
          await emblems();
          await sync();
        } finally {
          await db.query("UPDATE unit_sync SET locked_until = NULL");
        }
      } finally {
        running = null;
      }
    })();
    return running;
  };
}
