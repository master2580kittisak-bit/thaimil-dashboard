import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import type { Access } from "../services/access.js";
import type { Db } from "../db/index.js";
import { ActionError } from "../services/errors.js";
import { banSchema, commandSchema, type GameControl } from "../services/gameControl.js";
import type { Permission } from "../services/permissions.js";
import { MAX_UPLOAD_BYTES } from "../services/profileOptions.js";
import { cancelUnit, decideUnit, listUnits, readUnitEmblem, removeUnit, saveUnitEmblem, setUnitAsset, submitUnit } from "../services/units.js";

const id = z.coerce.number().int().positive().max(2_147_483_647);
const assetId = z.string().trim().regex(/^\d{5,20}$/, "Asset ID ต้องเป็นตัวเลข");
type Params = { Params: { id: string } };

export function unitAndGameRoutes(
  app: FastifyInstance,
  db: Db,
  authed: (req: FastifyRequest, ...perms: Permission[]) => Promise<Access>,
  processUnits: () => Promise<void>,
  game: GameControl,
) {
  // ---------- หน่วยใหม่ ----------
  app.get("/api/units", async (req) => listUnits(db, (await authed(req, "page.roster")).userId));

  app.post("/api/units", async (req) => {
    const me = await authed(req, "page.roster");
    const body = z
      .object({
        name: z.string().trim().min(3).max(40),
        en: z.string().trim().max(40).regex(/^[A-Za-z0-9 .'()-]*$/).default(""),
        description: z.string().trim().min(5).max(160),
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
      })
      .parse(req.body);
    return { ok: true, id: await submitUnit(db, me.userId, body) };
  });

  app.put<Params>("/api/units/:id/emblem", { bodyLimit: MAX_UPLOAD_BYTES, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } }, async (req) => {
    const me = await authed(req, "page.roster");
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new ActionError(400, "ไม่พบไฟล์รูป");
    await saveUnitEmblem(db, me.userId, id.parse(req.params.id), req.body);
    return { ok: true };
  });

  app.get<Params>("/api/units/:id/emblem", async (req, reply) => {
    const me = await authed(req, "page.roster");
    const data = await readUnitEmblem(db, me.userId, id.parse(req.params.id));
    if (!data) throw new ActionError(404, "ไม่พบตรา");
    return reply.header("content-type", "image/png").header("cache-control", "private, max-age=300").send(data);
  });

  app.delete<Params>("/api/units/:id/request", async (req) => {
    const me = await authed(req, "page.roster");
    await cancelUnit(db, me.userId, id.parse(req.params.id));
    return { ok: true };
  });

  app.post<Params>("/api/units/:id/decision", async (req) => {
    const me = await authed(req);
    const body = z.object({ approve: z.boolean(), assetId: assetId.optional(), reason: z.string().trim().max(200).optional() }).parse(req.body);
    await decideUnit(db, me.userId, id.parse(req.params.id), body.approve, body);
    if (body.approve) await processUnits();
    return { ok: true };
  });

  app.put<Params>("/api/units/:id/asset", async (req) => {
    const me = await authed(req);
    const body = z.object({ assetId: assetId.nullable() }).parse(req.body);
    await setUnitAsset(db, me.userId, id.parse(req.params.id), body.assetId);
    await processUnits();
    return { ok: true };
  });

  app.delete<Params>("/api/units/:id", async (req) => {
    const me = await authed(req);
    await removeUnit(db, me.userId, id.parse(req.params.id));
    await processUnits();
    return { ok: true };
  });

  // ---------- ควบคุมเกม (ตรวจว่าเป็นเจ้าของใน GameControl ทุกคำสั่ง) ----------
  const limit = { config: { rateLimit: { max: 30, timeWindow: "1 minute" } } };

  app.get("/api/game/catalog", async (req) => game.catalog((await authed(req)).userId));

  app.get<{ Querystring: { username?: string } }>("/api/game/player", limit, async (req) => {
    const me = await authed(req);
    return game.holdings(me.userId, z.string().regex(/^[A-Za-z0-9_]{3,20}$/).parse(req.query.username));
  });

  app.post("/api/game/command", limit, async (req) => {
    const me = await authed(req);
    return game.run(me.userId, commandSchema.parse(req.body));
  });

  app.get("/api/game/bans", async (req) => ({ bans: await game.bans((await authed(req)).userId) }));

  app.post("/api/game/bans", limit, async (req) => {
    const me = await authed(req);
    await game.ban(me.userId, banSchema.parse(req.body));
    return { ok: true };
  });

  app.delete<{ Params: { userId: string } }>("/api/game/bans/:userId", limit, async (req) => {
    const me = await authed(req);
    await game.unban(me.userId, z.string().regex(/^\d{1,20}$/).parse(req.params.userId));
    return { ok: true };
  });
}
