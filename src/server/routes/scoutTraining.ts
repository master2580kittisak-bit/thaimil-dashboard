import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import { ActionError } from "../services/errors.js";
import type { Permission } from "../services/permissions.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";
import type { ScoutTraining } from "../services/scoutTraining.js";

type Authed = (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>;

const id = z.coerce.number().int().positive().max(2_147_483_647);
const draftBody = z.object({
  detail: z.string().trim().min(10).max(1500),
  trainedOn: z.string().trim().max(60).default(""),
  trainer: z.string().trim().max(80).default(""),
});

export function scoutTrainingRoutes(app: FastifyInstance, scout: ScoutTraining, authed: Authed) {
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  // ทุกเส้นทางต้องล็อกอิน คนรอเปิดใช้งานก็ส่งหลักฐานได้ สิทธิ์ผู้ตรวจตรวจในตัวบริการ
  const me = async (req: FastifyRequest) => (await authed(req, "page.profile")).userId;
  const param = (req: FastifyRequest) => id.parse((req.params as { id: string }).id);
  const base = "/api/scout-training";

  app.get(`${base}/me`, async (req) => {
    const userId = await me(req);
    return { status: await scout.status(userId), items: await scout.mine(userId) };
  });
  app.post(`${base}/seen`, limit(20), async (req) => ({ status: await scout.seen(await me(req)) }));
  app.put(`${base}/draft`, limit(20), async (req) => {
    const userId = await me(req);
    return scout.saveDraft(userId, draftBody.parse(req.body));
  });
  app.post(`${base}/:id/images`, { bodyLimit: MAX_UPLOAD_BYTES, ...limit(20) }, async (req) => {
    const userId = await me(req);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ActionError(400, "ไม่พบไฟล์รูป");
    return scout.addImage(userId, param(req), req.body);
  });
  app.delete(`${base}/images/:id`, limit(30), async (req) => {
    await scout.removeImage(await me(req), param(req));
    return { ok: true };
  });
  app.get(`${base}/images/:id`, async (req, reply) => {
    const data = await scout.image(await me(req), param(req));
    return reply.header("content-type", "image/webp").send(data);
  });
  app.post(`${base}/:id/send`, limit(10), async (req) => {
    await scout.send(await me(req), param(req));
    return { ok: true };
  });

  app.get(`${base}/queue`, async (req) => ({ items: await scout.queue(await me(req)) }));
  app.get(`${base}/overview`, async (req) => scout.overview(await me(req)));
  app.post(`${base}/:id/review`, limit(60), async (req) => {
    const userId = await me(req);
    const { approve, note } = z.object({ approve: z.boolean(), note: z.string().trim().max(300).default("") }).parse(req.body);
    return scout.review(userId, param(req), approve, note);
  });
  app.post(`${base}/members/:id/revoke`, limit(20), async (req) => {
    const userId = await me(req);
    const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
    await scout.revoke(userId, param(req), reason);
    return { ok: true };
  });
  app.put(`${base}/rule`, limit(10), async (req) => {
    const userId = await me(req);
    await scout.setEnforced(userId, z.object({ enforced: z.boolean() }).parse(req.body).enforced);
    return { ok: true };
  });
  app.get(`${base}/certified`, async (req) => {
    const viewer = await authed(req);
    if (!viewer.global.has("page.roster") && !viewer.global.has("member.view")) throw new ActionError(403, "คุณไม่มีสิทธิ์ดูข้อมูลนี้");
    return { ids: await scout.certifiedIds() };
  });
}
