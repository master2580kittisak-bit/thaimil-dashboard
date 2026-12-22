import sharp from "sharp";
import type { Db, Queryable } from "../db/index.js";
import { logActivity } from "./activity.js";
import { can, loadAccess, outranks } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import { BLOCKS, IMAGE_KINDS, type Block, type Effect, type Frame, type ImageKind } from "./profileOptions.js";

const MAX_STORED_BYTES = 350 * 1024;

/** แต่งโปรไฟล์ได้เฉพาะสมาชิกที่เปิดใช้งานแล้ว (กันบัญชีแปลกหน้าใช้เป็นที่ฝากรูป) */
async function requireActive(q: Queryable, userId: number) {
  const access = await loadAccess(q, userId);
  if (access?.status !== "active") throw new ActionError(403, "ต้องเปิดใช้งานบัญชีก่อนจึงแต่งโปรไฟล์ได้");
}

/**
 * ย่อและแปลงเป็น WebP ใหม่ทั้งภาพ: ตัดข้อมูลแฝง (เช่น พิกัด GPS) ทิ้ง
 * และไม่เก็บไฟล์ต้นฉบับที่อาจมีอย่างอื่นซ่อนมา
 */
export async function processImage(input: Buffer, size: { width: number; height: number }): Promise<Buffer> {
  const bad = () => new ActionError(400, "รองรับเฉพาะรูป JPG, PNG หรือ WebP ที่ไม่เสียหาย");
  const open = () => sharp(input, { limitInputPixels: 40_000_000 });
  const meta = await open().metadata().catch(() => {
    throw bad();
  });
  if (!["jpeg", "png", "webp"].includes(meta.format ?? "")) throw bad();

  const { width, height } = size;
  for (const quality of [82, 70, 55, 40]) {
    const out = await open()
      .rotate() // หมุนตาม EXIF ก่อนทิ้งข้อมูล
      .resize({ width, height, fit: "cover", withoutEnlargement: true })
      .webp({ quality })
      .toBuffer()
      .catch(() => {
        throw bad();
      });
    if (out.length <= MAX_STORED_BYTES) return out;
  }
  throw new ActionError(400, "รูปนี้บีบอัดให้เล็กพอไม่ได้ ลองใช้รูปอื่น");
}

export async function saveImage(db: Db, userId: number, kind: ImageKind, input: Buffer): Promise<void> {
  await requireActive(db, userId);
  const data = await processImage(input, IMAGE_KINDS[kind]);
  await db.query(
    `INSERT INTO profile_images (user_id,kind,data) VALUES ($1,$2,$3)
     ON CONFLICT (user_id,kind) DO UPDATE SET data=excluded.data, updated_at=now()`,
    [userId, kind, data],
  );
  await logActivity(db, userId, "profile.image", { image: IMAGE_KINDS[kind].label });
}

export async function deleteOwnImage(db: Db, userId: number, kind: ImageKind): Promise<void> {
  const removed = await db.query("DELETE FROM profile_images WHERE user_id=$1 AND kind=$2 RETURNING 1", [userId, kind]);
  if (removed.length) await logActivity(db, userId, "profile.image", { image: IMAGE_KINDS[kind].label, removed: true });
}

export async function readImage(db: Db, userId: number, kind: ImageKind): Promise<Buffer | null> {
  const [row] = await db.query<{ data: Uint8Array }>("SELECT data FROM profile_images WHERE user_id=$1 AND kind=$2", [userId, kind]);
  return row ? Buffer.from(row.data) : null;
}

export async function saveSettings(db: Db, userId: number, s: { frame: Frame; effect: Effect; layout: Block[] }) {
  await requireActive(db, userId);
  if (new Set(s.layout).size !== BLOCKS.length) throw new ActionError(400, "ลำดับบล็อกไม่ถูกต้อง");
  await db.query(
    `INSERT INTO profile_settings (user_id,frame,effect,layout) VALUES ($1,$2,$3,$4)
     ON CONFLICT (user_id) DO UPDATE SET frame=excluded.frame, effect=excluded.effect, layout=excluded.layout`,
    [userId, s.frame, s.effect, JSON.stringify(s.layout)],
  );
  await logActivity(db, userId, "profile.update");
}

export async function ownProfile(db: Db, userId: number) {
  const [row] = await db.query(
    `SELECT COALESCE(s.frame,'none') AS frame, COALESCE(s.effect,'none') AS effect, s.layout,
            COALESCE((SELECT json_object_agg(kind, floor(extract(epoch FROM updated_at)*1000)) FROM profile_images WHERE user_id=u.id), '{}') AS images
       FROM users u LEFT JOIN profile_settings s ON s.user_id=u.id WHERE u.id=$1`,
    [userId],
  );
  return { ...row!, layout: row!.layout ?? [...BLOCKS] };
}

/** ทีมงานลบรูปไม่เหมาะสม หรือซ่อน/คืนรูปโปรไฟล์ Discord */
export function moderate(
  db: Db,
  actorId: number,
  targetId: number,
  what: ImageKind | "avatar",
  action: "remove" | "restore",
  reason: string,
) {
  return db.tx(async (q) => {
    const actor = await loadAccess(q, actorId);
    const target = await loadAccess(q, targetId);
    if (!actor || !can(actor, "profile.moderate")) throw new ActionError(403, "คุณไม่มีสิทธิ์จัดการรูปสมาชิก");
    if (!target) throw new ActionError(404, "ไม่พบสมาชิก");
    if (!outranks(actor, target)) throw new ActionError(403, "จัดการได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");

    const changed =
      what === "avatar"
        ? await q.query("UPDATE users SET avatar_hidden=$2 WHERE id=$1 AND avatar_hidden<>$2 RETURNING 1", [targetId, action === "remove"])
        : action === "remove"
          ? await q.query("DELETE FROM profile_images WHERE user_id=$1 AND kind=$2 RETURNING 1", [targetId, what])
          : [];
    if (!changed.length) return;
    await audit(q, {
      actorId,
      source: "web",
      action: action === "remove" ? "profile.image_removed" : "profile.avatar_restored",
      targetId,
      detail: { image: what === "avatar" ? "รูปโปรไฟล์" : IMAGE_KINDS[what].label, ...(reason && { reason }) },
    });
  });
}
