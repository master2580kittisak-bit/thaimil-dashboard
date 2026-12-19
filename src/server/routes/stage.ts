import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import type { GameStage } from "../services/gameStage.js";
import type { Permission } from "../services/permissions.js";

type Authed = (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>;

const announceBody = z.object({ text: z.string().max(1000) });
const lockBody = z.object({
  minutes: z.number().int(),
  trainingId: z.number().int().positive().max(2_147_483_647).nullable().default(null),
});

export function stageRoutes(app: FastifyInstance, stage: GameStage, authed: Authed) {
  type Zone = { Params: { zone: string } };
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  // ทุกเส้นทางต้องล็อกอิน สิทธิ์ตรวจในตัวบริการ
  const me = async (req: FastifyRequest) => (await authed(req, "page.profile")).userId;

  app.get("/api/stage", async (req) => stage.overview(await me(req)));
  app.post("/api/stage/announce", limit(10), async (req) => {
    const userId = await me(req);
    await stage.announce(userId, announceBody.parse(req.body).text);
    return { ok: true };
  });
  app.post<Zone>("/api/stage/zones/:zone/lock", limit(20), async (req) => {
    const userId = await me(req);
    return stage.lock(userId, req.params.zone, lockBody.parse(req.body));
  });
  app.post<Zone>("/api/stage/zones/:zone/unlock", limit(20), async (req) => stage.unlock(await me(req), req.params.zone));
  app.post("/api/stage/resend", limit(6), async (req) => stage.resend(await me(req)));
}
