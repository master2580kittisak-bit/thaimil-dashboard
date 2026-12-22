import type { Db } from "../db/index.js";
import { SCOUT_POSITIONS } from "./scoutOptions.js";

/** รายการสิทธิ์ทั้งหมด: เพิ่มสิทธิ์ใหม่ที่นี่ที่เดียว ระบบจะใส่ลงฐานข้อมูลให้ตอนเริ่มเซิร์ฟเวอร์ */
export const PERMISSIONS = {
  "page.profile": ["เข้าหน้าโปรไฟล์ตัวเอง", "หน้า"],
  "page.members": ["เข้าหน้าสมาชิก", "หน้า"],
  "page.admin": ["เข้าหลังบ้าน", "หน้า"],
  "page.logs": ["เข้าหน้า Log", "หน้า"],
  "page.roster": ["เข้าทำเนียบกำลังพล", "หน้า"],
  "announcement.manage": ["โพสต์/แก้ไข/ปักหมุดประกาศ", "คำสั่ง"],
  "member.activity": ["ดูความเคลื่อนไหวรายบุคคล", "คำสั่ง"],
  "profile.moderate": ["ลบรูปโปรไฟล์/ปกของสมาชิก", "คำสั่ง"],
  "group.rank": ["เลื่อน/ลดยศในกลุ่ม Roblox", "คำสั่ง"],
  "unit.approve": ["อนุมัติคำขอตั้งหน่วยใหม่", "คำสั่ง"],
  "regiment.assign": ["กำหนดสังกัดหลักของกำลังพล", "คำสั่ง"],
  "regiment.announce": ["โพสต์ประกาศประจำกรม", "คำสั่ง"],
  "member.view": ["ดูข้อมูลสมาชิก", "คำสั่ง"],
  "member.activate": ["เปิดใช้งานสมาชิก", "คำสั่ง"],
  "member.suspend": ["ระงับสมาชิก", "คำสั่ง"],
  "rank.change": ["เลื่อน/ลดยศ", "คำสั่ง"],
  "team.unlock": ["ปลดล็อกสังกัดในแมพ", "คำสั่ง"],
  "team.lock": ["ล็อกสังกัดในแมพ", "คำสั่ง"],
  "role.assign": ["มอบ/ถอดบทบาท", "คำสั่ง"],
  "role.manage": ["สร้าง/แก้ไขบทบาทและสิทธิ์", "คำสั่ง"],
  "log.view": ["ดู Log การทำงาน", "คำสั่ง"],
  "system.settings": ["ตั้งค่าระบบ", "คำสั่ง"],
  "scout.review": ["ตรวจและอนุมัติการอบรมค่ายลูกเสือ", "คำสั่ง"],
  "unit.request": ["ขอตั้งหน่วยใหม่", "คำสั่ง"],
  "title.request": ["ขอสร้าง Title ใหม่", "คำสั่ง"],
  "link.manage": ["เพิ่มลิงก์เว็บบนหน้าหลัก (แก้ได้เฉพาะของตัวเอง)", "คำสั่ง"],
} as const satisfies Record<string, readonly [string, string]>;

export type Permission = keyof typeof PERMISSIONS;
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[];

export const OWNER_LEVEL = 1000;

const SYSTEM_ROLES: { key: string; name: string; level: number; color: string; perms: Permission[] }[] = [
  { key: "owner", name: "เจ้าของเว็บ", level: OWNER_LEVEL, color: "#d9a520", perms: ALL_PERMISSIONS },
  { key: "board", name: "บอร์ดบริหารเว็บ", level: 900, color: "#c0563b", perms: ALL_PERMISSIONS.filter((p) => p !== "system.settings") },
  {
    key: "commander",
    name: "ผู้บัญชาการสูงสุด",
    level: 800,
    color: "#d4af37",
    perms: ["page.profile", "page.roster", "page.members", "member.view", "team.unlock", "team.lock", "regiment.assign", "regiment.announce"],
  },
  {
    key: "chief",
    name: "เจ้ากรม",
    level: 500,
    color: "#7fae63",
    perms: ["page.profile", "page.members", "member.view", "team.unlock", "team.lock", "regiment.announce"],
  },
  { key: "trainer", name: "ครูฝึก", level: 100, color: "#4cc9ff", perms: ["page.profile", "page.roster"] },
  { key: "scoutchief", name: "ผู้บัญชาการลูกเสือ", level: 100, color: "#b09868", perms: ["page.profile", "page.roster", "scout.review", "unit.request", "title.request"] },
  { key: "linkkeeper", name: "ผู้ดูแลลิงก์เว็บ", level: 100, color: "#e4bb5b", perms: ["page.profile", "page.roster", "link.manage"] },
  { key: "member", name: "สมาชิก", level: 0, color: "#8a8f7a", perms: ["page.profile", "page.roster"] },
];

// ตำแหน่งค่ายลูกเสือ: สิทธิ์สั่งการมีผลเฉพาะเมื่อมอบแบบจำกัดสังกัดค่าย
const SCOUT_PERMS: Record<(typeof SCOUT_POSITIONS)[number]["key"], Permission[]> = {
  scout_director: ["page.profile", "page.roster", "page.members", "member.view", "team.unlock", "team.lock", "regiment.assign", "regiment.announce"],
  scout_deputy: ["page.profile", "page.roster", "page.members", "member.view", "team.unlock", "team.lock", "regiment.announce"],
  scout_company: ["page.profile", "page.roster", "page.members", "member.view", "team.unlock", "team.lock"],
  scout_assistant: ["page.profile", "page.roster"],
  scout_patrol: ["page.profile", "page.roster"],
  scout_camper: ["page.profile", "page.roster"],
};
for (const { key, name, level, color } of SCOUT_POSITIONS) SYSTEM_ROLES.push({ key, name, level, color, perms: SCOUT_PERMS[key] });

export async function seed(db: Db): Promise<void> {
  await db.tx(async (q) => {
    for (const [key, [label, category]] of Object.entries(PERMISSIONS)) {
      await q.query(
        `INSERT INTO permissions (key,label,category) VALUES ($1,$2,$3)
         ON CONFLICT (key) DO UPDATE SET label=excluded.label, category=excluded.category`,
        [key, label, category],
      );
    }
    for (const r of SYSTEM_ROLES) {
      const created = await q.query(
        `INSERT INTO roles (key,name,level,color,is_system) VALUES ($1,$2,$3,$4,true)
         ON CONFLICT DO NOTHING RETURNING id`,
        [r.key, r.name, r.level, r.color],
      );
      // ใส่สิทธิ์ตั้งต้นเฉพาะตอนสร้างครั้งแรก เพื่อไม่ทับสิ่งที่แอดมินแก้ภายหลัง (Owner ได้ครบเสมอ)
      if (!created.length && r.key !== "owner") continue;
      for (const p of r.perms) {
        await q.query(
          `INSERT INTO role_permissions (role_id,permission_key)
           SELECT id,$2 FROM roles WHERE key=$1 ON CONFLICT DO NOTHING`,
          [r.key, p],
        );
      }
    }
  });
}
