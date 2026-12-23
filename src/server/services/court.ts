/**
 * ศาลทหาร: คดีเดินตามขั้นใน courtRules.ts
 * ทุกการกดตรวจสิทธิ์ใหม่ที่เซิร์ฟเวอร์ ล็อกแถวคดี และเพิ่มลงสำนวน (case_events) ซึ่งแก้ย้อนหลังไม่ได้
 * ไม่มีใครทำหน้าที่ในคดีของตัวเองได้ รวมถึงเจ้าของ
 */
import { z } from "zod";
import type { Db, Queryable } from "../db/index.js";
import { loadAccess, outranks, type Access } from "./access.js";
import { audit } from "./audit.js";
import { tellOwners } from "./cardDesk.js";
import {
  AUTO_CASE_LIMIT, caseNumber, COMPLAINT_LIMIT, COMPLAINT_OFFENCES, confessPenalty, COURT_STAFF_LEVEL, JUDGE_LEVEL, OFFENCES, PROBATION_DAYS, stageOf,
  type Actor, type Choice, type Offence, type StageKey,
} from "./courtRules.js";
import { COURT_ROOM } from "./channelBoard.js";
import { ActionError } from "./errors.js";
import { notify, type CardDeps } from "./idCards.js";

export interface Room { id: string; name: string }
export type CourtDeps = CardDeps & { baseUrl: string; guildId: string; rooms: () => Promise<Room[]> };

interface Case {
  id: number; user_id: number; offence: Offence; source: "system" | "complaint"; complainant_id: number | null; stage: StageKey; due_at: string | null;
  plea: "confess" | "deny" | "silent" | null; lawyer_id: number | null; investigator_id: number | null; prosecutor_id: number | null; judge_id: number | null;
  hearing_at: string | null; room_id: string | null; room_name: string | null; postponed: boolean; outcome: string | null; penalty: number; created_at: string; closed_at: string | null;
}
/** ข้อความที่ต้องส่งหลังบันทึกสำเร็จ */
type Mail = { to: number; text: string; detail?: string } | { owners: string; text: string };

const no = (c: { id: number; created_at: string }) => `คดีที่ ${caseNumber(c.id, c.created_at)}`;
const when = (iso: string) => new Date(iso).toLocaleString("th-TH", { timeZone: "Asia/Bangkok", dateStyle: "long", timeStyle: "short" });

async function log(q: Queryable, caseId: number, stage: string, title: string, text = "", actorId: number | null = null, hidden = false) {
  await q.query("INSERT INTO case_events (case_id,stage,actor_id,title,text,private) VALUES ($1,$2,$3,$4,$5,$6)", [caseId, stage, actorId, title, text, hidden]);
}

async function move(q: Queryable, c: Case, stage: StageKey, hours?: number): Promise<void> {
  const h = hours ?? stageOf(stage).hours;
  await q.query("UPDATE cases SET stage=$2, stage_at=now(), due_at=now() + $3::float8 * interval '1 hour' WHERE id=$1", [c.id, stage, h]);
  c.stage = stage;
}
async function close(q: Queryable, c: Case, outcome: string): Promise<void> {
  await q.query("UPDATE cases SET stage='closed', stage_at=now(), due_at=NULL, closed_at=now(), outcome=$2 WHERE id=$1", [c.id, outcome]);
  c.stage = "closed";
  c.outcome = outcome;
  await log(q, c.id, "closed", "ปิดสำนวน");
}
const dismiss = async (q: Queryable, c: Case, mail: Mail[], why: string) => {
  const known = c.stage !== "screen"; // เรื่องที่ยังไม่รับ ผู้ถูกร้องยังไม่รู้
  await close(q, c, "dismissed");
  if (known) mail.push({ to: c.user_id, text: `${no(c)} ยุติแล้ว ไม่มีโทษ`, detail: why });
  if (c.complainant_id) mail.push({ to: c.complainant_id, text: `${no(c)} ที่คุณร้องทุกข์ยุติแล้ว`, detail: why });
};

/** บังคับคดี: หักความประพฤติ รวมโทษเก่าที่รอการลงโทษอยู่ */
async function enforce(q: Queryable, c: Case, mail: Mail[]): Promise<void> {
  if (c.outcome === "probation") {
    await q.query(`UPDATE cases SET probation_until=now() + interval '${PROBATION_DAYS} days' WHERE id=$1`, [c.id]);
    await log(q, c.id, "enforce", `รอการลงโทษ ${PROBATION_DAYS} วัน`, `ถ้ามีความผิดอีกภายในกำหนด โทษ ${c.penalty} คะแนนจะถูกนำมาบวก`);
    await close(q, c, "probation");
    mail.push({ to: c.user_id, text: `${no(c)} ปิดแล้ว รอการลงโทษ ${PROBATION_DAYS} วัน` });
    return;
  }
  const old = await q.query<{ penalty: number }>("UPDATE cases SET probation_until=NULL WHERE user_id=$1 AND id<>$2 AND probation_until > now() RETURNING penalty", [c.user_id, c.id]);
  const total = Math.min(100, c.penalty + old.reduce((n, o) => n + o.penalty, 0));
  const [entry] = await q.query<{ id: number }>("INSERT INTO conduct_entries (user_id,amount,reason,given_by) VALUES ($1,$2,$3,$4) RETURNING id", [
    c.user_id, total, `คำพิพากษา${no(c)}: ${OFFENCES[c.offence].label}`, c.judge_id,
  ]);
  await q.query("UPDATE cases SET conduct_id=$2 WHERE id=$1", [c.id, entry!.id]);
  await log(q, c.id, "enforce", `หักความประพฤติ ${total} คะแนน`, old.length ? "รวมโทษเดิมที่รอการลงโทษไว้" : "");
  await audit(q, { actorId: c.judge_id, source: "system", action: "court.enforce", targetId: c.user_id, detail: { item: no(c), result: `-${total} คะแนน`, reason: OFFENCES[c.offence].label } });
  await close(q, c, "guilty");
  mail.push({ to: c.user_id, text: `${no(c)} ปิดแล้ว หักความประพฤติ ${total} คะแนน` });
}

const SUMMONS = (c: Case): Mail => ({ to: c.user_id, text: `หมายเรียก ${no(c)} ข้อหา${OFFENCES[c.offence].label} เข้าเว็บหน้าคดีของฉันภายใน 2 วัน`, detail: "กดรับทราบ อ่านสิทธิ์ แล้วเลือกปฏิเสธหรือรับสารภาพ ถ้าเงียบ ศาลตัดสินลับหลังได้" });

async function toCourt(q: Queryable, c: Case, mail: Mail[]) {
  await move(q, c, "accept");
  const [u] = await q.query<{ name: string }>("SELECT COALESCE(a.username,u.discord_name) AS name FROM users u LEFT JOIN roblox_accounts a ON a.user_id=u.id WHERE u.id=$1", [c.user_id]);
  mail.push({ owners: "⚖️ **มีคดีขึ้นศาล รอคุณรับฟ้องและนัดวัน**", text: `${no(c)}\nข้อหา: ${OFFENCES[c.offence].label}\nผู้ถูกกล่าวหา: ${u!.name}\nคำให้การ: ${c.plea === "confess" ? "รับสารภาพ" : "ปฏิเสธ"}` });
  mail.push({ to: c.user_id, text: `${no(c)} อัยการสั่งฟ้องแล้ว รอศาลนัดวัน` });
}

async function deliver(deps: CourtDeps, mail: Mail[]): Promise<void> {
  for (const m of mail) {
    if ("owners" in m) await tellOwners(deps, "courtdesk", m.owners, m.text);
    else await notify(deps, m.to, m.text, m.detail);
  }
}

// ---------- เปิดคดี ----------
/** ระบบเปิดคดี หรือแนบเหตุเพิ่มในคดีเดิมที่ยังไม่จบ คืน true เมื่อบันทึกเหตุนี้แล้ว */
export async function openCase(deps: CourtDeps, userId: number, offence: Offence, ref: string, evidence: string): Promise<boolean> {
  const access = await loadAccess(deps.db, userId);
  if (!access || access.isOwner || access.isMapOwner || access.status !== "active") return false;
  const mail: Mail[] = [];
  const done = await deps.db.tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`court:${userId}`]);
    if ((await q.query("SELECT 1 FROM case_refs WHERE ref=$1", [ref])).length) return false;
    const [open] = await q.query<Case>("SELECT * FROM cases WHERE user_id=$1 AND offence=$2 AND source='system' AND closed_at IS NULL FOR UPDATE", [userId, offence]);
    let id = open?.id;
    if (open) await log(q, open.id, "evidence", "ระบบแนบเหตุเพิ่ม", evidence);
    else {
      const [n] = await q.query<{ n: number }>("SELECT count(*)::int AS n FROM cases WHERE user_id=$1 AND source='system' AND created_at > now() - interval '1 day'", [userId]);
      if (n!.n >= AUTO_CASE_LIMIT) return false;
      const [c] = await q.query<Case>("INSERT INTO cases (user_id,offence,source,stage) VALUES ($1,$2,'system','summons') RETURNING *", [userId, offence]);
      id = c!.id;
      await log(q, id, "detect", "ผู้ช่วยตรวจการอัตโนมัติพบเหตุ", OFFENCES[offence].rule);
      await log(q, id, "evidence", "แนบหลักฐานจากระบบ", evidence);
      await move(q, c!, "summons");
      await audit(q, { actorId: null, source: "system", action: "court.open", targetId: userId, detail: { item: no(c!), reason: OFFENCES[offence].label } });
      mail.push(SUMMONS(c!));
    }
    await q.query("INSERT INTO case_refs (ref,case_id,user_id,offence) VALUES ($1,$2,$3,$4)", [ref, id, userId, offence]);
    return true;
  });
  await deliver(deps, mail);
  return done;
}

export const complaintSchema = z.object({ userId: z.number().int().positive(), offence: z.enum(COMPLAINT_OFFENCES), text: z.string().trim().min(30).max(1000) });
export async function complain(deps: CourtDeps, a: Access, input: z.infer<typeof complaintSchema>): Promise<{ id: number }> {
  if (a.status !== "active") throw new ActionError(403, "บัญชียังไม่เปิดใช้งาน");
  if (input.userId === a.userId) throw new ActionError(400, "ร้องทุกข์ตัวเองไม่ได้");
  const target = await loadAccess(deps.db, input.userId);
  if (!target || target.status !== "active") throw new ActionError(404, "ไม่พบสมาชิก");
  if (target.isOwner || target.isMapOwner) throw new ActionError(409, "เรื่องของเจ้าของให้คุยกับเจ้าของโดยตรง ศาลนี้รับไม่ได้");
  return deps.db.tx(async (q) => {
    await q.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`complain:${a.userId}`]);
    const [n] = await q.query<{ today: number; same: number }>(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 day')::int AS today, count(*) FILTER (WHERE user_id=$2 AND closed_at IS NULL)::int AS same FROM cases WHERE complainant_id=$1`,
      [a.userId, input.userId],
    );
    if (n!.same) throw new ActionError(409, "คุณมีเรื่องร้องทุกข์คนนี้ที่ยังไม่จบ");
    if (n!.today >= COMPLAINT_LIMIT) throw new ActionError(429, `ร้องทุกข์ได้วันละ ${COMPLAINT_LIMIT} เรื่อง`);
    const [c] = await q.query<Case>("INSERT INTO cases (user_id,offence,source,complainant_id,stage) VALUES ($1,$2,'complaint',$3,'screen') RETURNING *", [input.userId, input.offence, a.userId]);
    await log(q, c!.id, "detect", "มีผู้ร้องทุกข์", "", a.userId, true);
    await log(q, c!.id, "evidence", "คำร้องทุกข์", input.text);
    await move(q, c!, "screen");
    await audit(q, { actorId: a.userId, source: "web", action: "court.complain", targetId: input.userId, detail: { item: no(c!), reason: OFFENCES[input.offence].label } });
    return { id: c!.id };
  });
}

// ---------- สิทธิ์ ----------
type Hat = Record<Actor, boolean>;
function hats(c: Case, a: Access, target: Access): Hat {
  const accused = a.userId === c.user_id, lawyer = a.userId === c.lawyer_id;
  const free = a.status === "active" && !accused && !lawyer && a.userId !== c.complainant_id;
  const staff = free && (a.isOwner || (a.level >= COURT_STAFF_LEVEL && outranks(a, target)));
  return {
    accused, lawyer, defence: accused || lawyer, staff,
    prosecutor: staff && (a.isOwner || (a.userId !== c.investigator_id && (!c.prosecutor_id || c.prosecutor_id === a.userId))),
    judge: staff && (a.isOwner || (a.level >= JUDGE_LEVEL && a.userId !== c.investigator_id && a.userId !== c.prosecutor_id && (!c.judge_id || c.judge_id === a.userId))),
    supreme: free && a.isOwner,
  };
}
const allowed = (c: Case, h: Hat): Choice[] => {
  const s = stageOf(c.stage);
  return s.choices.filter((x) => h[x.by ?? (s.who as Actor)] && !(x.key === "postpone" && c.postponed));
};

// ---------- เดินคดี ----------
export const actSchema = z.object({
  stage: z.string().max(20),
  choice: z.string().max(20),
  text: z.string().trim().max(1500).default(""),
  userId: z.number().int().positive().optional(),
  at: z.iso.datetime({ offset: true }).optional(),
  roomId: z.string().max(25).optional(),
  penalty: z.number().int().min(1).max(100).optional(),
});

export async function act(deps: CourtDeps, a: Access, id: number, input: z.infer<typeof actSchema>): Promise<void> {
  const rooms = input.choice === "set" ? await deps.rooms() : [];
  const mail: Mail[] = [];
  await deps.db.tx(async (q) => {
    const [c] = await q.query<Case>("SELECT * FROM cases WHERE id=$1 FOR UPDATE", [id]);
    const target = c && (await loadAccess(q, c.user_id));
    if (!c || !target) throw new ActionError(404, "ไม่พบคดี");
    const h = hats(c, a, target);
    if (!Object.values(h).some(Boolean) || (h.accused && c.stage === "screen")) throw new ActionError(404, "ไม่พบคดี");
    if (c.stage !== input.stage) throw new ActionError(409, "คดีเดินไปขั้นอื่นแล้ว โหลดหน้าใหม่");
    const choice = allowed(c, h).find((x) => x.key === input.choice);
    if (!choice) throw new ActionError(403, "คุณไม่มีหน้าที่ในขั้นนี้");
    if (choice.text && input.text.length < choice.text.min) throw new ActionError(400, `${choice.text.label}: พิมพ์อย่างน้อย ${choice.text.min} ตัวอักษร`);
    const from = c.stage;
    const set = (sql: string, ...values: unknown[]) => q.query(`UPDATE cases SET ${sql} WHERE id=$1`, [c.id, ...values]);
    const note = (title: string, text = choice.text ? input.text : "", hidden = false) => log(q, c.id, from, title, text, a.userId, hidden);
    const penalty = () => {
      if (!input.penalty) throw new ActionError(400, "ใส่คะแนนที่จะหัก 1 ถึง 100");
      return input.penalty;
    };

    switch (`${from}:${choice.key}`) {
      case "screen:take":
        await note("รับเรื่องร้องทุกข์");
        await move(q, c, "summons");
        mail.push(SUMMONS(c), { to: c.complainant_id!, text: `${no(c)} ที่คุณร้องทุกข์ รับเรื่องแล้ว` });
        break;
      case "screen:refuse":
        await note("ไม่รับเรื่องร้องทุกข์");
        await close(q, c, "dismissed");
        if (c.complainant_id) mail.push({ to: c.complainant_id, text: `${no(c)} ที่คุณร้องทุกข์ไม่ได้รับไว้พิจารณา`, detail: input.text });
        break;
      case "summons:ack":
        await note("รับทราบหมายเรียก");
        await move(q, c, "plea");
        break;
      case "plea:deny":
        await set("plea='deny'");
        await note("ปฏิเสธข้อกล่าวหา");
        await move(q, c, "statement");
        break;
      case "plea:confess":
        await set("plea='confess'");
        await note("รับสารภาพ");
        if (OFFENCES[c.offence].weight === 3) await move(q, c, "statement");
        else {
          c.penalty = confessPenalty(c.offence);
          c.outcome = "guilty";
          await set("penalty=$2", c.penalty);
          await log(q, c.id, "verdict", "ตัดสินทันทีเพราะรับสารภาพ", `ลดโทษครึ่งหนึ่ง เหลือหัก ${c.penalty} คะแนน`);
          await enforce(q, c, mail);
        }
        break;
      case "statement:give":
      case "statement:none":
        await note(choice.key === "give" ? "ส่งคำให้การ" : "ไม่ประสงค์ให้การ");
        await move(q, c, "counsel");
        break;
      case "counsel:self":
        await note("แก้ต่างเอง");
        await move(q, c, "investigate");
        break;
      case "counsel:pick": {
        const l = input.userId ? await loadAccess(q, input.userId) : null;
        if (!l || l.status !== "active") throw new ActionError(404, "ไม่พบสมาชิกที่เลือกเป็นทนาย");
        if (l.userId === c.user_id || l.userId === c.complainant_id) throw new ActionError(409, "เลือกคู่ความเป็นทนายไม่ได้");
        await set("lawyer_id=$2", l.userId);
        await note("ขอแต่งตั้งทนาย");
        await move(q, c, "counselok");
        mail.push({ to: l.userId, text: `มีคนขอให้คุณเป็นทนายใน${no(c)} ตอบรับในเว็บหน้าคดีของฉันภายใน 1 วัน` });
        break;
      }
      case "counselok:accept":
        await note("ทนายรับว่าความ");
        await move(q, c, "investigate");
        mail.push({ to: c.user_id, text: `${no(c)} ทนายของคุณรับว่าความแล้ว` });
        break;
      case "counselok:decline":
        await note("ทนายไม่รับว่าความ");
        await set("lawyer_id=NULL");
        await move(q, c, "counsel");
        mail.push({ to: c.user_id, text: `${no(c)} ทนายที่เลือกไม่รับ เลือกคนใหม่หรือแก้ต่างเองได้` });
        break;
      case "investigate:forward":
        await set("investigator_id=$2", a.userId);
        await note("ส่งสำนวนให้อัยการ");
        await move(q, c, "prosecute");
        break;
      case "investigate:drop":
      case "prosecute:drop":
      case "accept:reject":
        await note(choice.label);
        await dismiss(q, c, mail, input.text);
        break;
      case "prosecute:charge":
        await set("prosecutor_id=$2", a.userId);
        await note("สั่งฟ้อง");
        await toCourt(q, c, mail);
        break;
      case "accept:accept":
        await set("judge_id=$2", a.userId);
        await note("ศาลประทับรับฟ้อง");
        await move(q, c, "schedule");
        break;
      case "schedule:set": {
        const at = new Date(input.at ?? 0).getTime();
        if (at < Date.now() + 15 * 60_000 || at > Date.now() + 30 * 86_400_000) throw new ActionError(400, "นัดได้ตั้งแต่ 15 นาทีข้างหน้าถึง 30 วัน");
        const room = input.roomId ? rooms.find((r) => r.id === input.roomId) : { id: null, name: "ในแมพ" };
        if (!room) throw new ActionError(400, "ไม่พบห้องเสียงที่เลือก");
        const iso = new Date(at).toISOString();
        await set("hearing_at=$2, room_id=$3, room_name=$4, reminded_at=NULL, judge_id=COALESCE(judge_id,$5)", iso, room.id, room.name, a.userId);
        await note("ออกหมายนัดพิจารณา", `${when(iso)} น. ห้อง ${room.name}`);
        await move(q, c, "confirm", Math.min(24, (at - Date.now()) / 3600_000));
        const detail = `${when(iso)} น. ห้อง ${room.name}${room.id ? ` https://discord.com/channels/${deps.guildId}/${room.id}` : ""}`;
        const people = new Set([c.user_id, c.lawyer_id, c.complainant_id, c.prosecutor_id, c.judge_id ?? a.userId].filter((x): x is number => !!x));
        for (const to of people) mail.push({ to, text: `หมายนัดพิจารณา ${no(c)} ข้อหา${OFFENCES[c.offence].label} ดูวันเวลาบนเว็บ`, detail });
        mail.push({ owners: "⚖️ **นัดพิจารณาคดี**", text: `${no(c)} ข้อหา ${OFFENCES[c.offence].label}\n${detail}` });
        break;
      }
      case "confirm:ok":
        await note("ยืนยันมาตามนัด");
        await waitForHearing(q, c);
        break;
      case "confirm:postpone":
        await set("postponed=true, hearing_at=NULL, room_id=NULL, room_name=NULL");
        await note("ขอเลื่อนนัด");
        await move(q, c, "schedule");
        if (c.judge_id) mail.push({ to: c.judge_id, text: `${no(c)} ผู้ถูกกล่าวหาขอเลื่อนนัด กำหนดวันใหม่ได้ที่หน้างานศาล`, detail: input.text });
        break;
      case "opening:open":
        if (new Date(c.hearing_at!).getTime() > Date.now() + 15 * 60_000) throw new ActionError(409, "เปิดศาลได้ตั้งแต่ 15 นาทีก่อนเวลานัด");
        await note("เปิดศาล");
        await move(q, c, "checkin");
        mail.push({ to: c.user_id, text: `${no(c)} เปิดศาลแล้ว กดรายงานตัวบนเว็บ` });
        break;
      case "checkin:here":
        await note("ผู้ถูกกล่าวหามาศาล");
        await move(q, c, "charge");
        break;
      case "checkin:absent":
        if (Date.now() < new Date(c.hearing_at!).getTime() + 10 * 60_000) throw new ActionError(409, "ต้องรอให้เลยเวลานัด 10 นาทีก่อน ถึงพิจารณาลับหลังได้");
        await note("ผู้ถูกกล่าวหาไม่มาศาล", "พิจารณาลับหลัง");
        await move(q, c, "charge");
        break;
      case "charge:read":
        await note("อ่านคำฟ้อง", `ข้อหา${OFFENCES[c.offence].label}`);
        await move(q, c, "courtplea");
        break;
      case "courtplea:confess":
      case "courtplea:deny":
        await set("plea=$2", choice.key);
        await note(choice.label);
        await move(q, c, choice.key === "confess" ? "closing" : "prosecution");
        break;
      case "courtplea:skip":
      case "prosecution:done":
      case "prosecution:skip":
      case "defence:done":
      case "defence:skip":
      case "closing:done":
      case "closing:skip": {
        // คนที่มาศาลต้องได้พูดก่อน ตุลาการข้ามแทนได้เมื่อรอครบ 3 นาที หรือเจ้าตัวไม่มาศาล
        if (choice.key === "skip" && from !== "prosecution") {
          const [wait] = await q.query("SELECT 1 FROM cases WHERE id=$1 AND stage_at > now() - interval '3 minutes' AND NOT EXISTS (SELECT 1 FROM case_events WHERE case_id=$1 AND title='ผู้ถูกกล่าวหาไม่มาศาล')", [c.id]);
          if (wait) throw new ActionError(409, "รอผู้ถูกกล่าวหาหรือทนายพูดก่อน ข้ามได้เมื่อครบ 3 นาที");
        }
        await note(choice.label);
        if (from === "prosecution" && choice.key === "done" && !c.prosecutor_id) await set("prosecutor_id=$2", a.userId);
        const next = { courtplea: "prosecution", prosecution: "defence", defence: "closing", closing: "deliberate" } as const;
        await move(q, c, next[from as keyof typeof next]);
        break;
      }
      case "deliberate:done":
        await note("ปรึกษาคดี", input.text, true);
        await move(q, c, "verdict");
        break;
      case "verdict:guilty":
      case "verdict:probation":
      case "verdict:acquit": {
        const guilty = choice.key !== "acquit";
        const p = guilty ? penalty() : 0;
        const outcome = choice.key === "acquit" ? "acquitted" : choice.key;
        await set("outcome=$2, penalty=$3", outcome, p);
        await note(`คำพิพากษา: ${choice.label}${guilty ? ` ${p} คะแนน` : ""}`);
        await audit(q, { actorId: a.userId, source: "web", action: "court.verdict", targetId: c.user_id, detail: { item: no(c), result: `${choice.label}${guilty ? ` ${p} คะแนน` : ""}`, reason: input.text } });
        if (guilty) {
          await move(q, c, "appeal");
          mail.push({ to: c.user_id, text: `${no(c)} ศาลตัดสินแล้ว: ${choice.label} ${p} คะแนน อุทธรณ์ได้ภายใน 3 วัน`, detail: input.text });
        } else {
          await close(q, c, "acquitted");
          mail.push({ to: c.user_id, text: `${no(c)} ศาลยกฟ้อง ไม่มีโทษ`, detail: input.text });
        }
        if (c.complainant_id) mail.push({ to: c.complainant_id, text: `${no(c)} ที่คุณร้องทุกข์ ศาลตัดสินแล้ว: ${choice.label}` });
        break;
      }
      case "appeal:accept":
        await note("ยอมรับคำพิพากษา");
        await enforce(q, c, mail);
        break;
      case "appeal:appeal":
        await note("ยื่นอุทธรณ์");
        await move(q, c, "supreme");
        mail.push({ owners: "⚖️ **มีอุทธรณ์ถึงศาลสูงสุด**", text: `${no(c)} ข้อหา ${OFFENCES[c.offence].label}\nโทษเดิม ${c.penalty} คะแนน` });
        break;
      case "supreme:uphold":
      case "supreme:change":
        if (choice.key === "change") {
          c.penalty = penalty();
          await set("penalty=$2", c.penalty);
        }
        await note(`ศาลสูงสุด: ${choice.label} หัก ${c.penalty} คะแนน`);
        await enforce(q, c, mail);
        break;
      case "supreme:reverse":
        await set("penalty=0");
        await note("ศาลสูงสุด: กลับคำพิพากษา ยกฟ้อง");
        await close(q, c, "acquitted");
        mail.push({ to: c.user_id, text: `${no(c)} ศาลสูงสุดยกฟ้อง ไม่มีโทษ`, detail: input.text });
        break;
      default:
        throw new ActionError(400, "คำสั่งไม่ถูกต้อง");
    }
    if (h.staff && !["deliberate", "verdict"].includes(from))
      await audit(q, { actorId: a.userId, source: "web", action: "court.act", targetId: c.user_id, detail: { item: no(c), result: `${stageOf(from).label}: ${choice.label}` } });
  });
  await deliver(deps, mail);
}

async function waitForHearing(q: Queryable, c: Case) {
  await move(q, c, "opening", Math.max(0, (new Date(c.hearing_at!).getTime() - Date.now()) / 3600_000) + stageOf("opening").hours!);
}

/** ครบกำหนดแล้วไม่มีใครทำอะไร */
async function expire(q: Queryable, c: Case, mail: Mail[]): Promise<void> {
  const late = (title: string, text = "") => log(q, c.id, c.stage, title, text);
  switch (c.stage) {
    case "summons":
    case "plea":
      c.plea = "silent";
      c.penalty = OFFENCES[c.offence].penalty;
      await q.query("UPDATE cases SET plea='silent', outcome='guilty', penalty=$2 WHERE id=$1", [c.id, c.penalty]);
      await log(q, c.id, "verdict", "ตัดสินลับหลังเพราะไม่ตอบหมายเรียก", `หัก ${c.penalty} คะแนน`);
      await move(q, c, "appeal");
      mail.push({ to: c.user_id, text: `${no(c)} ครบกำหนดหมายเรียก ตัดสินลับหลังหัก ${c.penalty} คะแนน อุทธรณ์ได้ภายใน 3 วัน` });
      return;
    case "statement":
      await late("ครบกำหนด ถือว่าไม่ประสงค์ให้การ");
      return move(q, c, "counsel");
    case "counsel":
    case "counselok":
      await late("ครบกำหนด ถือว่าแก้ต่างเอง");
      await q.query("UPDATE cases SET lawyer_id=NULL WHERE id=$1", [c.id]);
      return move(q, c, "investigate");
    case "investigate":
      await late("ครบกำหนด ระบบส่งสำนวนให้อัยการ");
      return move(q, c, "prosecute");
    case "confirm":
      await late("ไม่ตอบ ถือว่ายืนยันวันนัด");
      return waitForHearing(q, c);
    case "appeal":
      await late("พ้นกำหนดอุทธรณ์ คดีถึงที่สุด");
      return enforce(q, c, mail);
    case "supreme":
      await late("ครบกำหนด ยืนตามคำพิพากษาเดิม");
      return enforce(q, c, mail);
    default:
      // เจ้าหน้าที่ปล่อยเกินกำหนด ผู้ถูกกล่าวหาต้องไม่เสียประโยชน์
      await late("ครบกำหนด เจ้าหน้าที่ไม่ดำเนินการ");
      return dismiss(q, c, mail, "เจ้าหน้าที่ไม่ดำเนินการภายในกำหนด");
  }
}

/** งานเบื้องหลัง: คดีที่ครบกำหนด และเตือนก่อนขึ้นศาล 1 ชั่วโมง */
export async function courtTick(deps: CourtDeps): Promise<void> {
  const due = await deps.db.query<{ id: number }>("SELECT id FROM cases WHERE closed_at IS NULL AND due_at < now() ORDER BY due_at LIMIT 20");
  for (const { id } of due) {
    const mail: Mail[] = [];
    await deps.db.tx(async (q) => {
      const [c] = await q.query<Case>("SELECT * FROM cases WHERE id=$1 AND closed_at IS NULL AND due_at < now() FOR UPDATE SKIP LOCKED", [id]);
      if (c) await expire(q, c, mail);
    });
    await deliver(deps, mail);
  }
  const soon = await deps.db.query<Case>(
    `UPDATE cases SET reminded_at=now() WHERE closed_at IS NULL AND reminded_at IS NULL AND stage IN ('confirm','opening') AND hearing_at BETWEEN now() AND now() + interval '1 hour' RETURNING *`,
  );
  for (const c of soon) {
    const detail = `${when(c.hearing_at!)} น. ห้อง ${c.room_name}`;
    await deliver(deps, [...new Set([c.user_id, c.lawyer_id, c.prosecutor_id, c.judge_id])].filter((x): x is number => !!x).map((to) => ({ to, text: `${no(c)} จะขึ้นศาลภายใน 1 ชั่วโมง`, detail })));
  }
}

// ---------- อ่าน ----------
const NAME = (id: string) => `(SELECT COALESCE(r.username,n.discord_name) FROM users n LEFT JOIN roblox_accounts r ON r.user_id=n.id WHERE n.id=${id})`;
const LIST = `SELECT c.*, ${NAME("c.user_id")} AS accused, ${NAME("c.lawyer_id")} AS lawyer, ${NAME("c.judge_id")} AS judge FROM cases c`;
type Listed = Case & { accused: string; lawyer: string | null; judge: string | null };

const summary = (c: Listed, h?: Hat) => ({
  id: c.id, number: caseNumber(c.id, c.created_at), offence: c.offence, source: c.source, stage: c.stage, dueAt: c.due_at, accused: c.accused, accusedId: c.user_id, lawyer: c.lawyer, judge: c.judge,
  plea: c.plea, hearingAt: c.hearing_at, room: c.room_name, roomId: c.room_id, outcome: c.stage === "closed" || ["appeal", "supreme"].includes(c.stage) ? c.outcome : null, penalty: c.penalty,
  createdAt: c.created_at, closedAt: c.closed_at, choices: h ? allowed(c, h).map((x) => x.key) : [],
});

export async function myCases(db: Db, a: Access) {
  const rows = await db.query<Listed>(`${LIST} WHERE c.user_id=$1 AND c.stage<>'screen' AND NOT (c.source='complaint' AND c.outcome='dismissed' AND c.plea IS NULL) OR c.lawyer_id=$1 OR c.complainant_id=$1 ORDER BY c.closed_at IS NOT NULL, c.id DESC LIMIT 40`, [a.userId]);
  return rows.map((c) => ({ ...summary(c, hats(c, a, a)), part: c.user_id === a.userId ? "accused" as const : c.lawyer_id === a.userId ? "lawyer" as const : "complainant" as const }));
}

const isStaff = (a: Access) => a.status === "active" && (a.isOwner || a.level >= COURT_STAFF_LEVEL);
export async function courtDesk(db: Db, a: Access) {
  if (!isStaff(a)) throw new ActionError(403, `งานสอบสวนและศาลใช้ได้เฉพาะลำดับ ${COURT_STAFF_LEVEL} ขึ้นไป`);
  const [rows, [state]] = await Promise.all([
    db.query<Listed>(`${LIST} WHERE c.closed_at IS NULL OR c.closed_at > now() - interval '30 days' ORDER BY c.closed_at IS NOT NULL, c.due_at NULLS LAST, c.id DESC LIMIT 200`),
    db.query<{ pausedUntil: string | null }>(`SELECT CASE WHEN paused_until > now() THEN paused_until END AS "pausedUntil" FROM court_state`),
  ]);
  const open = [...new Set(rows.filter((c) => !c.closed_at).map((c) => c.user_id))];
  const targets = new Map(await Promise.all(open.map(async (id) => [id, await loadAccess(db, id)] as const)));
  // คดีของตัวเองดูได้ที่หน้าคดีของฉันเท่านั้น
  const cases = rows.filter((c) => ![c.user_id, c.lawyer_id, c.complainant_id].includes(a.userId)).map((c) => {
    const target = c.closed_at ? null : targets.get(c.user_id);
    return summary(c, target ? hats(c, a, target) : undefined);
  });
  return { cases, pausedUntil: state!.pausedUntil, canPause: a.isOwner || a.level >= JUDGE_LEVEL };
}

/** กระดานนัดศาล ทุกคนเห็นเฉพาะคดีที่ศาลรับแล้ว */
export async function docket(db: Db) {
  const [upcoming, results] = await Promise.all([
    db.query<Listed>(`${LIST} WHERE c.closed_at IS NULL AND c.hearing_at IS NOT NULL AND c.stage NOT IN ('appeal','supreme') ORDER BY c.hearing_at LIMIT 20`),
    db.query<Listed>(`${LIST} WHERE c.closed_at IS NOT NULL AND c.outcome IN ('guilty','probation','acquitted') ORDER BY c.closed_at DESC LIMIT 10`),
  ]);
  return { upcoming: upcoming.map((c) => summary(c)), results: results.map((c) => summary(c)) };
}

export async function caseDetail(db: Db, a: Access, id: number) {
  const [c] = await db.query<Listed>(`${LIST} WHERE c.id=$1`, [id]);
  const target = c && (await loadAccess(db, c.user_id));
  if (!c || !target) throw new ActionError(404, "ไม่พบคดี");
  const h = hats(c, a, target);
  const party = h.accused || h.lawyer;
  // คู่ความไม่เห็นบันทึกภายใน แม้จะเป็นเจ้าหน้าที่ และผู้ถูกกล่าวหาไม่เห็นเรื่องที่ยังไม่รับ
  const staff = isStaff(a) && !party && a.userId !== c.complainant_id;
  const hidden = h.accused && c.source === "complaint" && !c.plea && (c.stage === "screen" || c.outcome === "dismissed");
  if (hidden || !(staff || party || a.userId === c.complainant_id)) throw new ActionError(404, "ไม่พบคดี");
  const events = await db.query<{ id: number; stage: string; title: string; text: string; by: string | null; createdAt: string; private: boolean }>(
    `SELECT e.id, e.stage, e.title, e.text, ${NAME("e.actor_id")} AS by, e.created_at AS "createdAt", e.private FROM case_events e WHERE e.case_id=$1 AND ($2 OR NOT e.private) ORDER BY e.id`,
    [id, staff],
  );
  return { ...summary(c, h), rule: OFFENCES[c.offence].rule, suggested: OFFENCES[c.offence].penalty, postponed: c.postponed, events };
}

export async function people(db: Db, a: Access, text: string) {
  if (a.status !== "active") throw new ActionError(403, "บัญชียังไม่เปิดใช้งาน");
  return db.query<{ id: number; name: string; discordId: string | null; avatar: string | null }>(
    `SELECT u.id, COALESCE(r.username,u.discord_name) AS name, u.discord_id AS "discordId", u.avatar FROM users u LEFT JOIN roblox_accounts r ON r.user_id=u.id
      WHERE u.status='active' AND u.id<>$1 AND (r.username ILIKE $2 OR u.discord_name ILIKE $2) ORDER BY 2 LIMIT 8`,
    [a.userId, `%${text.replace(/[\\%_]/g, "\\$&")}%`],
  );
}

export async function pauseWatch(db: Db, a: Access, hours: number): Promise<void> {
  if (a.status !== "active" || !(a.isOwner || a.level >= JUDGE_LEVEL)) throw new ActionError(403, `พักการตรวจได้เฉพาะลำดับ ${JUDGE_LEVEL} ขึ้นไป`);
  await db.query("UPDATE court_state SET paused_until = CASE WHEN $1::int > 0 THEN now() + $1::int * interval '1 hour' END", [hours]);
  await audit(db, { actorId: a.userId, source: "web", action: "court.pause", detail: { result: hours ? `พัก ${hours} ชั่วโมง` : "กลับมาตรวจ" } });
}

/** ห้องเสียงใน Discord ที่ใช้นัดได้ ไม่รวมห้องนับจำนวนสมาชิก ห้องศาลขึ้นก่อน (จำไว้ 1 นาที) */
export function voiceRooms(botToken: string, guildId: string): () => Promise<Room[]> {
  let cache: { at: number; rooms: Room[] } | null = null;
  return async () => {
    if (!botToken || !guildId) return [];
    if (cache && Date.now() - cache.at < 60_000) return cache.rooms;
    const res = await fetch(`https://discord.com/api/v10/guilds/${guildId}/channels`, { headers: { authorization: `Bot ${botToken}` }, signal: AbortSignal.timeout(8_000) });
    if (!res.ok) throw new ActionError(502, "โหลดห้องเสียงจาก Discord ไม่ได้ ลองใหม่");
    const all = (await res.json()) as { id: string; name: string; type: number; position: number }[];
    cache = { at: Date.now(), rooms: all.filter((r) => (r.type === 2 || r.type === 13) && !/:\s*[\d,]+\s*$/.test(r.name)).sort((x, y) => Number(y.name === COURT_ROOM) - Number(x.name === COURT_ROOM) || x.position - y.position).map(({ id, name }) => ({ id, name })) };
    return cache.rooms;
  };
}
