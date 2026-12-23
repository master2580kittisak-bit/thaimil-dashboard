/** สองห้องใน Discord: การเงิน และภารกิจกับกระดานนัดศาล แสดงบางส่วนโดยตั้งใจ ตัวเลขและชื่อเต็มอยู่บนเว็บ */
import type { Db } from "../db/index.js";
import { caseNumber, missionsOf, OFFENCES, OUTCOME, type Offence } from "./courtRules.js";
import { esc } from "./gameFeed.js";

/** 71,000,000 เป็น 71,xxx,xxx */
export const maskMoney = (n: number) => Math.floor(n).toLocaleString("en-US").replace(/,\d{3}/g, ",xxx").replace(/^\d{2,3}$/, (d) => d[0] + "x".repeat(d.length - 1));
export const maskName = (name: string) => esc(name.slice(0, 2)) + "•••";

const button = (baseUrl: string, label: string, emoji: string, page: string) => ({ type: 2, style: 5, label, emoji: { name: emoji }, url: `${baseUrl}/?page=${page}` });
const stamp = (at: string | Date, style: string) => `<t:${Math.floor(new Date(at).getTime() / 1000)}:${style}>`;

export async function renderFinance(db: Db, baseUrl: string) {
  const [[t], [week], rates, last] = await Promise.all([
    db.query<{ balance: number; weekly: number; next: string }>("SELECT balance::float8 AS balance, weekly::float8 AS weekly, next_at AS next FROM treasury"),
    db.query<{ n: number }>("SELECT count(DISTINCT to_id)::int AS n FROM fund_entries WHERE kind='salary' AND status='done' AND done_at > (SELECT next_at - interval '7 days' FROM treasury)"),
    db.query<{ low: number; high: number }>("SELECT min(amount)::int AS low, max(amount)::int AS high FROM salary_rates"),
    db.query<{ name: string; amount: number; kind: string; at: string }>("SELECT to_name AS name, amount::float8 AS amount, kind, done_at AS at FROM fund_entries WHERE status='done' AND kind IN ('salary','bonus') ORDER BY id DESC LIMIT 5"),
  ]);
  return {
    allowed_mentions: { parse: [] as string[] },
    embeds: [{
      title: "💰 เงินเดือนและกองทุน",
      description: "ห้องนี้แสดงบางส่วนเท่านั้น ยอดของคุณ เงื่อนไขเพิ่มเงินเดือน และใบเสร็จอยู่บนเว็บ",
      color: 0xe4bb5b,
      fields: [
        { name: "กองทุนหลัก", value: `${maskMoney(t!.balance)} บาท`, inline: true },
        { name: "งบงวดถัดไป", value: `${maskMoney(t!.weekly)} บาท\n${stamp(t!.next, "F")}\n${stamp(t!.next, "R")}`, inline: true },
        { name: "รับเงินเดือนงวดนี้แล้ว", value: `${week!.n} คน`, inline: true },
        { name: "ฐานเงินเดือนต่องวด", value: `ต่ำสุด ${maskMoney(rates[0]!.low)} ถึงสูงสุด ${maskMoney(rates[0]!.high)} บาท\nบวกเงินประจำตำแหน่งและผลงาน 7 วัน` },
        { name: "จ่ายล่าสุด", value: last.length ? last.map((l) => `${stamp(l.at, "d")} ${maskName(l.name)} ${l.kind === "salary" ? "เงินเดือน" : "เงินช่วยเหลือ"} ${maskMoney(l.amount)} บาท`).join("\n") : "ยังไม่มีรายการ" },
        { name: "ทำบนเว็บเท่านั้น", value: "ดูยอดเต็ม บันทึกใบเสร็จ ชี้แจงรายการที่ถูกตรวจ และดูว่าทำอะไรแล้วได้เงินเดือนเพิ่ม" },
      ],
      footer: { text: "เงินในเกมเท่านั้น แลกเป็นเงินจริงไม่ได้" },
    }],
    components: [{ type: 1, components: [button(baseUrl, "เงินเดือนของฉัน", "💵", "salary"), button(baseUrl, "บัญชีเงินในเกม", "🏦", "bank"), button(baseUrl, "กองทุน (800+)", "🏛️", "treasury")] }],
  };
}

export async function renderCourt(db: Db, baseUrl: string) {
  const [[d], [n], hearings, results] = await Promise.all([
    db.query<{ day: string }>("SELECT (now() AT TIME ZONE 'Asia/Bangkok')::date::text AS day"),
    db.query<{ accused: number; staff: number; court: number }>(
      `SELECT count(*) FILTER (WHERE stage IN ('summons','plea','statement','counsel','counselok'))::int AS accused, count(*) FILTER (WHERE stage IN ('screen','investigate','prosecute'))::int AS staff,
              count(*) FILTER (WHERE stage NOT IN ('summons','plea','statement','counsel','counselok','screen','investigate','prosecute'))::int AS court FROM cases WHERE closed_at IS NULL`),
    db.query<{ id: number; created_at: string; offence: Offence; name: string; hearing_at: string; room_id: string | null }>(
      `SELECT c.id, c.created_at, c.offence, COALESCE(a.username,u.discord_name) AS name, c.hearing_at, c.room_id FROM cases c JOIN users u ON u.id=c.user_id LEFT JOIN roblox_accounts a ON a.user_id=u.id
        WHERE c.closed_at IS NULL AND c.hearing_at IS NOT NULL AND c.stage NOT IN ('appeal','supreme') ORDER BY c.hearing_at LIMIT 5`),
    db.query<{ id: number; created_at: string; offence: Offence; outcome: string }>("SELECT id, created_at, offence, outcome FROM cases WHERE closed_at IS NOT NULL AND outcome IN ('guilty','probation','acquitted') ORDER BY closed_at DESC LIMIT 5"),
  ]);
  const set = missionsOf(d!.day);
  return {
    allowed_mentions: { parse: [] as string[] },
    embeds: [
      {
        title: "📋 คำสั่งประจำวันถึงกำลังพลทุกนาย",
        description: [...set.daily.map((m) => `**${m.title}** +${m.points} คะแนน\n${m.hint}`), `**ทั้งสัปดาห์: ${set.weekly.title}** +${set.weekly.points} คะแนน\n${set.weekly.hint}`].join("\n\n"),
        color: 0x4e8046,
        footer: { text: "ระบบนับและให้คะแนนเอง เปลี่ยนชุดใหม่ทุกเที่ยงคืน รายงานตัวได้บนเว็บเท่านั้น" },
      },
      {
        title: "⚖️ กระดานนัดศาลทหาร",
        color: 0xe4bb5b,
        fields: [
          { name: "รอผู้ถูกกล่าวหา", value: `${n!.accused} คดี`, inline: true },
          { name: "รอสอบสวนและอัยการ", value: `${n!.staff} คดี`, inline: true },
          { name: "ชั้นศาล", value: `${n!.court} คดี`, inline: true },
          { name: "นัดพิจารณา", value: hearings.length ? hearings.map((h) => `${stamp(h.hearing_at, "f")} คดีที่ ${caseNumber(h.id, h.created_at)} ${OFFENCES[h.offence].label} (${maskName(h.name)}) ${h.room_id ? `<#${h.room_id}>` : "ในแมพ"}`).join("\n") : "ยังไม่มีนัด" },
          { name: "คำพิพากษาล่าสุด", value: results.length ? results.map((r) => `คดีที่ ${caseNumber(r.id, r.created_at)} ${OFFENCES[r.offence].label}: ${OUTCOME[r.outcome]}`).join("\n") : "ยังไม่มี" },
        ],
        footer: { text: "ชื่อเต็ม สำนวน และการตอบหมายเรียกอยู่บนเว็บ ไม่ตอบใน 2 วัน ศาลตัดสินลับหลังได้" },
      },
    ],
    components: [{ type: 1, components: [button(baseUrl, "ภารกิจและรายงานตัว", "📋", "missions"), button(baseUrl, "คดีของฉัน", "⚖️", "court"), button(baseUrl, "งานสอบสวน (800+)", "🔎", "courtdesk")] }],
  };
}
