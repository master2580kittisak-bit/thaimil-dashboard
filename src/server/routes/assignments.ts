import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import type { Assignments } from "../services/assignments.js";
import { ActionError } from "../services/errors.js";
import { MAX_AWARD } from "../services/levels.js";
import type { Permission } from "../services/permissions.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";

type Authed = (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>;

const id = z.coerce.number().int().positive().max(2_147_483_647);
const ids = z.array(id).max(2000).default([]);
const body = z.object({
  title: z.string().trim().min(3).max(120),
  detail: z.string().trim().min(3).max(2000),
  points: z.number().int().min(1).max(MAX_AWARD),
  dueAt: z.iso.datetime(),
  audience: z.object({
    mode: z.enum(["all", "users", "teams", "ranks"]),
    userIds: ids,
    teams: z.array(z.string().min(1).max(60)).max(60).default([]),
    rankIds: ids,
    excludeIds: ids,
  }),
});

export function assignmentRoutes(app: FastifyInstance, assignments: Assignments, authed: Authed) {
  type Id = { Params: { id: string } };
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  // ทุกเส้นทางต้องล็อกอิน สิทธิ์ตามลำดับตรวจในตัวบริการ
  const me = async (req: FastifyRequest) => (await authed(req, "page.profile")).userId;

  app.get("/api/assignments/mine", async (req) => ({ items: await assignments.mine(await me(req)) }));
  app.get("/api/assignments/options", async (req) => assignments.options(await me(req)));
  app.get("/api/assignments/review", async (req) => ({ items: await assignments.queue(await me(req)) }));
  app.get("/api/assignments", async (req) => ({ items: await assignments.managed(await me(req)) }));
  app.get<Id>("/api/assignments/:id", async (req) => ({ members: await assignments.members(await me(req), id.parse(req.params.id)) }));

  app.post("/api/assignments", limit(10), async (req) => {
    const userId = await me(req);
    const input = body.parse(req.body);
    return assignments.create(userId, { ...input, dueAt: new Date(input.dueAt) });
  });

  app.delete<Id>("/api/assignments/:id", limit(30), async (req) => {
    await assignments.cancel(await me(req), id.parse(req.params.id));
    return { ok: true };
  });

  // เนื้อหาคำขอคือไฟล์รูป (ตัวอ่านชนิดรูปลงทะเบียนไว้ใน profileRoutes)
  app.post<Id>("/api/assignments/work/:id/images", { bodyLimit: MAX_UPLOAD_BYTES, ...limit(20) }, async (req) => {
    const userId = await me(req);
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ActionError(400, "ไม่พบไฟล์รูป");
    return assignments.addImage(userId, id.parse(req.params.id), req.body);
  });

  app.delete<Id>("/api/assignments/images/:id", limit(30), async (req) => {
    await assignments.removeImage(await me(req), id.parse(req.params.id));
    return { ok: true };
  });

  app.get<Id>("/api/assignments/images/:id", async (req, reply) => {
    const data = await assignments.image(await me(req), id.parse(req.params.id));
    return reply.header("content-type", "image/webp").send(data);
  });

  app.post<Id>("/api/assignments/work/:id/submit", limit(20), async (req) => {
    const userId = await me(req);
    const { note } = z.object({ note: z.string().trim().min(3).max(2000) }).parse(req.body);
    await assignments.submit(userId, id.parse(req.params.id), note);
    return { ok: true };
  });

  app.post<Id>("/api/assignments/work/:id/review", limit(60), async (req) => {
    const userId = await me(req);
    const input = z.object({ approve: z.boolean(), reason: z.string().trim().max(300).default(""), round: z.number().int().min(1) }).parse(req.body);
    return assignments.review(userId, id.parse(req.params.id), input);
  });
}
