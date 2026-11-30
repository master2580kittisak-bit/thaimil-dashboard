/** ศูนย์บัญชาการกรม: สังกัดหลัก ผู้บังคับบัญชา กำลังพล และตรากรม */
import sharp from "sharp";
import type { Db } from "../db/index.js";
import { can, loadAccess, outranks, type Access } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";

const PERSON = `u.id, u.discord_name AS name,
  CASE WHEN u.avatar IS NULL OR u.avatar_hidden THEN NULL
       ELSE 'https://cdn.discordapp.com/avatars/' || u.discord_id || '/' || u.avatar || '.png?size=128' END AS "avatarUrl",
  r.name AS rank, COALESCE(r.sort_order, 0) AS "rankOrder", rb.username AS "robloxName"`;
const FROM_PERSON = `FROM users u LEFT JOIN ranks r ON r.id=u.rank_id LEFT JOIN roblox_accounts rb ON rb.user_id=u.id`;

/** ผู้บัญชาการสูงสุด (ทุกกรม) และเจ้ากรมของแต่ละกรม */
async function leaders(db: Db) {
  return db.query<{ key: "commander" | "chief"; team: string; id: number; name: string; avatarUrl: string | null; rank: string | null }>(
    `SELECT ro.key, ur.team_scope AS team, ${PERSON} ${FROM_PERSON}
       JOIN user_roles ur ON ur.user_id=u.id
       JOIN roles ro ON ro.id=ur.role_id AND ro.key IN ('commander','chief')
      WHERE u.status='active'`,
  );
}

const emblemVersions = async (db: Db) =>
  Object.fromEntries(
    (await db.query<{ team: string; v: string }>("SELECT team, floor(extract(epoch FROM updated_at)*1000) AS v FROM team_emblems")).map(
      (r) => [r.team, Number(r.v)],
    ),
  );

export async function listRegiments(db: Db, teams: readonly string[]) {
  const counts = new Map(
    (
      await db.query<{ team: string; n: number }>(
        "SELECT primary_team AS team, count(*)::int AS n FROM users WHERE status='active' AND primary_team IS NOT NULL GROUP BY primary_team",
      )
    ).map((r) => [r.team, r.n]),
  );
  const all = await leaders(db);
  const emblems = await emblemVersions(db);
  return {
    commander: all.find((l) => l.key === "commander") ?? null,
    regiments: teams.map((team) => ({
      team,
      members: counts.get(team) ?? 0,
      chief: all.find((l) => l.key === "chief" && l.team === team) ?? null,
      emblem: emblems[team] ?? null,
    })),
  };
}

/** ผู้สั่งมีสิทธิ์นี้กับคนนี้ในกรมนี้ไหม (ลำดับชั้นนับบทบาทเจ้ากรมของกรมนั้นด้วย) */
const allowed = (actor: Access, target: Access, team: string, perm: "team.unlock" | "team.lock" | "regiment.assign") =>
  can(actor, perm, team) && outranks(actor, target, team);

export async function regimentDetail(db: Db, actorId: number, team: string) {
  const actor = (await loadAccess(db, actorId))!;
  const members = await db.query<{ id: number; unlocked: boolean }>(
    `SELECT ${PERSON}, COALESCE(rb.unlocked_teams ? $1, false) AS unlocked, (rb.user_id IS NOT NULL) AS linked
       ${FROM_PERSON}
      WHERE u.status='active' AND u.primary_team=$1
      ORDER BY "rankOrder" DESC, u.discord_name LIMIT 500`,
    [team],
  );
  const withPowers = [];
  for (const m of members) {
    const target = (await loadAccess(db, m.id))!;
    withPowers.push({
      ...m,
      canUnlock: allowed(actor, target, team, "team.unlock"),
      canLock: allowed(actor, target, team, "team.lock"),
      canRemove: allowed(actor, target, team, "regiment.assign"),
    });
  }
  const all = await leaders(db);
  return {
    team,
    commander: all.find((l) => l.key === "commander") ?? null,
    chief: all.find((l) => l.key === "chief" && l.team === team) ?? null,
    emblem: (await emblemVersions(db))[team] ?? null,
    members: withPowers,
    can: {
      announce: can(actor, "announcement.manage") || can(actor, "regiment.announce", team),
      assign: can(actor, "regiment.assign", team),
      emblem: can(actor, "system.settings"),
    },
  };
}

/** คนที่ผู้สั่งดึงเข้ากรมนี้ได้ */
export async function candidates(db: Db, actorId: number, team: string) {
  const actor = (await loadAccess(db, actorId))!;
  if (!can(actor, "regiment.assign", team)) throw new ActionError(403, "คุณไม่มีสิทธิ์กำหนดสังกัดของกรมนี้");
  const everyone = can(actor, "regiment.assign"); // มีสิทธิ์ทุกกรม = ย้ายคนจากกรมอื่นได้
  const rows = await db.query<{ id: number; primaryTeam: string | null }>(
    `SELECT ${PERSON}, u.primary_team AS "primaryTeam" ${FROM_PERSON}
      WHERE u.status='active' AND u.primary_team IS DISTINCT FROM $1 AND ($2::boolean OR u.primary_team IS NULL)
      ORDER BY "rankOrder" DESC, u.discord_name LIMIT 500`,
    [team, everyone],
  );
  const out = [];
  for (const row of rows) if (outranks(actor, (await loadAccess(db, row.id))!, team)) out.push(row);
  return out;
}

export function setPrimaryTeam(db: Db, actorId: number, targetId: number, team: string | null) {
  return db.tx(async (q) => {
    await q.query("SELECT id FROM roles WHERE key='owner' FOR UPDATE");
    const actor = await loadAccess(q, actorId);
    const target = await loadAccess(q, targetId);
    if (!actor) throw new ActionError(403, "ไม่พบผู้สั่งงาน");
    if (!target) throw new ActionError(404, "ไม่พบสมาชิก");
    const [row] = await q.query<{ primary_team: string | null }>("SELECT primary_team FROM users WHERE id=$1", [targetId]);
    const from = row!.primary_team;
    if (from === team) return;
    // ต้องมีสิทธิ์ทั้งกรมต้นทางและปลายทาง: เจ้ากรมจึงดึงคนของกรมอื่นไม่ได้
    const involved = [from, team].filter((t): t is string => !!t);
    if (!involved.every((t) => can(actor, "regiment.assign", t))) throw new ActionError(403, "คุณไม่มีสิทธิ์ย้ายกำลังพลของกรมนี้");
    if (!involved.every((t) => outranks(actor, target, t))) throw new ActionError(403, "จัดการได้เฉพาะคนที่ลำดับต่ำกว่าคุณ");
    if (team && target.status !== "active") throw new ActionError(409, "กำหนดสังกัดได้เฉพาะสมาชิกที่ใช้งานได้");
    await q.query("UPDATE users SET primary_team=$2 WHERE id=$1", [targetId, team]);
    await audit(q, {
      actorId,
      source: "web",
      action: "regiment.assign",
      targetId,
      detail: { from: from ?? "ไม่มีสังกัดหลัก", to: team ?? "ไม่มีสังกัดหลัก" },
    });
  });
}


// ---------- ตรากรม ----------
async function requireSettings(db: Db, actorId: number) {
  const actor = await loadAccess(db, actorId);
  if (!actor || !can(actor, "system.settings")) throw new ActionError(403, "คุณไม่มีสิทธิ์เปลี่ยนตรากรม");
}

export async function saveEmblem(db: Db, actorId: number, team: string, input: Buffer) {
  await requireSettings(db, actorId);
  const bad = () => new ActionError(400, "รองรับเฉพาะรูป JPG, PNG หรือ WebP ที่ไม่เสียหาย");
  const open = () => sharp(input, { limitInputPixels: 40_000_000 });
  const meta = await open().metadata().catch(() => {
    throw bad();
  });
  if (!["jpeg", "png", "webp"].includes(meta.format ?? "")) throw bad();
  const data = await open()
    .rotate()
    .resize({ width: 256, height: 256, fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 85 })
    .toBuffer()
    .catch(() => {
      throw bad();
    });
  await db.query(
    "INSERT INTO team_emblems (team,data) VALUES ($1,$2) ON CONFLICT (team) DO UPDATE SET data=excluded.data, updated_at=now()",
    [team, data],
  );
  await audit(db, { actorId, source: "web", action: "regiment.emblem", detail: { team } });
}

export async function deleteEmblem(db: Db, actorId: number, team: string) {
  await requireSettings(db, actorId);
  const removed = await db.query("DELETE FROM team_emblems WHERE team=$1 RETURNING 1", [team]);
  if (removed.length) await audit(db, { actorId, source: "web", action: "regiment.emblem", detail: { team } });
}

export async function readEmblem(db: Db, team: string): Promise<Buffer | null> {
  const [row] = await db.query<{ data: Uint8Array }>("SELECT data FROM team_emblems WHERE team=$1", [team]);
  return row ? Buffer.from(row.data) : null;
}
