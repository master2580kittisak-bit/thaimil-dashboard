/** เงินเดือน กองทุน และการตรวจการเงิน */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import { ActionError } from "../services/errors.js";
import { alertList, decideAlert, explain, myAlerts } from "../services/moneyWatch.js";
import { decideFund, fundPage, mySalary, pay, payroll, paySchema, runWeekly, setTreasury, settingsSchema, topup, topupSchema, type SalaryDeps } from "../services/salary.js";

const idOf = (req: FastifyRequest) => z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) }).parse(req.params).id;
const note = z.string().trim().min(10).max(400);

export function salaryRoutes(app: FastifyInstance, deps: SalaryDeps & { authed: (req: FastifyRequest) => Promise<Access> }) {
  const { db, authed } = deps;
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  const mine = async (req: FastifyRequest) => {
    const a = await authed(req);
    if (a.status === "suspended") throw new ActionError(403, "บัญชีของคุณถูกระงับ");
    return a;
  };

  app.get("/api/salary/me", limit(40), async (req) => {
    const { userId } = await mine(req);
    const [me, alerts] = await Promise.all([mySalary(db, userId), myAlerts(db, userId)]);
    return { ...me, alerts };
  });
  app.post("/api/salary/alerts/:id/explain", limit(10), async (req) => {
    await explain(deps, await mine(req), idOf(req), z.object({ text: z.string().trim().min(20).max(600) }).parse(req.body).text);
    return { ok: true };
  });

  app.get("/api/treasury", limit(60), async (req) => {
    const a = await mine(req);
    await runWeekly(deps);
    return fundPage(db, a);
  });
  app.get("/api/treasury/payroll", limit(60), async (req) => ({
    people: await payroll(db, await mine(req), z.object({ q: z.string().trim().max(40).default("") }).parse(req.query).q),
  }));
  app.post("/api/treasury/pay", limit(30), async (req) => ({ receipts: await pay(deps, await mine(req), paySchema.parse(req.body)) }));
  app.post("/api/treasury/entries/:id/decide", limit(20), async (req) => {
    const body = z.object({ ok: z.boolean(), note }).parse(req.body);
    await decideFund(deps, await mine(req), idOf(req), body.ok, body.note);
    return { ok: true };
  });
  app.post("/api/treasury/topup", limit(10), async (req) => ({ receipts: [await topup(deps, await mine(req), topupSchema.parse(req.body))] }));
  app.post("/api/treasury/settings", limit(10), async (req) => {
    await setTreasury(deps, await mine(req), settingsSchema.parse(req.body));
    return { ok: true };
  });

  app.get("/api/moneywatch", limit(40), async (req) => ({ alerts: await alertList(db, await mine(req)) }));
  app.post("/api/moneywatch/:id/decide", limit(20), async (req) => {
    const body = z.object({ clear: z.boolean(), note }).parse(req.body);
    await decideAlert(deps, await mine(req), idOf(req), body.clear, body.note);
    return { ok: true };
  });
}
