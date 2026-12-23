/** กฎเรื่องลำดับบทบาท ใช้ร่วมกันทั้งเซิร์ฟเวอร์และหน้าเว็บ (ห้าม import อะไรในไฟล์นี้) */

/** สร้างหน่วยงานใหม่ได้: เจ้าของเว็บ หรือบทบาทลำดับนี้ขึ้นไป (ผู้บัญชาการสูงสุด = 800) */
export const UNIT_CREATE_LEVEL = 800;

/** ปรับยศในกลุ่ม Roblox: เจ้าของเว็บ หรือมีสิทธิ์ group.rank ที่ลำดับนี้ขึ้นไป */
export const GROUP_RANK_LEVEL = 800;

/** บอร์ดบริหารขึ้นไป: ปลดล็อกสังกัดให้ใครก็ได้ */
export const TEAM_ANY_LEVEL = 900;

/** ผู้บัญชาการสูงสุดขึ้นไป: ปลดล็อก/ล็อกสังกัดของตัวเองได้ */
export const TEAM_SELF_LEVEL = 800;

/** ครูฝึก/สั่งงาน/ตรวจงาน: บอร์ดผู้ใช้เรียกว่า "500+" (เจ้ากรมนับทั้งเว็บสำหรับเรื่องเหล่านี้) */
export const STAFF_LEVEL = 500;
export const staffLevel = (a: { status: string; level: number; roles: { key: string | null }[] }) =>
  a.status !== "active" ? 0 : Math.max(a.level, a.roles.some((r) => r.key === "chief") ? STAFF_LEVEL : 0);
/** ลำดับที่ใช้ตอนสั่งงาน: 500+ หรือบทบาทครูฝึก (ครูฝึกสั่งได้เฉพาะคนที่ลำดับต่ำกว่า) 0 = สั่งงานไม่ได้ */
export const assignLevel = (a: { status: string; level: number; roles: { key: string | null; level: number; teamScope: string }[] }) => {
  const trainer = a.roles.find((r) => r.key === "trainer" && r.teamScope === "");
  const staff = staffLevel(a);
  if (a.status !== "active") return 0;
  return Math.max(staff >= STAFF_LEVEL ? staff : 0, trainer ? Math.max(1, trainer.level) : 0);
};
/** รูปหลักฐานต่อการส่งงาน 1 ชิ้น */
export const MAX_TASK_IMAGES = 3;
export const TRAINER_TEAM = "กรมยุทธศึกษาทหารบก";
/** ยกเลิกการหักคะแนน / แก้คะแนนติดลบ */
export const OVERRIDE_LEVEL = 800;
/** ตั้งเกณฑ์คะแนนเลื่อนยศ */
export const STEP_EDIT_LEVEL = 900;
/** สั่งล็อกโซนลานฝึกได้: ครูฝึก, กรมยุทธ, หรือ 800+ */
export const canLockZone = (
  a: { status: string; isOwner: boolean; level: number; roles: { key: string | null; teamScope: string }[] },
  primaryTeam: string | null,
) =>
  a.status === "active" &&
  (a.isOwner ||
    a.level >= OVERRIDE_LEVEL ||
    primaryTeam === TRAINER_TEAM ||
    a.roles.some((r) => (r.key === "trainer" && r.teamScope === "") || r.teamScope === TRAINER_TEAM));
export const CONDUCT_MAX = 100;
export const CONDUCT_BLOCK = 50;
export const MAX_AWARD = 500;
/** ค่าตั้งต้น: 120 คะแนนต่อขั้น เลื่อนอัตโนมัติได้ถึง OR-9 (OR-1 = 0 คือยศเริ่มต้น) */
export const defaultThreshold = (code: string | null) => {
  const n = /^OR-([1-9])$/.exec(code ?? "")?.[1];
  return n ? 120 * (Number(n) - 1) : null;
};

// ---------- การฝึก ----------
/** ตรวจผลการฝึกและให้คะแนน: บอร์ดบริหารและผู้บัญชาการ */
export const TRAINING_REVIEW_LEVEL = 800;
export const MAX_TRAINEES = 100;
export const MAX_TRAINING_IMAGES = 3;
export const MAX_TRAINING_DAYS = 14;
/** เช็กชื่อได้ก่อนเวลาเริ่มกี่นาที */
export const ATTENDANCE_EARLY_MINUTES = 30;
export const ARMY_TEAM = "กองทัพบก";
/** ผู้สมัครที่เข้าสถานะ "นักเรียน": ยศพลทหาร หรือสังกัดหลักกองทัพบก */
export const isStudentApplicant = (tier: string | null, team: string | null) => tier === "private" || team === ARMY_TEAM;

/** การ์ดลิงก์บนหน้าหลัก: ลำดับนี้ขึ้นไปดูแลได้ทุกอัน */
export const LINK_MANAGE_LEVEL = 800;
export const MAX_LINKS = 12;
/** all = ทุกอัน, own = เฉพาะที่ตัวเองเพิ่ม (มีสิทธิ์ link.manage), null = เพิ่มหรือแก้ไม่ได้ */
export const linkPower = (a: { status: string; isOwner: boolean; level: number; granted: boolean }): "all" | "own" | null =>
  a.status !== "active" ? null : a.isOwner || a.level >= LINK_MANAGE_LEVEL ? "all" : a.granted ? "own" : null;

export const canCreateUnit =(who: { isOwner: boolean; level: number }) => who.isOwner || who.level >= UNIT_CREATE_LEVEL;

export const UNIT_CREATE_DENIED = `สร้างหน่วยงานใหม่ได้เฉพาะเจ้าของเว็บ หรือบทบาทลำดับ ${UNIT_CREATE_LEVEL} ขึ้นไป (ผู้บัญชาการสูงสุดขึ้นไป)`;

// ---------- บัตรประจำตัว ----------
/** ค้นและเปิดดูบัตรของคนอื่นบนเว็บ (เลขบัตรยังถูกปิดเสมอ) */
export const CARD_CHECK_LEVEL = 400;
/** ยกเลิกบัตรที่ข้อมูลหรือรูปไม่เหมาะสม */
export const CARD_REVOKE_LEVEL = 800;
/** หัวข้อคำร้องเรื่องรหัส 6 หลัก */
export const PIN_ACCESS_REASONS = ["สอบสวนการทุจริต", "ตรวจสอบบัญชีถูกขโมย", "ช่วยเจ้าของบัตรที่ติดต่อมา", "อื่น ๆ"] as const;
export const PIN_RESET_REASONS = ["ลืมรหัส", "สงสัยว่ามีคนรู้รหัส", "บัตรล็อกเพราะใส่ผิดหลายครั้ง", "อื่น ๆ"] as const;
export const canCheckCards = (a: { status: string; isOwner: boolean; level: number; roles: { key: string | null }[] }) =>
  a.status === "active" && (a.isOwner || Math.max(a.level, staffLevel(a)) >= CARD_CHECK_LEVEL);
/** เวลาทำบัตร และขั้นตอนที่แสดงระหว่างรอ (นาทีละขั้น) */
export const CARD_MINUTES = 5;
export const CARD_STAGES = ["ตรวจคำขอและประวัติ", "ออกเลขประจำตัว 13 หลัก", "จัดวางรูปและข้อมูล", "พิมพ์และเคลือบบัตร", "บันทึกเข้าทะเบียนแมพหลัก"] as const;
export const GENDERS = ["ชาย", "หญิง", "ไม่ระบุ"] as const;
export const BLOODS = ["A", "B", "AB", "O", "ไม่ระบุ"] as const;

// ---------- กองทุนและเงินเดือน ----------
/** มีบัญชีกองทุน จ่ายเงินเดือน และตรวจการเงินได้ */
export const FUND_LEVEL = 800;
export const FUND_TRANSFER_MAX = 10_000_000;
/** เงินช่วยเหลือเข้ากระเป๋าผู้เล่นต่อครั้ง และต่อผู้รับต่อวัน (เงินเดือนไม่นับ) */
export const BONUS_MAX = 100_000;
export const MAX_PAYROLL = 50;
export const FUND_PURPOSES = ["จัดสรรงบเงินเดือน", "งบปฏิบัติการของกรม", "งบฝึกและกิจกรรม", "คืนเงินกองทุน", "อื่น ๆ"] as const;
export const BONUS_PURPOSES = ["เบี้ยเลี้ยงปฏิบัติงาน", "รางวัลผลงานดีเด่น", "ค่าวิทยากรฝึก", "เงินช่วยเหลือ", "อื่น ๆ"] as const;
/** ยิ่งยอดสูง ยิ่งต้องมีข้อมูลและผู้อนุมัติเพิ่ม */
export const fundRules = (amount: number) =>
  amount >= 500_000 ? { step: 3, reason: 40, document: true, approval: true }
  : amount >= 50_000 ? { step: 2, reason: 20, document: false, approval: false }
  : { step: 1, reason: 5, document: false, approval: false };

export type SalaryTier = "private" | "nco" | "officer" | "field" | "general";
export const TIER_NAME: Record<SalaryTier, string> = { private: "พลทหาร", nco: "นายสิบ (ประทวน)", officer: "สัญญาบัตรชั้นต้น", field: "นายทหารชั้นนายพัน", general: "ชั้นนายพลขึ้นไป" };
/** เงินประจำตำแหน่งต่อสัปดาห์ ตามลำดับบทบาทบนเว็บ */
export const POSITION_PAY: [level: number, amount: number][] = [[900, 50_000], [800, 30_000], [500, 15_000], [100, 5_000]];
export const positionPay = (level: number) => POSITION_PAY.find(([l]) => level >= l)?.[1] ?? 0;

/** ข้อมูล 7 วันล่าสุดของคนหนึ่งคน */
export interface SalaryFacts {
  active: boolean;
  roblox: boolean;
  card: boolean;
  frozen: boolean;
  discord: boolean;
  days: number;
  points: number;
  trainings: number;
  tasks: number;
  conduct: number;
  scout: boolean;
}
/** เงื่อนไขบังคับ ขาดข้อเดียวไม่ได้เงินเดือน */
export const SALARY_MUST: { label: string; hint: string; ok: (f: SalaryFacts) => boolean }[] = [
  { label: "บัญชีสมาชิกใช้งานได้และผูก Roblox", hint: "ทำที่หน้าโปรไฟล์", ok: (f) => f.active && f.roblox },
  { label: "มีบัตรประจำตัวที่ใช้ได้", hint: "ทำฟรีที่หน้าบัตรประจำตัว", ok: (f) => f.card },
  { label: "บัญชีธนาคารไม่ถูกอายัด", hint: "ชี้แจงได้ที่หน้าเงินเดือน", ok: (f) => !f.frozen },
  { label: `ความประพฤติเดือนนี้ตั้งแต่ ${CONDUCT_BLOCK} คะแนน`, hint: "คะแนนกลับมาเต็มต้นเดือนหน้า", ok: (f) => f.conduct >= CONDUCT_BLOCK },
];
/** ฐาน 40% แล้วบวกตามข้อที่ทำได้ รวมสูงสุด 140% */
export const SALARY_BASE = 40;
export const SALARY_TICKS: { label: string; hint: string; percent: number; ok: (f: SalaryFacts) => boolean }[] = [
  { label: "เข้าแมพอย่างน้อย 1 วัน", hint: "นับ 7 วันล่าสุด", percent: 10, ok: (f) => f.days >= 1 },
  { label: "เข้าแมพอย่างน้อย 3 วัน", hint: "นับ 7 วันล่าสุด", percent: 10, ok: (f) => f.days >= 3 },
  { label: "เข้าแมพอย่างน้อย 5 วัน", hint: "นับ 7 วันล่าสุด", percent: 10, ok: (f) => f.days >= 5 },
  { label: "ได้คะแนนอย่างน้อย 20", hint: "คะแนนที่ได้ใน 7 วันล่าสุด", percent: 10, ok: (f) => f.points >= 20 },
  { label: "ได้คะแนนอย่างน้อย 60", hint: "คะแนนที่ได้ใน 7 วันล่าสุด", percent: 10, ok: (f) => f.points >= 60 },
  { label: "เข้าร่วมการฝึก", hint: "ถูกเช็กชื่อว่ามาใน 7 วันล่าสุด", percent: 15, ok: (f) => f.trainings >= 1 },
  { label: "ส่งงานผ่าน", hint: "งานได้รับอนุมัติใน 7 วันล่าสุด", percent: 15, ok: (f) => f.tasks >= 1 },
  { label: "ความประพฤติเต็ม 100", hint: "ไม่ถูกหักคะแนนในเดือนนี้", percent: 10, ok: (f) => f.conduct >= CONDUCT_MAX },
  { label: "อยู่ใน Discord ของแมพ", hint: "เชื่อม Discord ที่หน้าโปรไฟล์", percent: 5, ok: (f) => f.discord },
  { label: "ผ่านอบรมค่ายลูกเสือ", hint: "มีใบรับรองที่อนุมัติแล้ว", percent: 5, ok: (f) => f.scout },
];
export const salaryPercent = (f: SalaryFacts) =>
  SALARY_MUST.every((m) => m.ok(f)) ? SALARY_TICKS.reduce((sum, t) => sum + (t.ok(f) ? t.percent : 0), SALARY_BASE) : 0;
export const salaryAmount = (rate: number, level: number, f: SalaryFacts) => Math.floor(((rate + positionPay(level)) * salaryPercent(f)) / 100);
