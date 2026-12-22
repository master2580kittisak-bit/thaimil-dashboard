/** การ์ดลิงก์บนหน้าหลัก: 800+ ดูแลได้ทุกอัน คนที่มีสิทธิ์ link.manage ดูแลเฉพาะอันที่ตัวเองเพิ่ม */
import { z } from "zod";
import type { Db, Queryable } from "../db/index.js";
import { can, type Access } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import { linkPower, MAX_LINKS } from "./levels.js";
import { processImage } from "./profile.js";

export const LINK_IMAGE = { width: 1200, height: 600 };

/** รับเฉพาะ https กันลิงก์แบบ javascript: และลิงก์ที่ซ่อนชื่อผู้ใช้หลอกตา (https://roblox.com@เว็บอื่น) */
export function cleanUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new ActionError(400, "ลิงก์ไม่ถูกต้อง ต้องขึ้นต้นด้วย https://");
  }
  if (url.protocol !== "https:") throw new ActionError(400, "ใช้ได้เฉพาะลิงก์ที่ขึ้นต้นด้วย https://");
  if (url.username || url.password || !url.hostname.includes(".")) throw new ActionError(400, "ลิงก์ไม่ถูกต้อง ลองคัดลอกจากช่องที่อยู่เว็บใหม่");
  if (url.href.length > 500) throw new ActionError(400, "ลิงก์ยาวเกินไป");
  return url.href;
}

export const linkSchema = z.object({
  title: z.string().trim().min(1).max(60),
  description: z.string().trim().max(140).default(""),
  url: z.string().min(1).max(1000),
});
export const linkStateSchema = z.object({ closed: z.boolean(), note: z.string().trim().max(120).default("") });

const powerOf = (a: Access) => linkPower({ status: a.status, isOwner: a.isOwner, level: a.level, granted: can(a, "link.manage") });

interface Row {
  id: number;
  title: string;
  description: string;
  url: string;
  closed: boolean;
  closedNote: string;
  createdBy: number | null;
  author: string | null;
  imageAt: Date | string | null;
}

export async function listLinks(q: Queryable, a: Access) {
  if (a.status === "suspended") throw new ActionError(403, "บัญชีของคุณถูกระงับ");
  const power = powerOf(a);
  const rows = await q.query<Row>(
    `SELECT l.id, l.title, l.description, l.url, l.closed, l.closed_note AS "closedNote", l.created_by AS "createdBy",
            u.discord_name AS author, l.image_at AS "imageAt"
       FROM site_links l LEFT JOIN users u ON u.id=l.created_by ORDER BY l.id`,
  );
  return {
    canAdd: power !== null,
    max: MAX_LINKS,
    items: rows.map(({ createdBy, author, imageAt, url, ...l }) => {
      const canEdit = power === "all" || (power === "own" && createdBy === a.userId);
      return {
        ...l,
        // ปิดอยู่: คนทั่วไปไม่ได้รับลิงก์เลย ไม่ใช่แค่กดไม่ได้
        url: l.closed && !canEdit ? null : url,
        image: imageAt ? new Date(imageAt).getTime() : null,
        author: power ? author : null,
        canEdit,
      };
    }),
  };
}

export async function createLink(db: Db, a: Access, input: z.infer<typeof linkSchema>): Promise<number> {
  if (!powerOf(a)) throw new ActionError(403, "เพิ่มลิงก์ได้เฉพาะผู้บัญชาการสูงสุดขึ้นไป หรือผู้ดูแลลิงก์เว็บ");
  const url = cleanUrl(input.url);
  return db.tx(async (q) => {
    const [n] = await q.query<{ n: number }>("SELECT count(*)::int AS n FROM site_links");
    if (n!.n >= MAX_LINKS) throw new ActionError(409, `มีครบ ${MAX_LINKS} ลิงก์แล้ว ลบอันที่ไม่ใช้ก่อน`);
    const [row] = await q.query<{ id: number }>("INSERT INTO site_links (title,description,url,created_by) VALUES ($1,$2,$3,$4) RETURNING id", [
      input.title,
      input.description,
      url,
      a.userId,
    ]);
    await audit(q, { actorId: a.userId, source: "web", action: "link.create", detail: { title: input.title, item: url } });
    return row!.id;
  });
}

/** ล็อกแถวและตรวจสิทธิ์ก่อนแก้ */
async function editable(q: Queryable, a: Access, id: number) {
  const power = powerOf(a);
  if (!power) throw new ActionError(403, "คุณไม่มีสิทธิ์แก้ลิงก์");
  const [row] = await q.query<{ title: string; url: string; createdBy: number | null }>(
    `SELECT title, url, created_by AS "createdBy" FROM site_links WHERE id=$1 FOR UPDATE`,
    [id],
  );
  if (!row) throw new ActionError(404, "ไม่พบลิงก์นี้ อาจถูกลบไปแล้ว");
  if (power === "own" && row.createdBy !== a.userId) throw new ActionError(403, "แก้ได้เฉพาะลิงก์ที่คุณเพิ่มเอง");
  return row;
}

export async function updateLink(db: Db, a: Access, id: number, input: z.infer<typeof linkSchema>): Promise<void> {
  const url = cleanUrl(input.url);
  await db.tx(async (q) => {
    await editable(q, a, id);
    await q.query("UPDATE site_links SET title=$2, description=$3, url=$4, updated_at=now() WHERE id=$1", [id, input.title, input.description, url]);
    await audit(q, { actorId: a.userId, source: "web", action: "link.update", detail: { title: input.title, item: url } });
  });
}

export async function setLinkState(db: Db, a: Access, id: number, { closed, note }: z.infer<typeof linkStateSchema>): Promise<void> {
  await db.tx(async (q) => {
    const row = await editable(q, a, id);
    await q.query("UPDATE site_links SET closed=$2, closed_note=$3, updated_at=now() WHERE id=$1", [id, closed, closed ? note : ""]);
    await audit(q, { actorId: a.userId, source: "web", action: closed ? "link.close" : "link.open", detail: { title: row.title, ...(closed && note && { reason: note }) } });
  });
}

export async function deleteLink(db: Db, a: Access, id: number): Promise<void> {
  await db.tx(async (q) => {
    const row = await editable(q, a, id);
    await q.query("DELETE FROM site_links WHERE id=$1", [id]);
    await audit(q, { actorId: a.userId, source: "web", action: "link.delete", detail: { title: row.title, item: row.url } });
  });
}

/** input = null คือเอารูปออก */
export async function setLinkImage(db: Db, a: Access, id: number, input: Buffer | null): Promise<void> {
  await db.tx((q) => editable(q, a, id)); // ตรวจสิทธิ์ก่อนเสียแรงแปลงรูป
  const data = input && (await processImage(input, LINK_IMAGE));
  await db.tx(async (q) => {
    const row = await editable(q, a, id);
    await q.query("UPDATE site_links SET image=$2, image_at=$3, updated_at=now() WHERE id=$1", [id, data, data ? new Date() : null]);
    await audit(q, { actorId: a.userId, source: "web", action: "link.image", detail: { title: row.title } });
  });
}

export async function readLinkImage(q: Queryable, id: number): Promise<Buffer | null> {
  const [row] = await q.query<{ image: Uint8Array | null }>("SELECT image FROM site_links WHERE id=$1", [id]);
  return row?.image ? Buffer.from(row.image) : null;
}
