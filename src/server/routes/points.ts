import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { can, type Access } from "../services/access.js";
import { ActionError } from "../services/errors.js";
import type { Points } from "../services/points.js";
import type { Permission } from "../services/permissions.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";

type Authed = (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>;

const id = z.coerce.number().int().positive();
const reason = z.string().trim().min(3, "ใส่เหตุผล").max(300);

export function pointsRoutes(app: FastifyInstance, points: Points, authed: Authed) {
  type User = { Params: { userId: string } };
  type Id = { Params: { id: string } };
  const limit = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  /** คะแนนของคนอื่นดูได้เมื่อดูทำเนียบได้ หรือเป็นครูฝึกหลังบ้าน */
  async function viewer(req: FastifyRequest, userId?: number) {
    const me = await authed(req, "page.profile");
    if (userId !== me.userId && !can(me, "page.roster") && !(await points.trainerInfo(me.userId)).view)
      throw new ActionError(403, "คุณไม่มีสิทธิ์ดูคะแนนของคนอื่น");
    return me;
  }

  app.get<{ Querystring: { q?: string } }>("/api/points", async (req) => {
    await viewer(req);
    return { members: await points.board((req.query.q ?? "").slice(0, 50)) };
  });

  app.get("/api/points/me", async (req) => {
    const me = await authed(req, "page.profile");
    return points.detail(me.userId, me.userId);
  });

  app.get("/api/points/desk", async (req) => {
    const me = await authed(req);
    const info = await points.trainerInfo(me.userId);
    if (!info.view) throw new ActionError(403, "เฉพาะครูฝึก ลำดับ 500 ขึ้นไป หรือกรมยุทธศึกษาทหารบก");
    return { ...info, steps: await points.steps(), zeroConduct: await points.zeroConduct() };
  });

  app.put<{ Params: { rankId: string } }>("/api/points/steps/:rankId", limit, async (req) => {
    const me = await authed(req);
    const body = z.object({ required: z.number().int().min(0).max(100_000).nullable() }).parse(req.body);
    await points.setStep(me.userId, id.parse(req.params.rankId), body.required);
    return { ok: true };
  });

  app.get<User>("/api/points/:userId", async (req) => {
    const userId = id.parse(req.params.userId);
    const me = await viewer(req, userId);
    return points.detail(me.userId, userId);
  });

  app.post<User>("/api/points/:userId", limit, async (req) => {
    const me = await authed(req);
    const body = z.object({ amount: z.number().int(), reason }).parse(req.body);
    return points.award(me.userId, id.parse(req.params.userId), body.amount, body.reason);
  });

  app.post<User>("/api/points/:userId/retry", limit, async (req) => {
    const me = await authed(req);
    return points.retry(me.userId, id.parse(req.params.userId));
  });

  // เนื้อหาคำขอคือไฟล์รูปหลักฐาน (ตัวอ่านชนิดรูปลงทะเบียนไว้ใน profileRoutes)
  app.post<User & { Querystring: { amount?: string; reason?: string } }>(
    "/api/conduct/:userId",
    { bodyLimit: MAX_UPLOAD_BYTES, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req) => {
      const me = await authed(req);
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ActionError(400, "ต้องแนบรูปหลักฐาน");
      return points.deduct(
        me.userId,
        id.parse(req.params.userId),
        z.coerce.number().int().parse(req.query.amount),
        reason.parse(req.query.reason),
        req.body,
      );
    },
  );

  app.delete<Id>("/api/conduct/entries/:id", limit, async (req) => {
    const me = await authed(req);
    await points.revoke(me.userId, id.parse(req.params.id));
    return { ok: true };
  });

  app.get<Id>("/api/conduct/entries/:id/image", async (req, reply) => {
    const me = await authed(req, "page.profile");
    const data = await points.evidence(me.userId, id.parse(req.params.id));
    return reply.header("content-type", "image/webp").send(data);
  });
}
