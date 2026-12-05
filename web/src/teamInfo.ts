/** ข้อมูลสังกัด คัดจาก ServerScriptService.TeamSelect.Config ในแมพ (สีดำ/เข้มปรับให้อ่านได้บนพื้นมืด) */
export const TEAM_INFO: Record<string, { en: string; color: string; desc: string }> = {
  กองทัพบก: { en: "ROYAL THAI ARMY", color: "#4e8046", desc: "กำลังหลักของค่าย ฝึก ลาดตระเวน และปฏิบัติภารกิจทั่วไป" },
  กองพลทหารราบ: { en: "INFANTRY DIVISION", color: "#aa3caa", desc: "ทหารราบแนวหน้า เชี่ยวชาญการรบภาคพื้นดิน" },
  กรมยุทธศึกษาทหารบก: { en: "ARMY TRAINING COMMAND", color: "#28c846", desc: "ครูฝึกและผู้ดูแลการฝึกทหารใหม่ทุกรุ่น" },
  กรมทหารพราน: { en: "RANGER REGIMENT", color: "#8a8f8c", desc: "นักรบพรานป่า ชำนาญภูมิประเทศและการซุ่มโจมตี" },
  กรมสารวัตรทหารบก: { en: "MILITARY POLICE", color: "#4f74e6", desc: "รักษาวินัยและความสงบเรียบร้อยภายในค่าย" },
  กรมแพทย์ทหารบก: { en: "ARMY MEDICAL DEPARTMENT", color: "#eb6ebe", desc: "รักษาพยาบาลและดูแลกำลังพลทุกนาย" },
  กรมขนส่งทหารบก: { en: "ARMY TRANSPORT DEPARTMENT", color: "#e6be3c", desc: "ขับยานพาหนะ ส่งกำลังบำรุง และขนส่งกำลังพล" },
  หน่วยรบพิเศษ: { en: "SPECIAL FORCES", color: "#c9742e", desc: "หน่วยปฏิบัติการพิเศษ รับภารกิจเสี่ยงสูง" },
  "กองร้อยลาดตระเวนระยะไกลที่ 1": { en: "1ST LRRP COMPANY", color: "#cda028", desc: "ลาดตระเวนลึก หาข่าว และสอดแนมพื้นที่" },
  ทหารรักษาพระองค์: { en: "KING'S GUARD", color: "#dc4444", desc: "หน่วยทหารเกียรติยศ ปฏิบัติหน้าที่ในพิธีการ" },
  กรมพระตำรวจราชองครักษ์: { en: "ROYAL GUARD POLICE", color: "#b83344", desc: "หน่วยตำรวจพิธีการและงานรักษาความปลอดภัย" },
  สำนักพระราชวัง: { en: "ROYAL PALACE OFFICE", color: "#f0b91e", desc: "เจ้าหน้าที่ฝ่ายพิธีการและงานในพระราชฐาน" },
  ค่ายลูกเสือชีวิตทหารไทย: { en: "ROYAL SCOUT CAMP", color: "#b09868", desc: "ค่ายลูกเสือ เข้าค่ายพักแรม ฝึกฐานผจญภัย และพิธีรอบกองไฟ" },
};

const BASE = Object.keys(TEAM_INFO);
let names = BASE;

/** หน่วยใหม่ที่อนุมัติแล้ว (มาจาก /api/me) */
export function setCustomTeams(custom: { name: string; en: string; description: string; color: string }[]) {
  for (const t of custom) TEAM_INFO[t.name] = { en: t.en || "SPECIAL UNIT", color: t.color, desc: t.description };
  names = [...BASE, ...custom.map((t) => t.name)];
}
export const teamNames = () => names;
