/** การ์ดลิงก์บนหน้าหลัก */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Db } from "../db/index.js";
import type { Access } from "../services/access.js";
import { ActionError } from "../services/errors.js";
import { createLink, deleteLink, linkSchema, linkStateSchema, listLinks, readLinkImage, setLinkImage, setLinkState, updateLink } from "../services/links.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";

const idOf = (req: FastifyRequest) => z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) }).parse(req.params).id;

export function linkRoutes(app: FastifyInstance, { db, authed }: { db: Db; authed: (req: FastifyRequest) => Promise<Access> }) {
  const limited = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  app.get("/api/links", async (req) => listLinks(db, await authed(req)));

  app.post("/api/links", limited, async (req) => ({ id: await createLink(db, await authed(req), linkSchema.parse(req.body)) }));

  app.put("/api/links/:id", limited, async (req) => {
    await updateLink(db, await authed(req), idOf(req), linkSchema.parse(req.body));
    return { ok: true };
  });

  app.patch("/api/links/:id/state", limited, async (req) => {
    await setLinkState(db, await authed(req), idOf(req), linkStateSchema.parse(req.body));
    return { ok: true };
  });

  app.delete("/api/links/:id", limited, async (req) => {
    await deleteLink(db, await authed(req), idOf(req));
    return { ok: true };
  });

  app.put("/api/links/:id/image", { bodyLimit: MAX_UPLOAD_BYTES, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const access = await authed(req);
    if (!Buffer.isBuffer(req.body)) throw new ActionError(400, "รองรับเฉพาะรูป JPG, PNG หรือ WebP");
    await setLinkImage(db, access, idOf(req), req.body);
    return { ok: true };
  });

  app.delete("/api/links/:id/image", limited, async (req) => {
    await setLinkImage(db, await authed(req), idOf(req), null);
    return { ok: true };
  });

  app.get("/api/links/:id/image", async (req, reply) => {
    await authed(req);
    const data = await readLinkImage(db, idOf(req));
    if (!data) throw new ActionError(404, "ไม่มีรูป");
    // หน้าเว็บใส่เวลาแก้รูปไว้ในลิงก์ เปลี่ยนรูปแล้วจึงเห็นของใหม่ทันที
    return reply.header("content-type", "image/webp").header("cache-control", "private, max-age=86400").send(data);
  });
}
