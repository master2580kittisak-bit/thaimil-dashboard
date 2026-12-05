/** ค่ายลูกเสือ: ค่าคงที่ใช้ร่วมกันทั้งเซิร์ฟเวอร์และหน้าเว็บ (ห้าม import อะไรในไฟล์นี้) */

/** ต้องสะกดตรงกับ ReplicatedStorage.ScoutCamp.Config.TeamName ในแมพ */
export const SCOUT_TEAM = "ค่ายลูกเสือชีวิตทหารไทย";

/**
 * ตำแหน่งในค่าย: มอบได้เฉพาะแบบจำกัดสังกัดค่ายลูกเสือ ลำดับจึงไม่ให้สิทธิ์ข้ามกรมหรือสิทธิ์ทั่วเว็บ
 * staff = ในแมพถือเป็น "500+/ครูฝึก" ของค่าย, patrol = สิทธิ์นายหมู่ (ถือธงประจำกอง)
 */
export const SCOUT_POSITIONS = [
  { key: "scout_director", name: "ผู้อำนวยการค่าย", level: 800, color: "#c9a45c", staff: true, patrol: true },
  { key: "scout_deputy", name: "รองผู้อำนวยการค่าย", level: 500, color: "#b8955a", staff: true, patrol: true },
  { key: "scout_company", name: "ผู้กำกับกอง", level: 500, color: "#a98f5f", staff: true, patrol: true },
  { key: "scout_assistant", name: "รองผู้กำกับ", level: 100, color: "#9a8a66", staff: true, patrol: true },
  { key: "scout_patrol", name: "นายหมู่ลูกเสือ", level: 10, color: "#8d8a6e", staff: false, patrol: true },
  { key: "scout_camper", name: "ลูกเสือผู้เข้าค่าย", level: 1, color: "#848673", staff: false, patrol: false },
] as const;

export const isScoutRole = (key: string | null) => SCOUT_POSITIONS.some((p) => p.key === key);
/** บทบาทที่มีผลเฉพาะในสังกัด (เจ้ากรม และตำแหน่งค่ายลูกเสือ): ลำดับของมันไม่นับเป็นลำดับทั่วเว็บ */
export const isTeamRole = (key: string | null) => key === "chief" || isScoutRole(key);
/** ตำแหน่งที่มีได้คนเดียว */
export const SCOUT_SINGLE: readonly string[] = ["scout_director"];
