import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import { ActionError } from "../services/errors.js";
import { MAX_AWARD, MAX_TRAINEES } from "../services/levels.js";
import type { Permission } from "../services/permissions.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";
import { applicationSchema, type TrainingService } from "../services/training.js";

type Authed = (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>;

const id = z.coerce.number().int().positive().max(2_147_483_647);
const rankId = id.nullable().default(null);
const courseBody = z.object({
  name: z.string().trim().min(3).max(80),
  detail: z.string().trim().min(3).max(2000),
  points: z.number().int().min(0).max(MAX_AWARD),
  active: z.boolean().default(true),
});
const trainingBody = z.object({
  courseId: id,
  title: z.string().trim().min(3).max(120),
  detail: z.string().trim().min(3).max(1500),
  fromRankId: rankId,
  toRankId: rankId,
  startsAt: z.iso.datetime(),
  endsAt: z.iso.datetime(),
  capacity: z.number().int().min(1).max(MAX_TRAINEES),
  trainerIds: z.array(id).min(1).max(20),
});
const reviewBody = z.object({
  approve: z.boolean(),
  passedIds: z.array(id).max(MAX_TRAINEES).default([]),
  points: z.number().int().min(0).max(MAX_AWARD),
  reason: z.string().trim().min(3).max(300),
});

export function trainingRoutes(app: FastifyInstance, training: TrainingService, authed: Authed) {
  type Id = { Params: { id: string } };
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  // ทุกเส้นทางต้องล็อกอิน สิทธิ์ตามลำดับตรวจในตัวบริการ
  const me = async (req: FastifyRequest) => (await authed(req, "page.profile")).userId;
  const param = (req: FastifyRequest) => id.parse((req.params as { id: string }).id);

  app.get("/api/courses", async (req) => training.courses(await me(req)));
  app.post("/api/courses", limit(20), async (req) => {
    const userId = await me(req);
    return training.saveCourse(userId, null, courseBody.parse(req.body));
  });
  app.put<Id>("/api/courses/:id", limit(30), async (req) => {
    const userId = await me(req);
    return training.saveCourse(userId, param(req), courseBody.parse(req.body));
  });

  app.get("/api/trainings", async (req) => ({ items: await training.open(await me(req)) }));
  app.get("/api/trainings/mine", async (req) => ({ items: await training.mine(await me(req)) }));
  app.get("/api/trainings/options", async (req) => training.options(await me(req)));
  app.get("/api/trainings/manage", async (req) => ({ items: await training.managed(await me(req)) }));
  app.get("/api/trainings/review", async (req) => ({ items: await training.queue(await me(req)) }));
  app.get<Id>("/api/trainings/:id", async (req) => training.detail(await me(req), param(req)));

  app.post("/api/trainings", limit(10), async (req) => {
    const userId = await me(req);
    const input = trainingBody.parse(req.body);
    return training.create(userId, { ...input, startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt) });
  });
  app.post<Id>("/api/trainings/:id/apply", limit(20), async (req) => {
    const userId = await me(req);
    return training.apply(userId, param(req), applicationSchema.parse(req.body));
  });
  app.post<Id>("/api/trainings/:id/withdraw", limit(20), async (req) => {
    await training.withdraw(await me(req), param(req));
    return { ok: true };
  });
  app.post<Id>("/api/trainings/:id/trainer", limit(30), async (req) => {
    const userId = await me(req);
    const { join } = z.object({ join: z.boolean() }).parse(req.body);
    await training.setTrainer(userId, param(req), join);
    return { ok: true };
  });
  // เช็กชื่อทีละคน การฝึกเต็มมีได้ 100 คน จึงให้เพดานสูง
  app.post<Id>("/api/trainings/applications/:id/attendance", limit(300), async (req) => {
    const userId = await me(req);
    const { attendance } = z.object({ attendance: z.enum(["present", "absent"]).nullable() }).parse(req.body);
    await training.attendance(userId, param(req), attendance);
    return { ok: true };
  });
  app.post<Id>("/api/trainings/:id/close", limit(20), async (req) => {
    const userId = await me(req);
    const { note } = z.object({ note: z.string().trim().max(500).default("") }).parse(req.body);
    return training.close(userId, param(req), note);
  });
  app.post<Id>("/api/trainings/:id/cancel", limit(20), async (req) => {
    const userId = await me(req);
    const { reason } = z.object({ reason: z.string().trim().min(3).max(300) }).parse(req.body);
    await training.cancel(userId, param(req), reason);
    return { ok: true };
  });
  app.post<Id>("/api/trainings/:id/review", limit(20), async (req) => {
    const userId = await me(req);
    return training.review(userId, param(req), reviewBody.parse(req.body));
  });

  // เนื้อหาคำขอคือไฟล์รูป (ตัวอ่านชนิดรูปลงทะเบียนไว้ใน profileRoutes)
  app.post<Id>("/api/trainings/:id/images", { bodyLimit: MAX_UPLOAD_BYTES, ...limit(20) }, async (req) => {
    const userId = await me(req);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ActionError(400, "ไม่พบไฟล์รูป");
    return training.addImage(userId, param(req), req.body);
  });
  app.delete<Id>("/api/trainings/images/:id", limit(30), async (req) => {
    await training.removeImage(await me(req), param(req));
    return { ok: true };
  });
  app.get<Id>("/api/trainings/images/:id", async (req, reply) => {
    const data = await training.image(await me(req), param(req));
    return reply.header("content-type", "image/webp").send(data);
  });
}
