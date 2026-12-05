/** ค่ายลูกเสือ: สิทธิ์ที่แมพถาม และเวลาฐานผจญภัยที่แมพส่งเข้ามา */
import { z } from "zod";
import type { Queryable } from "../db/index.js";
import { loadAccess, type Access } from "./access.js";
import { ActionError } from "./errors.js";
import { STAFF_LEVEL } from "./levels.js";
import { SCOUT_POSITIONS, SCOUT_TEAM } from "./scoutOptions.js";

export const GAME_SCOUT_PATH = "/api/game-link/scout";

/** 500+/ครูฝึก = เจ้าของ, ลำดับ 500+, ครูฝึก, เจ้ากรมค่าย หรือตำแหน่งผู้กำกับของค่าย */
export function scoutRights(a: Access | null) {
  if (!a || a.status !== "active") return { staff: false, patrol: false, position: null as string | null };
  const camp = a.roles.filter((r) => r.teamScope === SCOUT_TEAM);
  const held = SCOUT_POSITIONS.find((p) => camp.some((r) => r.key === p.key));
  const staff =
    a.isOwner ||
    a.level >= STAFF_LEVEL ||
    a.roles.some((r) => r.key === "trainer" && r.teamScope === "") ||
    camp.some((r) => r.key === "chief") ||
    !!held?.staff;
  return { staff, patrol: staff || !!held?.patrol, position: held?.name ?? null };
}

export async function scoutPermission(q: Queryable, universeId: string, body: { universeId: string; robloxId: string }) {
  if (body.universeId !== universeId) throw new ActionError(403, "ไม่ใช่เกมที่อนุญาต");
  const [row] = await q.query<{ user_id: number }>("SELECT user_id FROM roblox_accounts WHERE roblox_id=$1", [body.robloxId]);
  return scoutRights(row ? await loadAccess(q, row.user_id) : null);
}

export const scoutRunSchema = z.object({
  robloxId: z.string().regex(/^\d{1,20}$/),
  seconds: z.number().min(1).max(86_400),
  splits: z.array(z.number().min(0).max(86_400)).max(11),
});

export const saveScoutRun = (q: Queryable, eventId: string, run: z.infer<typeof scoutRunSchema>) =>
  q.query("INSERT INTO scout_runs (event_id,roblox_id,seconds,splits) VALUES ($1,$2,$3,$4) ON CONFLICT (event_id) DO NOTHING", [
    eventId,
    run.robloxId,
    run.seconds,
    JSON.stringify(run.splits),
  ]);
