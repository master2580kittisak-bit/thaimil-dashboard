import type { Queryable } from "../db/index.js";

export type Source = "web" | "bot" | "system";

export async function audit(
  q: Queryable,
  e: { actorId: number | null; source: Source; action: string; targetId?: number | null; detail?: object },
): Promise<void> {
  await q.query(
    "INSERT INTO audit_logs (actor_id,source,action,target_user_id,detail) VALUES ($1,$2,$3,$4,$5)",
    [e.actorId, e.source, e.action, e.targetId ?? null, JSON.stringify(e.detail ?? {})],
  );
}
