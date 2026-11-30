import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import { can, type Access } from "../services/access.js";
import { memberActivity } from "../services/activity.js";
import { ActionError } from "../services/errors.js";
import { deleteOwnImage, moderate, readImage, saveImage, saveSettings } from "../services/profile.js";
import { BLOCKS, EFFECTS, FRAMES, IMAGE_KINDS, MAX_UPLOAD_BYTES, type ImageKind } from "../services/profileOptions.js";
import type { Permission } from "../services/permissions.js";

const id = z.coerce.number().int().positive().max(2_147_483_647);
const kind = z.enum(Object.keys(IMAGE_KINDS) as [ImageKind, ...ImageKind[]]);
const reason = z.string().trim().max(200).default("");

export function profileRoutes(
  app: FastifyInstance,
  { db }: Deps,
  authed: (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>,
) {
  app.addContentTypeParser(["image/jpeg", "image/png", "image/webp"], { parseAs: "buffer" }, (_req, body, done) => done(null, body));
  const upload = { bodyLimit: MAX_UPLOAD_BYTES, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } };

  app.put("/api/me/profile", async (req) => {
    const me = await authed(req, "page.profile");
    const body = z
      .object({ frame: z.enum(FRAMES), effect: z.enum(EFFECTS), layout: z.array(z.enum(BLOCKS)).length(BLOCKS.length) })
      .parse(req.body);
    await saveSettings(db, me.userId, body);
    return { ok: true };
  });

  app.put<{ Params: { kind: string } }>("/api/me/images/:kind", upload, async (req) => {
    const me = await authed(req, "page.profile");
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ActionError(400, "ไม่พบไฟล์รูป");
    await saveImage(db, me.userId, kind.parse(req.params.kind), req.body);
    return { ok: true };
  });

  app.delete<{ Params: { kind: string } }>("/api/me/images/:kind", async (req) => {
    const me = await authed(req, "page.profile");
    await deleteOwnImage(db, me.userId, kind.parse(req.params.kind));
    return { ok: true };
  });

  app.get<{ Params: { userId: string; kind: string } }>("/api/images/:userId/:kind", async (req, reply) => {
    const me = await authed(req, "page.profile");
    const userId = id.parse(req.params.userId);
    if (userId !== me.userId && !can(me, "page.roster") && !can(me, "member.view")) throw new ActionError(403, "คุณไม่มีสิทธิ์ดูรูปนี้");
    const data = await readImage(db, userId, kind.parse(req.params.kind));
    if (!data) throw new ActionError(404, "ไม่พบรูป");
    // เก็บแคชสั้นๆ เพื่อให้รูปที่ทีมงานลบหายจากเครื่องผู้ชมเร็ว
    return reply.header("content-type", "image/webp").header("cache-control", "private, max-age=300").send(data);
  });

  app.delete<{ Params: { userId: string; what: string }; Querystring: { reason?: string } }>(
    "/api/members/:userId/images/:what",
    async (req) => {
      const actor = await authed(req);
      const what = z.union([kind, z.literal("avatar")]).parse(req.params.what);
      await moderate(db, actor.userId, id.parse(req.params.userId), what, "remove", reason.parse(req.query.reason));
      return { ok: true };
    },
  );

  app.post<{ Params: { userId: string } }>("/api/members/:userId/avatar/restore", async (req) => {
    const actor = await authed(req);
    await moderate(db, actor.userId, id.parse(req.params.userId), "avatar", "restore", "");
    return { ok: true };
  });

  app.get<{ Params: { userId: string } }>("/api/members/:userId/activity", async (req) => {
    const actor = await authed(req, "page.members");
    return memberActivity(db, actor.userId, id.parse(req.params.userId));
  });
}
