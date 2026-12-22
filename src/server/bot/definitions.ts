/** นิยาม Slash Commands ในรูปแบบของ Discord REST API */
const USER = 6;
const STRING = 3;
const ATTACHMENT = 11;
const GUILD_ONLY = [0];

const member = (required: boolean) => ({
  type: USER,
  name: "สมาชิก",
  description: required ? "สมาชิกที่ต้องการจัดการ" : "ไม่ระบุ = ตัวเอง",
  required,
});
// สังกัดเพิ่ม/ยุบได้ จึงใช้ autocomplete แทนตัวเลือกตายตัว
const team = { type: STRING, name: "สังกัด", description: "สังกัดในแมพ", required: true, autocomplete: true };

export const COMMANDS = [
  { name: "เช็ก", description: "ดูข้อมูลสมาชิก", options: [member(false)], contexts: GUILD_ONLY },
  { name: "ปลดล็อก", description: "ปลดล็อกสังกัดในแมพ", options: [member(true), team], contexts: GUILD_ONLY },
  { name: "ล็อก", description: "ล็อกสังกัดในแมพ", options: [member(true), team], contexts: GUILD_ONLY },
  { name: "ประวัติ", description: "ดูประวัติ 10 รายการล่าสุด", options: [member(false)], contexts: GUILD_ONLY },
  {
    name: "ยืนยันบัตร",
    description: "แนบรูปบัตร 2 ใบที่โหลดจากเว็บ เพื่อเชื่อม Discord กับระบบหลัก",
    options: [
      { type: STRING, name: "รหัส", description: "รหัสเชื่อม 6 ตัวจากหน้าบัตรประจำตัวบนเว็บ", required: true, min_length: 6, max_length: 6 },
      { type: ATTACHMENT, name: "บัตรหลัก", description: "รูปบัตรประจำตัว (หลัก)", required: true },
      { type: ATTACHMENT, name: "บัตรดิสคอร์ด", description: "รูปบัตรประจำตัวดิสคอร์ด", required: true },
    ],
    contexts: GUILD_ONLY,
  },
];
