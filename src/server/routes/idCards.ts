/** บัตรประจำตัว: ทำบัตรของตัวเอง ตรวจบัตร (400+) หลังบ้าน (800+) และเอกสารเชื่อม Discord */
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import {
  cancelRequest, decide, deskMember, deskNumber, deskRequests, deskSearch, endorse, fileAccess, fileReset, freezeBank, freezeCard, myReset, openAccess, openReset, ownerReset,
} from "../services/cardDesk.js";
import { linkState, scanToken, signature, signLink, startLink } from "../services/cardLink.js";
import { ActionError } from "../services/errors.js";
import {
  cardDataSchema, cardPhoto, changePin, draftPhoto, myCards, openCard, openNumber, pinSchema, readNotices, requestCard, revealNumber, revokeCard,
  searchCards, setPhoto, startMapCheck, type CardDeps,
} from "../services/idCards.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";
import { PIN_ACCESS_REASONS, PIN_RESET_REASONS } from "../services/levels.js";

const idOf = (req: FastifyRequest) => z.object({ id: z.coerce.number().int().positive().max(2_147_483_647) }).parse(req.params).id;
const kind = z.enum(["main", "discord"]);
const reason = (min: number) => z.string().trim().min(min).max(300);

export function idCardRoutes(app: FastifyInstance, deps: CardDeps & { baseUrl: string; authed: (req: FastifyRequest) => Promise<Access> }) {
  const { db, authed } = deps;
  const limit = (max: number) => ({ config: { rateLimit: { max, timeWindow: "1 minute" } } });
  const mine = async (req: FastifyRequest) => {
    const a = await authed(req);
    if (a.status === "suspended") throw new ActionError(403, "บัญชีของคุณถูกระงับ");
    return a;
  };

  app.get("/api/idcards/me", async (req) => {
    const { userId } = await mine(req);
    const [me, reset, link] = await Promise.all([myCards(deps, userId), myReset(db, userId), linkState(db, userId)]);
    return { ...me, reset, link };
  });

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
    const body = z.object({ next: pinSchema, current: pinSchema }).parse(req.body);
    await changePin(db, userId, body.next, body.current);
    return { ok: true };
  });

  app.post("/api/idcards/notices/read", limit(60), async (req) => {
    await readNotices(db, (await mine(req)).userId, z.object({ upTo: z.number().int().positive().max(2_147_483_647) }).parse(req.body).upTo);
    return { ok: true };
  });

  // ---------- ลืมรหัส 6 หลัก ----------
  app.post("/api/idcards/pin/request", limit(10), async (req) => {
    const { userId } = await mine(req);
    const body = z.object({ category: z.enum(PIN_RESET_REASONS), reason: reason(10), birthDate: z.iso.date() }).parse(req.body);
    await fileReset(deps, deps.baseUrl, userId, body);
    return { ok: true };
  });
  app.post("/api/idcards/pin/request/:id/cancel", limit(20), async (req) => {
    await cancelRequest(db, (await mine(req)).userId, idOf(req));
    return { ok: true };
  });
  app.post("/api/idcards/pin/starter", limit(10), async (req) => openReset(deps, (await mine(req)).userId));

  // ---------- เอกสารเชื่อม Discord ----------
  app.post("/api/idcards/link/start", limit(10), async (req) => {
    await startLink(db, (await mine(req)).userId);
    return { ok: true };
  });
  app.post("/api/idcards/link/sign", { bodyLimit: 400_000, ...limit(10) }, async (req) => {
    const { userId } = await mine(req);
    const body = z.object({ pin: pinSchema, signature: z.string().max(390_000) }).parse(req.body);
    await signLink(deps, userId, body.pin, body.signature);
    return { ok: true };
  });
  app.get("/api/idcards/link/signature", async (req, reply) => {
    const png = await signature(db, (await mine(req)).userId);
    if (!png) throw new ActionError(404, "ยังไม่ได้ลงลายมือชื่อ");
    return reply.header("content-type", "image/png").header("cache-control", "no-store").send(png);
  });

  // สแกน QR บนบัตร: เปิดได้โดยไม่ต้องเข้าสู่ระบบ
  const token = (req: FastifyRequest) => z.object({ token: z.string().regex(/^[0-9a-f]{32}$/) }).parse(req.params).token;
  app.get("/api/idcards/scan/:token", limit(60), async (req) => (await scanToken(db, token(req))).card);
  app.get("/api/idcards/scan/:token/photo", limit(60), async (req, reply) =>
    reply.header("content-type", "image/webp").header("cache-control", "no-store").send((await scanToken(db, token(req))).photo));

  // ---------- หลังบ้าน (800+) ----------
  const note = z.object({ reason: reason(3) });
  app.get("/api/carddesk", limit(60), async (req) =>
    deskSearch(db, await mine(req), z.object({ q: z.string().trim().max(60).default("") }).parse(req.query).q));
  app.get("/api/carddesk/requests", limit(60), async (req) => deskRequests(db, await mine(req)));
  app.get("/api/carddesk/members/:id", limit(60), async (req) => deskMember(deps, await mine(req), idOf(req)));
  app.post("/api/carddesk/cards/:id/number", limit(30), async (req) => ({ number: await deskNumber(db, await mine(req), idOf(req)) }));
  app.post("/api/carddesk/cards/:id/freeze", limit(30), async (req) => {
    await freezeCard(deps, await mine(req), idOf(req), note.parse(req.body).reason);
    return { ok: true };
  });
  app.post("/api/carddesk/cards/:id/unfreeze", limit(30), async (req) => {
    await freezeCard(deps, await mine(req), idOf(req), null);
    return { ok: true };
  });
  app.post("/api/carddesk/members/:id/bank/freeze", limit(30), async (req) => {
    await freezeBank(deps, await mine(req), idOf(req), note.parse(req.body).reason);
    return { ok: true };
  });
  app.post("/api/carddesk/members/:id/bank/unfreeze", limit(30), async (req) => {
    await freezeBank(deps, await mine(req), idOf(req), null);
    return { ok: true };
  });
  app.post("/api/carddesk/members/:id/pin/reset", limit(20), async (req) => {
    await ownerReset(deps, await mine(req), idOf(req));
    return { ok: true };
  });
  app.post("/api/carddesk/members/:id/pin/request", limit(20), async (req) => {
    const body = z.object({ category: z.enum(PIN_ACCESS_REASONS), reason: reason(20) }).parse(req.body);
    return fileAccess(deps, await mine(req), { userId: idOf(req), ...body });
  });
  app.post("/api/carddesk/requests/:id/endorse", limit(20), async (req) => {
    await endorse(deps, deps.baseUrl, await mine(req), idOf(req));
    return { ok: true };
  });
  app.post("/api/carddesk/requests/:id/decide", limit(20), async (req) => {
    const body = z.object({ ok: z.boolean(), note: z.string().trim().max(300).default("") }).refine((b) => b.ok || b.note.length >= 3).parse(req.body);
    await decide(deps, await mine(req), idOf(req), body.ok, body.note);
    return { ok: true };
  });
  app.post("/api/carddesk/requests/:id/cancel", limit(20), async (req) => {
    await cancelRequest(db, (await mine(req)).userId, idOf(req));
    return { ok: true };
  });
  app.post("/api/carddesk/requests/:id/open", limit(10), async (req) =>
    openAccess(deps, await mine(req), idOf(req), z.object({ pin: z.string().max(6).default("") }).parse(req.body).pin));

  // ---------- ตรวจบัตร (400+) ----------
  app.get("/api/idcards", limit(60), async (req) => {
    const query = z.object({ q: z.string().trim().max(60).default(""), kind: kind.optional(), page: z.coerce.number().int().min(0).max(1000).default(0) }).parse(req.query);
    return searchCards(db, await mine(req), query);
  });
  app.get("/api/idcards/:id", limit(60), async (req) => openCard(db, await mine(req), idOf(req)));
  app.get("/api/idcards/:id/photo", async (req, reply) => {
    const photo = await cardPhoto(db, await mine(req), idOf(req));
    return reply.header("content-type", "image/webp").header("cache-control", "private, max-age=3600").send(photo);
  });
  app.post("/api/idcards/:id/number", limit(20), async (req) => ({
    number: await openNumber(db, await mine(req), idOf(req), z.object({ pin: pinSchema }).parse(req.body).pin),
  }));
  app.post("/api/idcards/:id/revoke", limit(20), async (req) => {
    await revokeCard(deps, await mine(req), idOf(req), z.object({ note: z.string().trim().min(3).max(200) }).parse(req.body).note);
    return { ok: true };
  });
}
