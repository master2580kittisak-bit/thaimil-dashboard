/** รายการหน้าทั้งหมดของเว็บ หมวด และสิทธิ์ที่ต้องมี */
import {
  Activity as ActivityIcon,
  House,
  Banknote,
  Gift,
  PiggyBank,
  ShieldAlert,
  IdCard,
  Gavel,
  Scale,
  Target,
  ScanSearch,
  Vault,
  Landmark,
  Link2,
  Images,
  Smartphone,
  Network,
  BadgeCheck,
  BookOpen,
  Tag,
  Tent,
  FilePlus2,
  Gamepad2,
  Crosshair,
  Flag,
  Palette,
  Contact,
  LayoutDashboard,
    ClipboardCheck,
  ClipboardList,
  ListChecks,
  ListTodo,
  GraduationCap,
  School,
  CalendarCheck,
  NotebookPen,
  Stamp,
  Medal,
  Lock,
  RadioTower,
  TrendingUp,
  Megaphone,
    ScrollText,
  Settings2,
  ShieldCheck,
  UserRound,
  Users,
      type LucideIcon,
} from "lucide-react";
import { canCheckCards, CARD_REVOKE_LEVEL, canCreateUnit, FUND_LEVEL, linkPower } from "../../src/server/services/levels";
import { COURT_STAFF_LEVEL } from "../../src/server/services/courtRules";
import { STAGE_READY } from "../../src/server/services/stageOptions";
import type { Me } from "./api";

export type Page = "home" | "install" | "idcard" | "cardcheck" | "carddesk" | "bank" | "salary" | "treasury" | "moneywatch" | "missions" | "court" | "courtdesk" | "prizes" | "shrine" | "gamefeed" | "titlerequests" | "scoutcamp" | "scoutreview" | "zones" | "gameannounce" | "trainings" | "mytrainings" | "traindesk" | "courses" | "trainreview" | "tasks" | "assign" | "review" | "points" | "scores" | "trainer" | "units" | "control" | "regiments" | "customize" | "activity" | "profile" | "news" | "handbook" | "roster" | "overview" | "members" | "roles" | "logs" | "links";

export const GROUPS = ["หน้าหลัก", "ของฉัน", "การเงิน", "ศาลทหาร", "การฝึก", "ข่าวสาร", "กำลังพล", "ครูฝึก", "ผู้บังคับบัญชา", "ระบบ"] as const;
export type Group = (typeof GROUPS)[number];

interface PageInfo { id: Page; label: string; hint: string; icon: LucideIcon; group: Group; needs: string[]; activeOnly?: boolean; ownerOnly?: boolean; show?: (me: Me) => boolean }

export const PAGES: PageInfo[] = [
  { id: "home", label: "หน้าหลัก", hint: "สิ่งที่ต้องทำและข่าวล่าสุด", icon: House, group: "หน้าหลัก", needs: [], show: (me) => me.user.status !== "suspended" },
  { id: "profile", label: "โปรไฟล์", hint: "ข้อมูล บัญชี Roblox และสังกัด", icon: UserRound, group: "ของฉัน", needs: [] },
  { id: "idcard", label: "บัตรประจำตัว", hint: "ทำบัตรและดูบัตรของฉัน", icon: IdCard, group: "ของฉัน", needs: [], show: (me) => me.user.status !== "suspended" },
  { id: "points", label: "คะแนนและยศ", hint: "คะแนนเลื่อนยศและความประพฤติ", icon: TrendingUp, group: "ของฉัน", needs: ["page.profile"], activeOnly: true },
  { id: "missions", label: "ภารกิจประจำวัน", hint: "คำสั่งวันนี้ รายงานตัว และคะแนน", icon: Target, group: "ของฉัน", needs: [], activeOnly: true },
  { id: "tasks", label: "งานที่ได้รับ", hint: "ดูงานและส่งหลักฐาน", icon: ListTodo, group: "ของฉัน", needs: ["page.profile"], activeOnly: true },
  { id: "customize", label: "แต่งโปรไฟล์", hint: "เปลี่ยนรูป ปก กรอบ และเอฟเฟกต์", icon: Palette, group: "ของฉัน", needs: [], activeOnly: true },
  { id: "salary", label: "เงินเดือนของฉัน", hint: "ยอดงวดนี้ วิธีได้เพิ่ม และสลิป", icon: Banknote, group: "การเงิน", needs: [], show: (me) => me.user.status !== "suspended" },
  { id: "bank", label: "บัญชีเงินในเกม", hint: "ยอดเงิน เงินรอเข้า และรายการโอน", icon: Landmark, group: "การเงิน", needs: [], show: (me) => me.user.status !== "suspended" },
  { id: "prizes", label: "จับรางวัล", hint: "เลือกเลขฟรี ลุ้นเงินในเกมทุกวันอาทิตย์", icon: Gift, group: "การเงิน", needs: [], show: (me) => me.user.status !== "suspended" },
  { id: "treasury", label: "กองทุนและจ่ายเงิน", hint: "งบประจำสัปดาห์ จ่ายเงินเดือน และใบเสร็จ", icon: PiggyBank, group: "การเงิน", needs: [], activeOnly: true, show: (me) => me.isOwner || me.level >= FUND_LEVEL },
  { id: "moneywatch", label: "ตรวจการเงิน", hint: "รายการผิดปกติ คำชี้แจง และถอนอายัด", icon: ShieldAlert, group: "การเงิน", needs: [], activeOnly: true, show: (me) => me.isOwner || me.level >= FUND_LEVEL },
  { id: "court", label: "คดีของฉัน", hint: "หมายเรียก นัดพิจารณา และร้องทุกข์", icon: Scale, group: "ศาลทหาร", needs: [], show: (me) => me.user.status !== "suspended" },
  { id: "courtdesk", label: "งานสอบสวนและศาล", hint: "รับเรื่อง สั่งฟ้อง นัดวัน และตัดสิน", icon: Gavel, group: "ศาลทหาร", needs: [], activeOnly: true, show: (me) => me.isOwner || me.level >= COURT_STAFF_LEVEL },
  { id: "news", label: "ประกาศ", hint: "ข่าวสารและกิจกรรม", icon: Megaphone, group: "ข่าวสาร", needs: ["page.profile"] },
  { id: "shrine", label: "ภาพที่ระลึกศาล", hint: "ศาลกรมหลวงชุมพร ดาวน์โหลดภาพได้", icon: Images, group: "ข่าวสาร", needs: [] },
  { id: "install", label: "ติดตั้งแอป", hint: "โหลดแอปลงมือถือและคอม", icon: Smartphone, group: "ข่าวสาร", needs: [] },
  { id: "gamefeed", label: "บันทึกในเกม", hint: "สังหาร จับกุม และเข้า-ออกเกมแบบสด", icon: Crosshair, group: "ข่าวสาร", needs: ["page.profile"] },
  { id: "handbook", label: "ศูนย์ข้อมูล", hint: "คู่มือ ตารางยศ และข้อมูลกรม", icon: BookOpen, group: "ข่าวสาร", needs: ["page.profile"] },
  { id: "trainings", label: "ประกาศฝึกและใบสมัคร", hint: "ดูรอบที่เปิดรับและสมัคร", icon: GraduationCap, group: "การฝึก", needs: ["page.profile"], activeOnly: true },
  { id: "mytrainings", label: "การฝึกของฉัน", hint: "รอบที่สมัครและผลการฝึก", icon: CalendarCheck, group: "การฝึก", needs: ["page.profile"], activeOnly: true },
  { id: "scoutcamp", label: "อบรมค่ายลูกเสือ", hint: "ส่งหลักฐานการอบรม", icon: Tent, group: "การฝึก", needs: ["page.profile"] },
  { id: "roster", label: "ทำเนียบกำลังพล", hint: "รายชื่อและประวัติสมาชิก", icon: Contact, group: "กำลังพล", needs: ["page.roster"] },
  { id: "scores", label: "ตารางคะแนน", hint: "อันดับคะแนนของทุกคน", icon: Medal, group: "กำลังพล", needs: ["page.roster"] },
  { id: "regiments", label: "ศูนย์บัญชาการกรม", hint: "หน้าและประกาศของแต่ละกรม", icon: Flag, group: "กำลังพล", needs: ["page.roster"] },
  { id: "trainer", label: "คะแนนและความประพฤติ", hint: "ให้คะแนนหรือหักความประพฤติ", icon: ClipboardCheck, group: "ครูฝึก", needs: [], show: (me) => me.trainer.view },
  { id: "traindesk", label: "จัดการการฝึก", hint: "เปิดรอบฝึกและเช็กชื่อ", icon: School, group: "ครูฝึก", needs: [], show: (me) => me.trainer.assign },
  { id: "courses", label: "หลักสูตร", hint: "สร้างและแก้ไขหลักสูตร", icon: NotebookPen, group: "ครูฝึก", needs: [], show: (me) => me.trainer.assign },
  { id: "assign", label: "สั่งงาน", hint: "มอบหมายงานให้สมาชิก", icon: ClipboardList, group: "ครูฝึก", needs: [], show: (me) => me.trainer.assign },
  { id: "review", label: "ตรวจงาน", hint: "ตรวจงานที่ส่งมา", icon: ListChecks, group: "ครูฝึก", needs: [], show: (me) => me.trainer.staff },
  { id: "zones", label: "ล็อกโซนลานฝึก", hint: "ปิดลานฝึกไม่ให้คนนอกเข้า", icon: Lock, group: "ครูฝึก", needs: [], activeOnly: true, show: (me) => STAGE_READY && me.trainer.zone },
  { id: "gameannounce", label: "ประกาศในแมพ", hint: "ส่งข้อความขึ้นกลางจอในเกม", icon: RadioTower, group: "ครูฝึก", needs: [], activeOnly: true, show: (me) => STAGE_READY && me.trainer.assign },
  { id: "overview", label: "ภาพรวม", hint: "ตัวเลขสมาชิกและการซิงก์", icon: LayoutDashboard, group: "ผู้บังคับบัญชา", needs: ["page.admin"] },
  { id: "cardcheck", label: "ตรวจบัตรประจำตัว", hint: "ค้นด้วยเลขบัตรหรือชื่อ", icon: ScanSearch, group: "ผู้บังคับบัญชา", needs: [], show: (me) => canCheckCards({ status: me.user.status, isOwner: me.isOwner, level: me.level, roles: me.roles }) },
  { id: "carddesk", label: "หลังบ้านบัตรและเงิน", hint: "อายัดบัตร อายัดเงิน และคำร้องเรื่องรหัส", icon: Vault, group: "ผู้บังคับบัญชา", needs: [], activeOnly: true, show: (me) => me.isOwner || me.level >= CARD_REVOKE_LEVEL },
  { id: "trainreview", label: "ตรวจการฝึก", hint: "อนุมัติผลการฝึก", icon: Stamp, group: "ผู้บังคับบัญชา", needs: [], show: (me) => me.trainer.override },
  { id: "members", label: "สมาชิก", hint: "ค้นหาและจัดการสมาชิก", icon: Users, group: "ผู้บังคับบัญชา", needs: ["page.members", "member.view"] },
  { id: "activity", label: "ความเคลื่อนไหว", hint: "ใครทำอะไรเมื่อไร", icon: ActivityIcon, group: "ผู้บังคับบัญชา", needs: ["page.members", "member.view", "member.activity"] },
  { id: "scoutreview", label: "อนุมัติอบรมลูกเสือ", hint: "ตรวจหลักฐานค่ายลูกเสือ", icon: BadgeCheck, group: "ผู้บังคับบัญชา", needs: ["scout.review"] },
  { id: "roles", label: "บทบาท", hint: "กำหนดสิทธิ์ของแต่ละตำแหน่ง", icon: ShieldCheck, group: "ระบบ", needs: ["page.admin", "role.manage"] },
  { id: "units", label: "หน่วยงานใหม่", hint: "ขอตั้งหน่วยและอนุมัติ", icon: FilePlus2, group: "ระบบ", needs: ["page.roster"], show: (me) => canCreateUnit(me) || me.permissions.includes("unit.approve") || me.permissions.includes("unit.request") },
  { id: "titlerequests", label: "สร้าง Title ใหม่", hint: "ขอสร้างและอนุมัติ Title", icon: Tag, group: "ระบบ", needs: [], show: (me) => isExecutive(me) || me.permissions.includes("title.request") },
  { id: "links", label: "ลิงก์บนหน้าหลัก", hint: "เพิ่ม แก้ หรือปิดการ์ดลิงก์เว็บ", icon: Link2, group: "ระบบ", needs: [], show: (me) => linkPowerOf(me) !== null },
  { id: "control", label: "ควบคุมเกม", hint: "สั่งงานในแมพและแบนผู้เล่น", icon: Gamepad2, group: "ระบบ", needs: [], ownerOnly: true },
  { id: "logs", label: "Log", hint: "บันทึกการทำงานของระบบ", icon: ScrollText, group: "ระบบ", needs: ["page.logs", "log.view"] },
];

/** เจ้าของ (รวมเจ้าของแมพ) หรือบอร์ดบริหาร */
const isExecutive = (me: Me) => me.isOwner || me.roles.some((r) => r.key === "board" && !r.teamScope);

export const linkPowerOf = (me: Me) => linkPower({ status: me.user.status, isOwner: me.isOwner, level: me.level, granted: me.permissions.includes("link.manage") });

/** ซ่อนเมนูตามสิทธิ์ การตรวจจริงอยู่ที่เซิร์ฟเวอร์ */
export const visiblePages = (me: Me) => PAGES.filter((p) => (!p.activeOnly || me.user.status === "active") && (!p.ownerOnly || isExecutive(me)) && (!p.show || p.show(me)) && p.needs.every((n) => me.permissions.includes(n)));

/** ไอคอนและชื่อสั้นของหมวดในแถบซ้าย */
export const GROUP_LOOK: Record<Group, [LucideIcon, string]> = {
  หน้าหลัก: [House, "หน้าหลัก"],
  ของฉัน: [UserRound, "ของฉัน"],
  การเงิน: [Landmark, "การเงิน"],
  ศาลทหาร: [Scale, "ศาลทหาร"],
  การฝึก: [GraduationCap, "การฝึก"],
  ข่าวสาร: [Megaphone, "ข่าวสาร"],
  กำลังพล: [Users, "กำลังพล"],
  ครูฝึก: [ClipboardCheck, "ครูฝึก"],
  ผู้บังคับบัญชา: [Network, "บังคับบัญชา"],
  ระบบ: [Settings2, "ระบบ"],
};
