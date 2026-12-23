/** ภารกิจ คดี และศาลทหาร */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import { act, actSchema, caseDetail, complain, complaintSchema, courtDesk, docket, myCases, pauseWatch, people } from "../services/court.js";
import type { DutyDeps } from "../services/courtWatch.js";
import { ActionError } from "../services/errors.js";
import { myMissions, reportIn } from "../services/missions.js";

const idOf = (req: FastifyRequest) => z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) }).parse(req.params).id;

export function courtRoutes(app: FastifyInstance, deps: DutyDeps & { authed: (req: FastifyRequest) => Promise<Access> }) {
  const { db, authed } = deps;
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  const mine = async (req: FastifyRequest) => {
    const a = await authed(req);
    if (a.status === "suspended") throw new ActionError(403, "บัญชีของคุณถูกระงับ");
    return a;
  };

  app.get("/api/missions", limit(60), async (req) => myMissions(deps, (await mine(req)).userId));
  app.post("/api/missions/report", limit(10), async (req) => {
    const { userId } = await mine(req);
    await reportIn(deps, userId);
    return myMissions(deps, userId);
  });

  app.get("/api/court", limit(60), async (req) => {
    const a = await mine(req);
    const [cases, board] = await Promise.all([myCases(db, a), docket(db)]);
    return { cases, ...board };
  });
  app.get("/api/court/desk", limit(60), async (req) => courtDesk(db, await mine(req)));
  app.get("/api/court/rooms", limit(20), async (req) => {
    await courtDesk(db, await mine(req));
    return { rooms: await deps.rooms() };
  });
  app.get("/api/court/people", limit(60), async (req) => ({ people: await people(db, await mine(req), z.object({ q: z.string().trim().min(2).max(40) }).parse(req.query).q) }));
  app.post("/api/court/complaints", limit(10), async (req) => complain(deps, await mine(req), complaintSchema.parse(req.body)));
  app.post("/api/court/pause", limit(10), async (req) => {
    await pauseWatch(db, await mine(req), z.object({ hours: z.number().int().min(0).max(12) }).parse(req.body).hours);
    return { ok: true };
  });
  app.get("/api/court/cases/:id", limit(90), async (req) => {
    const c = await caseDetail(db, await mine(req), idOf(req));
    return { ...c, roomUrl: c.roomId ? `https://discord.com/channels/${deps.guildId}/${c.roomId}` : null };
  });
  app.post("/api/court/cases/:id/act", limit(30), async (req) => {
    const a = await mine(req);
    await act(deps, a, idOf(req), actSchema.parse(req.body));
    return { ok: true };
  });
}
