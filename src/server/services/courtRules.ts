/** กติกาศาลทหารและภารกิจ ใช้ร่วมกันทั้งเว็บและเซิร์ฟเวอร์ (ห้าม import อะไรในไฟล์นี้) */

export const COURT_STAFF_LEVEL = 800;
export const JUDGE_LEVEL = 900;
/** คดีที่ระบบเปิดเองต่อคนต่อ 24 ชั่วโมง */
export const AUTO_CASE_LIMIT = 2;
export const COMPLAINT_LIMIT = 2;
export const APPEAL_HOURS = 72;
export const PROBATION_DAYS = 30;

/** weight: 1 เบา 2 กลาง 3 ร้ายแรง (ร้ายแรงรับสารภาพแล้วก็ยังต้องขึ้นศาล) */
export const OFFENCES = {
  friendly: { label: "ยิงพวกเดียวกัน", weight: 2, penalty: 10, rule: "สังหารคนสังกัดเดียวกัน 2 ครั้งใน 10 นาที" },
  hunt: { label: "ตามสังหารคนเดิมซ้ำ", weight: 2, penalty: 10, rule: "สังหารคนเดิม 4 ครั้งใน 10 นาที" },
  spree: { label: "สังหารต่อเนื่องเกินเหตุ", weight: 1, penalty: 5, rule: "สังหาร 10 ครั้งใน 5 นาที" },
  rearrest: { label: "จับกุมคนเดิมซ้ำโดยไม่สมควร", weight: 1, penalty: 5, rule: "ใส่กุญแจมือคนเดิม 3 ครั้งใน 15 นาที" },
  escape: { label: "หลบหนีการควบคุมตัว", weight: 1, penalty: 5, rule: "ออกจากเกมภายใน 2 นาทีหลังถูกจับ" },
  neglect: { label: "ละเลยหน้าที่", weight: 1, penalty: 5, rule: "ไม่ส่งงานที่ได้รับภายในกำหนด" },
  absent: { label: "ขาดการฝึก", weight: 1, penalty: 5, rule: "สมัครฝึกแล้วไม่มาตามนัด" },
  money: { label: "ผิดวินัยการเงิน", weight: 3, penalty: 20, rule: "ผู้บังคับบัญชายืนยันรายการเงินผิดปกติ" },
  insult: { label: "วาจาหรือกิริยาไม่เหมาะสม", weight: 1, penalty: 5, rule: "" },
  disobey: { label: "ขัดคำสั่งผู้บังคับบัญชา", weight: 2, penalty: 10, rule: "" },
  abuse: { label: "ใช้อำนาจเกินหน้าที่", weight: 2, penalty: 15, rule: "" },
  cheat: { label: "โกงหรือใช้ช่องโหว่ของเกม", weight: 3, penalty: 30, rule: "" },
} as const;
export type Offence = keyof typeof OFFENCES;
/** ข้อหาที่สมาชิกยื่นร้องทุกข์ได้ */
export const COMPLAINT_OFFENCES = ["insult", "disobey", "abuse", "cheat", "friendly", "hunt"] as const satisfies readonly Offence[];

export type Actor = "accused" | "defence" | "lawyer" | "staff" | "prosecutor" | "judge" | "supreme";
export const ACTOR_NAME: Record<Actor | "system", string> = {
  system: "ระบบ", accused: "ผู้ถูกกล่าวหา", defence: "ผู้ถูกกล่าวหาหรือทนาย", lawyer: "ทนาย", staff: "พนักงานสอบสวน (800+)",
  prosecutor: "อัยการทหาร (800+)", judge: "ตุลาการ (900+)", supreme: "ตุลาการสูงสุด (เจ้าของ)",
};

export interface Choice {
  key: string;
  label: string;
  tone?: "danger" | "secondary";
  /** ใครกดได้ ถ้าไม่ใช่คนเดียวกับขั้น */
  by?: Actor;
  /** ต้องพิมพ์ข้อความอย่างน้อยกี่ตัวอักษร */
  text?: { label: string; min: number };
  form?: "lawyer" | "schedule" | "penalty";
}
export interface Stage { key: string; phase: string; label: string; hint: string; who: Actor | "system"; hours: number | null; choices: Choice[] }

const DAY = 24;
const reason = (label: string) => ({ label, min: 10 });
const skip = (label: string): Choice => ({ key: "skip", label, by: "judge", tone: "secondary" });

export const STAGES = [
  { key: "detect", phase: "รับเรื่อง", label: "รับแจ้งเหตุ", hint: "ระบบตรวจพบเหตุ หรือมีผู้ร้องทุกข์", who: "system", hours: null, choices: [] },
  { key: "evidence", phase: "รับเรื่อง", label: "รวบรวมหลักฐาน", hint: "ระบบแนบบันทึกเวลาและเหตุเข้าสำนวน", who: "system", hours: null, choices: [] },
  { key: "screen", phase: "รับเรื่อง", label: "ตรวจรับคำร้องทุกข์", hint: "เฉพาะเรื่องที่มีผู้ร้อง ไม่รับภายใน 3 วันถือว่ายกเรื่อง", who: "staff", hours: 3 * DAY, choices: [
    { key: "take", label: "รับเรื่อง", text: reason("เหตุผลที่รับเรื่อง") }, { key: "refuse", label: "ไม่รับเรื่อง", tone: "danger", text: reason("เหตุผลที่ไม่รับ") }] },
  { key: "summons", phase: "หมายเรียก", label: "รับหมายเรียก", hint: "กดรับทราบก่อนครบกำหนด ถ้าเงียบ ศาลตัดสินลับหลังได้", who: "accused", hours: 2 * DAY, choices: [{ key: "ack", label: "รับทราบหมายเรียก" }] },
  { key: "plea", phase: "หมายเรียก", label: "แจ้งสิทธิ์และให้การ", hint: "มีสิทธิ์ปฏิเสธ มีทนาย และอุทธรณ์ คดีไม่ร้ายแรงที่รับสารภาพลดโทษครึ่งหนึ่ง", who: "accused", hours: 2 * DAY, choices: [
    { key: "deny", label: "ปฏิเสธข้อกล่าวหา" }, { key: "confess", label: "รับสารภาพ", tone: "danger" }] },
  { key: "statement", phase: "สอบสวน", label: "บันทึกคำให้การ", hint: "เล่าเหตุการณ์จากฝั่งของคุณ ไม่ส่งภายในกำหนดถือว่าไม่ประสงค์ให้การ", who: "accused", hours: 2 * DAY, choices: [
    { key: "give", label: "ส่งคำให้การ", text: { label: "คำให้การ", min: 20 } }, { key: "none", label: "ไม่ประสงค์ให้การ", tone: "secondary" }] },
  { key: "counsel", phase: "สอบสวน", label: "แต่งตั้งทนาย", hint: "เลือกเพื่อนสมาชิกเป็นทนาย หรือแก้ต่างเอง", who: "accused", hours: DAY, choices: [
    { key: "pick", label: "เลือกทนาย", form: "lawyer" }, { key: "self", label: "แก้ต่างเอง", tone: "secondary" }] },
  { key: "counselok", phase: "สอบสวน", label: "ทนายตอบรับ", hint: "ทนายไม่ตอบภายใน 1 วัน ถือว่าแก้ต่างเอง", who: "lawyer", hours: DAY, choices: [
    { key: "accept", label: "รับว่าความ" }, { key: "decline", label: "ไม่รับ", tone: "secondary" }] },
  { key: "investigate", phase: "สอบสวน", label: "สอบสวนและทำสำนวน", hint: "ครบ 3 วันระบบส่งสำนวนต่อให้อัยการเอง", who: "staff", hours: 3 * DAY, choices: [
    { key: "forward", label: "ส่งอัยการ", text: reason("สรุปสำนวน") }, { key: "drop", label: "ยุติเรื่อง", tone: "danger", text: reason("เหตุผลที่ยุติ") }] },
  { key: "prosecute", phase: "อัยการ", label: "อัยการสั่งคดี", hint: "ต้องเป็นคนละคนกับผู้สอบสวน ครบ 3 วันไม่สั่ง คดีตกไป", who: "prosecutor", hours: 3 * DAY, choices: [
    { key: "charge", label: "สั่งฟ้อง", text: reason("คำฟ้อง") }, { key: "drop", label: "สั่งไม่ฟ้อง", tone: "danger", text: reason("เหตุผลที่ไม่ฟ้อง") }] },
  { key: "accept", phase: "ชั้นศาล", label: "ศาลตรวจรับฟ้อง", hint: "ครบ 7 วันไม่รับ คดีตกไป", who: "judge", hours: 7 * DAY, choices: [
    { key: "accept", label: "ประทับรับฟ้อง" }, { key: "reject", label: "ไม่รับฟ้อง", tone: "danger", text: reason("เหตุผลที่ไม่รับฟ้อง") }] },
  { key: "schedule", phase: "ชั้นศาล", label: "กำหนดวันนัด", hint: "เลือกวันเวลาและห้องเสียงใน Discord", who: "judge", hours: 7 * DAY, choices: [{ key: "set", label: "ออกหมายนัด", form: "schedule" }] },
  { key: "confirm", phase: "ชั้นศาล", label: "ยืนยันวันนัด", hint: "ขอเลื่อนได้ครั้งเดียว ไม่ตอบถือว่ายืนยัน", who: "accused", hours: DAY, choices: [
    { key: "ok", label: "ยืนยันมาตามนัด" }, { key: "postpone", label: "ขอเลื่อนนัด", tone: "secondary", text: reason("เหตุผลที่ขอเลื่อน") }] },
  { key: "opening", phase: "วันพิจารณา", label: "เปิดศาล", hint: "เปิดได้ตั้งแต่ 15 นาทีก่อนเวลานัด", who: "judge", hours: 7 * DAY, choices: [{ key: "open", label: "เปิดศาล" }] },
  { key: "checkin", phase: "วันพิจารณา", label: "ขานชื่อคู่ความ", hint: "ผู้ถูกกล่าวหารายงานตัว เลยเวลานัด 10 นาทีแล้วไม่มา ศาลพิจารณาลับหลังได้", who: "accused", hours: 7 * DAY, choices: [
    { key: "here", label: "มารายงานตัวแล้ว" }, { key: "absent", label: "ไม่มาศาล พิจารณาลับหลัง", by: "judge", tone: "danger" }] },
  { key: "charge", phase: "วันพิจารณา", label: "อ่านคำฟ้อง", hint: "ตุลาการอ่านข้อกล่าวหาให้ทุกฝ่ายฟัง", who: "judge", hours: 7 * DAY, choices: [{ key: "read", label: "อ่านคำฟ้องแล้ว" }] },
  { key: "courtplea", phase: "วันพิจารณา", label: "ให้การต่อศาล", hint: "ยืนยันหรือเปลี่ยนคำให้การต่อหน้าศาล ตุลาการข้ามแทนได้เมื่อรอครบ 3 นาที", who: "accused", hours: 7 * DAY, choices: [
    { key: "deny", label: "ขอต่อสู้คดี" }, { key: "confess", label: "รับสารภาพต่อศาล", tone: "danger" }, skip("บันทึกว่าไม่ให้การ")] },
  { key: "prosecution", phase: "วันพิจารณา", label: "สืบพยานฝ่ายโจทก์", hint: "อัยการเสนอหลักฐานและพยาน", who: "prosecutor", hours: 7 * DAY, choices: [
    { key: "done", label: "บันทึกพยานโจทก์", text: reason("สรุปหลักฐานและพยานโจทก์") }, skip("โจทก์ไม่ติดใจสืบพยาน")] },
  { key: "defence", phase: "วันพิจารณา", label: "สืบพยานฝ่ายจำเลย", hint: "ผู้ถูกกล่าวหาหรือทนายเสนอหลักฐานแก้ต่าง", who: "defence", hours: 7 * DAY, choices: [
    { key: "done", label: "บันทึกพยานจำเลย", text: reason("สรุปหลักฐานและพยานจำเลย") }, skip("จำเลยไม่ติดใจสืบพยาน")] },
  { key: "closing", phase: "วันพิจารณา", label: "แถลงปิดคดี", hint: "คำแถลงสุดท้ายก่อนศาลตัดสิน", who: "defence", hours: 7 * DAY, choices: [
    { key: "done", label: "ส่งคำแถลงปิดคดี", text: reason("คำแถลงปิดคดี") }, skip("ไม่ประสงค์แถลง")] },
  { key: "deliberate", phase: "คำพิพากษา", label: "ปรึกษาคดี", hint: "บันทึกนี้เห็นเฉพาะเจ้าหน้าที่", who: "judge", hours: 7 * DAY, choices: [{ key: "done", label: "ปรึกษาคดีเสร็จ", text: reason("บันทึกการวินิจฉัย") }] },
  { key: "verdict", phase: "คำพิพากษา", label: "อ่านคำพิพากษา", hint: "โทษคือหักคะแนนความประพฤติ ซึ่งมีผลกับเงินเดือนและการเลื่อนยศ", who: "judge", hours: 7 * DAY, choices: [
    { key: "guilty", label: "มีความผิด", tone: "danger", form: "penalty", text: reason("เหตุผลในคำพิพากษา") },
    { key: "probation", label: "รอการลงโทษ 30 วัน", tone: "secondary", form: "penalty", text: reason("เหตุผลในคำพิพากษา") },
    { key: "acquit", label: "ยกฟ้อง", text: reason("เหตุผลในคำพิพากษา") }] },
  { key: "appeal", phase: "อุทธรณ์", label: "ช่วงยื่นอุทธรณ์", hint: "โทษยังไม่มีผลจนพ้น 3 วัน", who: "accused", hours: APPEAL_HOURS, choices: [
    { key: "appeal", label: "ยื่นอุทธรณ์", text: { label: "เหตุผลที่อุทธรณ์", min: 20 } }, { key: "accept", label: "ยอมรับคำพิพากษา", tone: "secondary" }] },
  { key: "supreme", phase: "อุทธรณ์", label: "ศาลสูงสุดวินิจฉัย", hint: "เจ้าของเป็นผู้ชี้ขาด ครบ 7 วันถือว่ายืนตามเดิม", who: "supreme", hours: 7 * DAY, choices: [
    { key: "uphold", label: "ยืนตามคำพิพากษา", text: reason("เหตุผล") }, { key: "change", label: "แก้โทษ", tone: "secondary", form: "penalty", text: reason("เหตุผล") },
    { key: "reverse", label: "กลับคำพิพากษา ยกฟ้อง", tone: "danger", text: reason("เหตุผล") }] },
  { key: "enforce", phase: "ปิดคดี", label: "บังคับคดี", hint: "ระบบหักคะแนนตามคำพิพากษา", who: "system", hours: null, choices: [] },
  { key: "closed", phase: "ปิดคดี", label: "ปิดสำนวน", hint: "เก็บเข้าประวัติ", who: "system", hours: null, choices: [] },
] as const satisfies readonly Stage[];
export type StageKey = (typeof STAGES)[number]["key"];
export const stageOf = (key: string): Stage => STAGES.find((s) => s.key === key)!;

export const OUTCOME: Record<string, string> = { guilty: "มีความผิด", probation: "รอการลงโทษ", acquitted: "ยกฟ้อง", dismissed: "ยุติเรื่อง" };
export const caseNumber = (id: number, createdAt: string | Date) => `${id}/${new Date(new Date(createdAt).getTime() + 7 * 3600_000).getUTCFullYear() + 543}`;
/** รับสารภาพในคดีไม่ร้ายแรง */
export const confessPenalty = (offence: Offence) => Math.ceil(OFFENCES[offence].penalty / 2);

// ---------- ภารกิจ ----------
export interface DutyFacts {
  seconds: number; unit: number; squad: number; evening: number; reported: boolean; friendlyKills: number;
  weekDays: number; weekSeconds: number; weekTrainings: number; weekTasks: number;
}
export interface Mission { code: string; title: string; hint: string; points: number; goal: number; unit: string; value: (f: DutyFacts) => number }
const min = (seconds: number) => Math.floor(seconds / 60);
const REPORT: Mission = { code: "report", title: "รายงานตัวประจำวัน", hint: "กดปุ่มรายงานตัวบนหน้านี้", points: 1, goal: 1, unit: "ครั้ง", value: (f) => (f.reported ? 1 : 0) };
const DAILY: Mission[] = [
  { code: "patrol", title: "ประจำการ 20 นาที", hint: "อยู่ในแมพรวมให้ครบวันนี้", points: 2, goal: 20, unit: "นาที", value: (f) => min(f.seconds) },
  { code: "unit", title: "ปฏิบัติหน้าที่ในสังกัด 15 นาที", hint: "เลือกทีมของกรมในแมพ ไม่ใช่ประชาชน", points: 2, goal: 15, unit: "นาที", value: (f) => min(f.unit) },
  { code: "squad", title: "ปฏิบัติงานเป็นหมู่ 10 นาที", hint: "อยู่เซิร์ฟเวอร์เดียวกับคนสังกัดเดียวกันรวม 3 คนขึ้นไป", points: 3, goal: 10, unit: "นาที", value: (f) => min(f.squad) },
  { code: "evening", title: "เข้าเวรค่ำ 15 นาที", hint: "อยู่ในแมพช่วง 19:00 ถึง 22:00 น.", points: 3, goal: 15, unit: "นาที", value: (f) => min(f.evening) },
  { code: "long", title: "ประจำการ 45 นาที", hint: "อยู่ในแมพรวมให้ครบวันนี้", points: 4, goal: 45, unit: "นาที", value: (f) => min(f.seconds) },
  { code: "clean", title: "รักษาวินัย 30 นาที", hint: "อยู่ในแมพโดยไม่สังหารคนสังกัดเดียวกันเลยทั้งวัน", points: 3, goal: 30, unit: "นาที", value: (f) => (f.friendlyKills ? 0 : min(f.seconds)) },
];
const WEEKLY: Mission[] = [
  { code: "days", title: "เข้าประจำการ 4 วันในสัปดาห์", hint: "นับวันที่อยู่ในแมพ 5 นาทีขึ้นไป", points: 10, goal: 4, unit: "วัน", value: (f) => f.weekDays },
  { code: "training", title: "เข้ารับการฝึก 1 ครั้ง", hint: "สมัครและเช็กชื่อในรอบฝึกสัปดาห์นี้", points: 10, goal: 1, unit: "ครั้ง", value: (f) => f.weekTrainings },
  { code: "hours", title: "ประจำการรวม 3 ชั่วโมง", hint: "รวมทุกวันของสัปดาห์นี้", points: 10, goal: 180, unit: "นาที", value: (f) => min(f.weekSeconds) },
  { code: "task", title: "ส่งงานผ่าน 1 ชิ้น", hint: "ส่งงานที่ได้รับและผ่านการตรวจสัปดาห์นี้", points: 10, goal: 1, unit: "ชิ้น", value: (f) => f.weekTasks },
];
/** วันเดียวกันทุกคนได้ชุดเดียวกัน (day = YYYY-MM-DD เวลาไทย) */
export function missionsOf(day: string): { daily: Mission[]; weekly: Mission; week: string } {
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
  const week = Math.floor((n + 3) / 7); // สัปดาห์เริ่มวันจันทร์
  const first = n % DAILY.length;
  return {
    daily: [REPORT, DAILY[first]!, DAILY[(first + 1 + (Math.floor(n / DAILY.length) % (DAILY.length - 1))) % DAILY.length]!],
    weekly: WEEKLY[week % WEEKLY.length]!,
    week: new Date((week * 7 - 3) * 86_400_000).toISOString().slice(0, 10),
  };
}
