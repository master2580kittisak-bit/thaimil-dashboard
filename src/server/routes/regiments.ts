import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Deps } from "../app.js";
import type { Access } from "../services/access.js";
import { ActionError } from "../services/errors.js";
import type { Permission } from "../services/permissions.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";
import {
  candidates,
  deleteEmblem,
  listRegiments,
  readEmblem,
  regimentDetail,
  saveEmblem,
  setPrimaryTeam,
} from "../services/regiments.js";
import { assertTeam, teamNames } from "../services/teamRegistry.js";

const id = z.coerce.number().int().positive().max(2_147_483_647);
const team = z.string().min(1).max(60);
type Params = { Params: { team: string } };

export function regimentRoutes(
  app: FastifyInstance,
  { db }: Deps,
  authed: (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>,
) {
  app.get("/api/regiments", async (req) => {
    await authed(req, "page.roster");
    return listRegiments(db, await teamNames(db));
  });

  app.get<Params>("/api/regiments/:team", async (req) => {
    const me = await authed(req, "page.roster");
    return regimentDetail(db, me.userId, await assertTeam(db, team.parse(req.params.team)));
  });

  app.get<Params>("/api/regiments/:team/candidates", async (req) => {
    const me = await authed(req, "page.roster");
    return { candidates: await candidates(db, me.userId, await assertTeam(db, team.parse(req.params.team))) };
  });

  app.put<{ Params: { userId: string } }>("/api/members/:userId/regiment", async (req) => {
    const actor = await authed(req);
    const body = z.object({ team: team.nullable() }).parse(req.body);
    if (body.team) await assertTeam(db, body.team);
    await setPrimaryTeam(db, actor.userId, id.parse(req.params.userId), body.team);
    return { ok: true };
  });

  // ตัวรับไฟล์รูปลงทะเบียนไว้แล้วใน routes/profile.ts
  app.put<Params>(
    "/api/regiments/:team/emblem",
    { bodyLimit: MAX_UPLOAD_BYTES, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (req) => {
      const actor = await authed(req);
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ActionError(400, "ไม่พบไฟล์รูป");
      await saveEmblem(db, actor.userId, await assertTeam(db, team.parse(req.params.team)), req.body);
      return { ok: true };
    },
  );

  app.delete<Params>("/api/regiments/:team/emblem", async (req) => {
    const actor = await authed(req);
    await deleteEmblem(db, actor.userId, await assertTeam(db, team.parse(req.params.team)));
    return { ok: true };
  });

  app.get<Params>("/api/regiments/:team/emblem", async (req, reply) => {
    await authed(req, "page.profile");
    const data = await readEmblem(db, await assertTeam(db, team.parse(req.params.team)));
    if (!data) throw new ActionError(404, "ยังไม่มีตรากรม");
    return reply.header("content-type", "image/webp").header("cache-control", "private, max-age=300").send(data);
  });
}
