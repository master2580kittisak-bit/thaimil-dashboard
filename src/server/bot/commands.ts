import type { Db } from "../db/index.js";
import { can, loadAccess, type Access } from "../services/access.js";
import { logActivity } from "../services/activity.js";
import { clean, formatLog } from "../services/discordLog.js";
import { ActionError } from "../services/errors.js";
import { requestTeam, type TeamSyncer } from "../services/teamSync.js";

/** ตรรกะคำสั่งบอท แยกจาก discord.js เพื่อทดสอบได้ และใช้บริการชุดเดียวกับเว็บ */
export interface BotRequest {
  command: "เช็ก" | "ปลดล็อก" | "ล็อก" | "ประวัติ";
  actorDiscordId: string;
  /** ไม่ระบุ = ตัวเอง */
  targetDiscordId?: string;
  team?: string;
}

const STATUS: Record<string, string> = { pending: "รอเปิดใช้งาน", active: "ใช้งานได้", suspended: "ถูกระงับ" };
const deny = () => new ActionError(403, "คุณไม่มีสิทธิ์ใช้คำสั่งนี้");

const userByDiscord = async (db: Db, discordId: string) =>
  (await db.query<{ id: number }>("SELECT id FROM users WHERE discord_id=$1", [discordId]))[0]?.id;

async function check(db: Db, targetId: number): Promise<string> {
  const [u] = await db.query(
    `SELECT u.discord_name AS name, u.status, r.name AS rank, rb.username, rb.training_done, rb.unlocked_teams, rb.synced_at,
            (SELECT string_agg(ro.name || CASE WHEN ur.team_scope='' THEN '' ELSE ' (' || ur.team_scope || ')' END, ', '
                               ORDER BY ro.level DESC)
               FROM user_roles ur JOIN roles ro ON ro.id=ur.role_id WHERE ur.user_id=u.id) AS roles
       FROM users u
       LEFT JOIN ranks r ON r.id=u.rank_id
       LEFT JOIN roblox_accounts rb ON rb.user_id=u.id
      WHERE u.id=$1`,
    [targetId],
  );
  const lines = [
    `**${clean(u!.name)}** · ${STATUS[u!.status]}`,
    `ยศ: ${clean(u!.rank ?? "ไม่มี")}`,
    `บทบาท: ${clean(u!.roles ?? "-")}`,
  ];
  if (!u!.username) lines.push("ยังไม่เชื่อมบัญชี Roblox");
  else {
    lines.push(`Roblox: ${clean(u!.username)}`);
    lines.push(`การฝึก: ${!u!.synced_at ? "ยังไม่ได้ตรวจ" : u!.training_done ? "ฝึกจบแล้ว" : "ยังไม่พบว่าฝึกจบ"}`);
    lines.push(`สังกัดที่ปลดล็อก: ${["ประชาชน", ...u!.unlocked_teams].join(", ")}`);
  }
  return lines.join("\n");
}

async function history(db: Db, targetId: number): Promise<string> {
  const rows = await db.query<Parameters<typeof formatLog>[0] & { created_at: string }>(
    `SELECT l.id, l.action, l.source, l.detail, l.created_at, a.discord_name AS actor, t.discord_name AS target
       FROM audit_logs l
       LEFT JOIN users a ON a.id=l.actor_id
       LEFT JOIN users t ON t.id=l.target_user_id
      WHERE l.target_user_id=$1 ORDER BY l.id DESC LIMIT 10`,
    [targetId],
  );
  let out = "";
  for (const row of rows) {
    const entry = `<t:${Math.floor(new Date(row.created_at).getTime() / 1000)}:f> ${formatLog(row)}\n`;
    if (out.length + entry.length > 1900) break; // ข้อความ Discord จำกัด 2000 ตัวอักษร
    out += entry;
  }
  return out || "ยังไม่มีประวัติ";
}

export async function handleCommand(db: Db, syncer: TeamSyncer, req: BotRequest): Promise<string> {
  // บันทึกการใช้คำสั่งของสมาชิกที่ลงทะเบียนแล้ว รวมถึงครั้งที่ถูกปฏิเสธ
  let userId: number | undefined;
  let failure = "";
  try {
    const actorId = await userByDiscord(db, req.actorDiscordId);
    const actor: Access | null = actorId ? await loadAccess(db, actorId) : null;
    if (!actor) return "คุณยังไม่ได้ลงทะเบียน กรุณาเข้าสู่ระบบบนเว็บก่อน";
    userId = actor.userId;

    const self = !req.targetDiscordId || req.targetDiscordId === req.actorDiscordId;
    // ตรวจสิทธิ์ดูคนอื่นก่อนค้นหา: คนไม่มีสิทธิ์จะไม่รู้ว่าใครสมัครเว็บแล้วบ้าง
    if (req.command === "เช็ก" && !can(actor, self ? "page.profile" : "member.view")) throw deny();
    if (req.command === "ประวัติ" && !can(actor, self ? "page.profile" : "log.view")) throw deny();
    if ((req.command === "ปลดล็อก" || req.command === "ล็อก") && !can(actor, req.command === "ปลดล็อก" ? "team.unlock" : "team.lock", req.team))
      throw deny();

    const targetId = self ? actor.userId : await userByDiscord(db, req.targetDiscordId!);
    if (!targetId) return "สมาชิกคนนี้ยังไม่ได้ลงทะเบียนบนเว็บ";

    if (req.command === "เช็ก") return await check(db, targetId);
    if (req.command === "ประวัติ") return await history(db, targetId);

    const unlocked = req.command === "ปลดล็อก";
    const team = req.team ?? "";
    const { robloxId } = await requestTeam(db, actor.userId, targetId, team, unlocked, "bot");
    await syncer.run(robloxId, team);
    const [job] = await db.query("SELECT status, last_error FROM team_unlocks WHERE roblox_id=$1 AND team_name=$2", [robloxId, team]);
    return job?.last_error
      ? `บันทึกคำสั่งแล้ว แต่ยังส่งเข้าแมพไม่ได้ ระบบจะลองใหม่เอง: ${job.last_error}`
      : `${unlocked ? "ปลดล็อก" : "ล็อก"} "${team}" เรียบร้อย`;
  } catch (err) {
    failure = err instanceof ActionError ? err.message : "เกิดข้อผิดพลาดในระบบ";
    if (!(err instanceof ActionError)) console.error("bot command:", (err as Error).message);
    return failure;
  } finally {
    if (userId)
      await logActivity(db, userId, "bot.command", { command: req.command, ...(req.team && { team: req.team }), ...(failure && { error: failure }) }, "bot")
        .catch((err) => console.error("bot activity:", (err as Error).message));
  }
}
