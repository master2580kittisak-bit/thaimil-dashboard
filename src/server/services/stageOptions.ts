/** ค่าของระบบในแมพ ใช้ร่วมกันทั้งเซิร์ฟเวอร์และหน้าเว็บ (ห้าม import อะไรในไฟล์นี้) */

/** id ต้องตรงกับ ZONES ในสคริปต์แมพ Server.WebStage */
export const TRAINING_ZONES = [
  { id: "front", name: "ลานฝึกหน้ากรมยุทธ" },
  { id: "side", name: "ลานฝึกข้างสนามสิ่งกีดขวาง" },
] as const;
export type ZoneId = (typeof TRAINING_ZONES)[number]["id"];

export const LOCK_MINUTES = [15, 30, 60, 120, 180] as const;
export const DEFAULT_LOCK_MINUTES = 60;

export const ANNOUNCE_MIN = 3;
export const ANNOUNCE_MAX = 200;
export const ANNOUNCE_SECONDS = 10;
export const ANNOUNCE_COOLDOWN_SECONDS = 30;

/** เปิดเมนูล็อกโซนกับประกาศในแมพ และส่งสถานะเข้าเกม: ตั้งเป็น true หลังเผยแพร่แมพที่มีสคริปต์ Server.WebStage แล้ว */
export const STAGE_READY: boolean = false;
