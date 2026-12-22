/** บัตรประจำตัว: ทำบัตรของตัวเอง และตรวจบัตร (400+) */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import { sessionAge } from "../services/auth.js";
import { ActionError } from "../services/errors.js";
import {
  cardDataSchema, cardPhoto, changePin, draftPhoto, FRESH_LOGIN_MINUTES, myCards, openCard, pinSchema, requestCard, revealNumber, revokeCard,
  searchCards, setPhoto, startMapCheck, type CardDeps,
} from "../services/idCards.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";
import { SESSION_COOKIE } from "./auth.js";

const idOf = (req: FastifyRequest) => z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) }).parse(req.params).id;
const kind = z.enum(["main", "discord"]);

export function idCardRoutes(app: FastifyInstance, deps: CardDeps & { authed: (req: FastifyRequest) => Promise<Access> }) {
  const { db, authed } = deps;
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  const mine = async (req: FastifyRequest) => {
    const a = await authed(req);
    if (a.status === "suspended") throw new ActionError(403, "บัญชีของคุณถูกระงับ");
    return a;
  };

  app.get("/api/idcards/me", async (req) => myCards(deps, (await mine(req)).userId));

  app.post("/api/idcards/map-check", limit(40), async (req) => {
    await startMapCheck(db, (await mine(req)).userId);
    return { ok: true };
  });

  app.put("/api/idcards/photo", { bodyLimit: MAX_UPLOAD_BYTES, ...limit(40) }, async (req) => {
    const { userId } = await mine(req);
    if (!Buffer.isBuffer(req.body)) throw new ActionError(400, "รองรับเฉพาะรูป JPG, PNG หรือ WebP");
    await setPhoto(deps, userId, req.body);
    return { ok: true };
  });
  app.post("/api/idcards/photo/avatar", limit(40), async (req) => {
    await setPhoto(deps, (await mine(req)).userId, "avatar");
    return { ok: true };
  });
  app.get("/api/idcards/photo", async (req, reply) => {
    const photo = await draftPhoto(db, (await mine(req)).userId);
    if (!photo) throw new ActionError(404, "ยังไม่มีรูป");
    return reply.header("content-type", "image/webp").send(photo);
  });

  app.post("/api/idcards/main", limit(40), async (req) => {
    const { userId } = await mine(req);
    const { pin, ...data } = cardDataSchema.extend({ pin: pinSchema }).parse(req.body);
    await requestCard(deps, userId, "main", pin, data);
    return { ok: true };
  });
  app.post("/api/idcards/discord", limit(40), async (req) => {
    const { userId } = await mine(req);
    await requestCard(deps, userId, "discord", z.object({ pin: pinSchema }).parse(req.body).pin, null);
    return { ok: true };
  });

  // เลขบัตรส่งกลับทาง POST เท่านั้น จะได้ไม่ค้างในประวัติหรือแคช
  app.post("/api/idcards/reveal", limit(40), async (req) => {
    const { userId } = await mine(req);
    const body = z.object({ kind, pin: pinSchema }).parse(req.body);
    return { number: await revealNumber(db, userId, body.kind, body.pin) };
  });
  app.post("/api/idcards/pin", limit(40), async (req) => {
    const { userId } = await mine(req);
    const body = z.object({ next: pinSchema, current: pinSchema.optional() }).parse(req.body);
    const age = body.current ? null : await sessionAge(db, req.cookies[SESSION_COOKIE] ?? "");
    await changePin(db, userId, body.next, body.current ? { current: body.current } : { fresh: age !== null && age < FRESH_LOGIN_MINUTES });
    return { ok: true };
  });

  app.get("/api/idcards", limit(60), async (req) => {
    const query = z.object({ q: z.string().trim().max(60).default(""), kind: kind.optional(), page: z.coerce.number().int().min(0).max(1000).default(0) }).parse(req.query);
    return searchCards(db, await mine(req), query);
  });
  app.get("/api/idcards/:id", limit(60), async (req) => openCard(db, await mine(req), idOf(req)));
  app.get("/api/idcards/:id/photo", async (req, reply) => {
    const photo = await cardPhoto(db, await mine(req), idOf(req));
    return reply.header("content-type", "image/webp").header("cache-control", "private, max-age=3600").send(photo);
  });
  app.post("/api/idcards/:id/revoke", limit(20), async (req) => {
    await revokeCard(deps, await mine(req), idOf(req), z.object({ note: z.string().trim().min(3).max(200) }).parse(req.body).note);
    return { ok: true };
  });
}
