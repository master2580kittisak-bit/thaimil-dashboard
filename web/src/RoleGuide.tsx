/** สรุปหน้าเดียว: บทบาทไหนทำอะไรได้ (อ่านจากค่าจริงในระบบ เจ้าของปรับสิทธิ์แล้วตารางเปลี่ยนตาม) */
import { Check, Medal, Minus, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { isScoutRole, isTeamRole } from "../../src/server/services/scoutOptions";
import { canCreateUnit, LINK_MANAGE_LEVEL, GROUP_RANK_LEVEL, TEAM_ANY_LEVEL, TEAM_SELF_LEVEL, STAFF_LEVEL, UNIT_CREATE_LEVEL, TRAINING_REVIEW_LEVEL } from "../../src/server/services/levels";
import { api, type Me, type Role } from "./api";
import { Badge, Card, cx, Notice, SkeletonRows } from "./components";

type GuideRole = Pick<Role, "id" | "key" | "name" | "level" | "color"> & { permissions: string[] };

// สิทธิ์ที่มีผลเมื่อบทบาทถูกจำกัดไว้ที่กรมเดียว (ตรงกับ TEAM_PERMS ในเซิร์ฟเวอร์)
const OWN_REGIMENT = ["team.unlock", "team.lock", "rank.change", "regiment.assign", "regiment.announce"];
const OWN_REGIMENT_VIEW = ["page.members", "member.view"];

const has = (r: GuideRole, ...keys: string[]) => keys.some((k) => r.permissions.includes(k));

const ROWS: { label: string; perms?: string[]; rule?: (r: GuideRole) => boolean }[] = [
  { label: "สร้างหน่วยงานใหม่", rule: (r) => canCreateUnit({ isOwner: r.key === "owner", level: isTeamRole(r.key) ? 0 : r.level }) },
  { label: "ให้คะแนน / หักความประพฤติ (500+)", rule: (r) => r.key === "owner" || r.level >= STAFF_LEVEL },
  { label: "สร้างหลักสูตรฝึก (500+)", rule: (r) => r.key === "owner" || r.level >= STAFF_LEVEL },
  { label: "ประกาศฝึก / คุมฝึก", rule: (r) => r.key === "owner" || r.key === "trainer" || r.level >= STAFF_LEVEL },
  { label: "ตรวจผลการฝึก (800+)", rule: (r) => r.key === "owner" || (!isTeamRole(r.key) && r.level >= TRAINING_REVIEW_LEVEL) },
  { label: "อนุมัติหน่วยงานใหม่", perms: ["unit.approve"] },
  { label: "ดูทำเนียบและหน้ากรม", perms: ["page.roster"] },
  { label: "ดูรายชื่อสมาชิก (หลังบ้าน)", perms: ["member.view"] },
  { label: "ปลดล็อก / ล็อกสังกัดในแมพ", perms: ["team.unlock", "team.lock"] },
  {
    label: "ปลดล็อก / ล็อกสังกัดของตัวเอง (800+)",
    rule: (r) => r.key === "owner" || (!isTeamRole(r.key) && r.level >= TEAM_SELF_LEVEL && r.permissions.includes("team.unlock")),
  },
  {
    label: "ปลดล็อกสังกัดให้ทุกคน (900+)",
    rule: (r) => r.key === "owner" || (!isTeamRole(r.key) && r.level >= TEAM_ANY_LEVEL && r.permissions.includes("team.unlock")),
  },
  { label: "กำหนดสังกัดหลัก", perms: ["regiment.assign"] },
  { label: "ประกาศประจำกรม", perms: ["regiment.announce", "announcement.manage"] },
  { label: "ประกาศรวมทั้งเว็บ", perms: ["announcement.manage"] },
  { label: "เลื่อน / ลดยศบนเว็บ", perms: ["rank.change"] },
  {
    label: "ปรับยศในกลุ่ม Roblox (800+)",
    rule: (r) => r.key === "owner" || (!isTeamRole(r.key) && r.level >= GROUP_RANK_LEVEL && r.permissions.includes("group.rank")),
  },
  { label: "เปิดใช้งาน / ระงับสมาชิก", perms: ["member.activate", "member.suspend"] },
  { label: "ลบรูปไม่เหมาะสม", perms: ["profile.moderate"] },
  { label: "มอบ / ถอดบทบาท", perms: ["role.assign"] },
  { label: "สร้าง / แก้บทบาท", perms: ["role.manage"] },
  { label: "ดู Log และความเคลื่อนไหว", perms: ["log.view", "member.activity"] },
  { label: "อนุมัติการอบรมค่ายลูกเสือ", perms: ["scout.review"] },
  { label: "ดูแลลิงก์เว็บบนหน้าหลักได้ทุกอัน (800+)", rule: (r) => r.key === "owner" || (!isTeamRole(r.key) && r.level >= LINK_MANAGE_LEVEL) },
  { label: "เพิ่มลิงก์เว็บบนหน้าหลัก", rule: (r) => r.key === "owner" || (!isTeamRole(r.key) && r.level >= LINK_MANAGE_LEVEL) || has(r, "link.manage") },
  { label: "ควบคุมเกมและแบนผู้เล่น", rule: (r) => r.key === "owner" },
];

const SUMMARY: Record<string, string> = {
  owner: "ทำได้ทุกอย่าง",
  board: "ดูแลสมาชิก บทบาท และอนุมัติหน่วย",
  commander: "คุมได้ทุกกรม มีคนเดียว",
  chief: "คุมเฉพาะกรมตัวเอง กรมละคน",
  trainer: "เห็นหลังบ้านครูฝึก",
  scoutchief: "ตรวจและอนุมัติการอบรมค่ายลูกเสือ",
  linkkeeper: "เพิ่มลิงก์เว็บบนหน้าหลัก แก้ได้เฉพาะของตัวเอง",
  member: "สมาชิกทั่วไปที่เปิดใช้งานแล้ว",
};

function Cell({ role, row }: { role: GuideRole; row: (typeof ROWS)[number] }) {
  const yes = <Check className="mx-auto size-4 text-emerald-tac" aria-label="ได้" />;
  const no = <Minus className="mx-auto size-4 text-mute/40" aria-label="ไม่ได้" />;
  if (row.rule) return row.rule(role) ? yes : no;
  if (role.key === "owner") return yes;
  if (!has(role, ...row.perms!)) return no;
  if (!isTeamRole(role.key)) return yes;
  if (has(role, ...row.perms!.filter((p) => OWN_REGIMENT.includes(p)))) return <span className="text-xs text-gold">กรมตัวเอง</span>;
  return row.perms!.some((p) => OWN_REGIMENT_VIEW.includes(p) || p === "page.roster") ? yes : no;
}

export function RoleGuide({ me }: { me: Me }) {
  const [roles, setRoles] = useState<GuideRole[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ roles: GuideRole[] }>("/api/handbook").then((r) => setRoles(r.roles), (e) => setError(e.message));
  }, []);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!roles) return <SkeletonRows />;
  const mine = new Set(me.roles.map((r) => r.id));

  return (
    <div className="space-y-4">
      <div className="grid gap-3 md:grid-cols-2">
        <Card className="p-4">
          <h3 className="flex items-center gap-2 font-semibold"><ShieldCheck className="size-5 text-emerald-tac" aria-hidden />บทบาท = สิทธิ์บนเว็บ</h3>
          <p className="mt-1 text-sm text-mute">
            ทำอะไรได้ดูจากบทบาท แต่ละบทบาทมี "ลำดับ" จัดการได้เฉพาะคนที่ลำดับต่ำกว่า
            <b className="text-gold"> ลำดับ {UNIT_CREATE_LEVEL} ขึ้นไปสร้างหน่วยงานใหม่ได้</b>
          </p>
        </Card>
        <Card className="p-4">
          <h3 className="flex items-center gap-2 font-semibold"><Medal className="size-5 text-gold" aria-hidden />ยศทหาร = ตำแหน่งในกองทัพ</h3>
          <p className="mt-1 text-sm text-mute">ชื่อยศตรงกับกลุ่ม Roblox ใช้แสดงและเรียงทำเนียบ ไม่ได้ให้สิทธิ์อะไรบนเว็บ</p>
        </Card>
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        คุณอยู่ลำดับ <Badge tone="warn">{me.level}</Badge>
        <Badge tone={canCreateUnit(me) ? "ok" : "neutral"}>{canCreateUnit(me) ? "สร้างหน่วยงานใหม่ได้" : "ยังสร้างหน่วยงานใหม่ไม่ได้"}</Badge>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10">
              <th scope="col" className="sticky left-0 z-10 min-w-48 bg-panel px-3 py-3 text-left text-xs font-medium text-mute">ทำอะไรได้</th>
              {roles.map((r) => (
                <th key={r.id} scope="col" className={cx("min-w-28 px-2 py-3 align-top", mine.has(r.id) && r.key !== "member" && "bg-emerald-tac/10")}>
                  <span className="block font-semibold" style={{ color: r.color }}>{r.name}</span>
                  <span className="block font-mono text-xs font-normal text-mute">{isTeamRole(r.key) ? `${r.level} (${isScoutRole(r.key) ? "ในค่าย" : "ในกรม"})` : r.level}</span>
                  {r.key && SUMMARY[r.key] && <span className="mx-auto mt-1 block max-w-32 text-[11px] font-normal leading-tight text-mute">{SUMMARY[r.key]}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {ROWS.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="sticky left-0 z-10 bg-panel px-3 py-2 text-left font-normal">{row.label}</th>
                {roles.map((r) => (
                  <td key={r.id} className={cx("px-2 py-2 text-center", mine.has(r.id) && r.key !== "member" && "bg-emerald-tac/10")}>
                    <Cell role={r} row={row} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <p className="text-xs text-mute">ช่องที่ไฮไลต์คือบทบาทของคุณ · ทุกคนที่ล็อกอินอ่านประกาศ คู่มือ และดูโปรไฟล์ตัวเองได้</p>
    </div>
  );
}
