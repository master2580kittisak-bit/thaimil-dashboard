import { Fragment } from "react";
/** ชิ้นส่วนเฉพาะของระบบ: รูปโปรไฟล์ สถานะ ป้ายบทบาท ไทม์ไลน์ */
import {
  Ban,
  CircleCheck,
  Crown,
  Hourglass,
  IdCard,
  Landmark,
  Image as ImageIcon,
  LogIn,
  RadioTower,
  ScanFace,
  LogOut,
  Bot,
  Palette,
  Link2,
  Megaphone,
  Lock,
  LockOpen,
  Medal,
  RefreshCw,
  Scale,
  Shield,
  ShieldPlus,
  TriangleAlert,
  Unlink,
  UserCheck,
  UserPlus,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Log, Member, Role } from "./api";
import { Badge, cx, Empty, type Tone } from "./components";

export const STATUS = { pending: "รอเปิดใช้งาน", active: "ใช้งานได้", suspended: "ถูกระงับ" } as const;
const STATUS_STYLE: Record<Member["status"], [Tone, LucideIcon]> = {
  pending: ["warn", Hourglass],
  active: ["ok", CircleCheck],
  suspended: ["danger", Ban],
};

export function StatusBadge({ s }: { s: Member["status"] }) {
  const [tone, icon] = STATUS_STYLE[s];
  return <Badge tone={tone} icon={icon}>{STATUS[s]}</Badge>;
}

export function Avatar({ m, className = "size-10" }: { m: Pick<Member, "discordId" | "avatar" | "name">; className?: string }) {
  const base = cx("shrink-0 rounded-full ring-1 ring-white/15", className);
  return m.avatar ? (
    <img className={base} src={`https://cdn.discordapp.com/avatars/${m.discordId}/${m.avatar}.png?size=128`} alt="" />
  ) : (
    <span className={cx(base, "grid place-items-center bg-raised bg-gradient-to-br from-olive/40 to-raised font-semibold")}>
      {m.name.slice(0, 1)}
    </span>
  );
}

export const Rank = ({ name }: { name: string | null }) => (
  <span className="inline-flex items-center gap-1 text-sm font-medium text-gold">
    <Medal className="size-4 shrink-0" aria-hidden />
    <span>
      {(name ?? "ไม่มียศ").split(" | ").map((part, i) => (
        <Fragment key={i}>
          {i > 0 && " | "}
          <span className="inline-block">{part}</span>
        </Fragment>
      ))}
    </span>
  </span>
);

export function RoleChip({ role, onRemove }: { role: Role; onRemove?: () => void }) {
  const Icon = role.key === "owner" ? Crown : Shield;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium"
      style={{ borderColor: `${role.color}80`, background: `${role.color}1f` }}
    >
      <Icon className="size-3.5" style={{ color: role.color }} aria-hidden />
      {role.name}
      {role.teamScope ? ` (${role.teamScope})` : ""}
      {onRemove && (
        <button type="button" className="-mr-1 rounded-full p-0.5 text-mute hover:bg-white/10 hover:text-ink" aria-label={`ถอดบทบาท ${role.name}`} onClick={onRemove}>
          <X className="size-3" aria-hidden />
        </button>
      )}
    </span>
  );
}

// ---------- ประวัติ ----------
export const ACTIONS: Record<string, [string, LucideIcon, string]> = {
  "member.register": ["ลงทะเบียน", UserPlus, "text-emerald-tac"],
  "member.status": ["เปลี่ยนสถานะ", UserCheck, "text-olive"],
  "role.assign": ["มอบบทบาท", ShieldPlus, "text-gold"],
  "role.remove": ["ถอดบทบาท", Shield, "text-mute"],
  "role.create": ["สร้างบทบาท", ShieldPlus, "text-gold"],
  "role.update": ["แก้ไขบทบาท", Shield, "text-gold"],
  "role.delete": ["ลบบทบาท", Shield, "text-danger"],
  "rank.change": ["เปลี่ยนยศ", Medal, "text-gold"],
  "scout.submit": ["ส่งหลักฐานอบรมค่ายลูกเสือ", UserPlus, "text-sky-tac"],
  "scout.approve": ["ผ่านการอบรมค่ายลูกเสือ", CircleCheck, "text-emerald-tac"],
  "scout.reject": ["หลักฐานค่ายลูกเสือไม่ผ่าน", TriangleAlert, "text-gold"],
  "scout.revoke": ["ถอนการรับรองค่ายลูกเสือ", Ban, "text-danger"],
  "scout.demote": ["ลดยศ: ไม่ผ่านอบรมค่ายลูกเสือ", TriangleAlert, "text-danger"],
  "scout.rule": ["กฎยศค่ายลูกเสือ", Shield, "text-gold"],
  "title.request": ["ขอสร้าง Title", ShieldPlus, "text-gold"],
  "title.approve": ["อนุมัติ Title ใหม่", CircleCheck, "text-emerald-tac"],
  "title.reject": ["คำขอ Title ไม่ผ่าน", Shield, "text-danger"],
  "exec.grants": ["ปรับสิทธิ์บอร์ดบริหาร", ShieldPlus, "text-gold"],
  "announcement.create": ["โพสต์ประกาศ", Megaphone, "text-emerald-tac"],
  "announcement.update": ["แก้ไขประกาศ", Megaphone, "text-olive"],
  "announcement.delete": ["ลบประกาศ", Megaphone, "text-danger"],
  "profile.image_removed": ["ลบรูปที่ไม่เหมาะสม", ImageIcon, "text-danger"],
  "profile.avatar_restored": ["คืนรูปโปรไฟล์", ImageIcon, "text-olive"],
  "profile.image": ["อัปเดตรูปโปรไฟล์", ImageIcon, "text-olive"],
  "profile.update": ["แต่งโปรไฟล์", Palette, "text-olive"],
  "auth.login": ["เข้าสู่ระบบ", LogIn, "text-emerald-tac"],
  "idcard.request": ["ขอทำบัตรประจำตัว", IdCard, "text-gold"],
  "idcard.renew": ["ขอทำบัตรประจำตัวใหม่", IdCard, "text-gold"],
  "idcard.issue": ["ออกบัตรประจำตัว", IdCard, "text-emerald-tac"],
  "idcard.revoke": ["ยกเลิกบัตรประจำตัว", IdCard, "text-danger"],
  "idcard.pin": ["เปลี่ยนรหัสล็อกบัตร", Lock, "text-olive"],
  "idcard.number": ["เปิดเลขบัตรประจำตัว", IdCard, "text-gold"],
  "idcard.freeze": ["อายัดบัตรประจำตัว", Lock, "text-danger"],
  "idcard.unfreeze": ["ถอนอายัดบัตรประจำตัว", IdCard, "text-emerald-tac"],
  "idcard.scan": ["สแกนบัตรเชื่อม Discord", IdCard, "text-sky-tac"],
  "idcard.sign": ["ลงลายมือชื่อรับเอกสาร", IdCard, "text-emerald-tac"],
  "carddesk.view": ["เปิดข้อมูลบัตรและธนาคาร", IdCard, "text-mute"],
  "fund.weekly": ["ระบบโอนงบประจำสัปดาห์", Landmark, "text-gold"],
  "fund.fund": ["โอนเงินระหว่างบัญชีกองทุน", Landmark, "text-gold"],
  "fund.salary": ["จ่ายเงินเดือน", Landmark, "text-gold"],
  "fund.bonus": ["จ่ายเงินช่วยเหลือ", Landmark, "text-gold"],
  "fund.request": ["ขอโอนกองทุนยอดใหญ่", Landmark, "text-gold"],
  "fund.approve": ["อนุมัติโอนกองทุน", Landmark, "text-gold"],
  "fund.reject": ["ไม่อนุมัติโอนกองทุน", Landmark, "text-danger"],
  "fund.topup": ["เติมกองทุนหลัก", Landmark, "text-gold"],
  "fund.cut": ["ลดกองทุนหลัก", Landmark, "text-danger"],
  "fund.settings": ["ตั้งค่ากองทุน", Landmark, "text-gold"],
  "money.warn": ["ระบบเตือนรายการเงินผิดปกติ", Landmark, "text-danger"],
  "money.explain": ["ชี้แจงรายการเงิน", Landmark, "text-gold"],
  "money.decide": ["ตัดสินรายการเงินผิดปกติ", Landmark, "text-gold"],
  "court.open": ["เปิดคดี", Scale, "text-danger"],
  "court.complain": ["ยื่นร้องทุกข์", Scale, "text-gold"],
  "court.act": ["ดำเนินคดี", Scale, "text-gold"],
  "court.verdict": ["อ่านคำพิพากษา", Scale, "text-gold"],
  "court.enforce": ["บังคับคดี", Scale, "text-danger"],
  "court.pause": ["พักการตรวจเหตุในแมพ", Scale, "text-gold"],
  "bank.freeze": ["อายัดเงินในธนาคาร", Lock, "text-danger"],
  "bank.unfreeze": ["ถอนอายัดเงินในธนาคาร", CircleCheck, "text-emerald-tac"],
  "pin.access": ["ยื่นขอรหัสเปิดบัตร", Lock, "text-gold"],
  "pin.reset": ["ยื่นคำร้องลืมรหัส", Lock, "text-gold"],
  "pin.endorse": ["รับรองคำร้องขอรหัส", UserCheck, "text-sky-tac"],
  "pin.approve": ["อนุมัติคำร้องเรื่องรหัส", CircleCheck, "text-emerald-tac"],
  "pin.reject": ["ไม่อนุมัติคำร้องเรื่องรหัส", Ban, "text-danger"],
  "pin.open": ["รับรหัสชั่วคราว", Lock, "text-gold"],
  "pin.starter": ["รับรหัสเริ่มต้น", Lock, "text-olive"],
  "idcard.view": ["เปิดดูบัตรประจำตัว", IdCard, "text-mute"],
  "link.create": ["เพิ่มลิงก์บนหน้าหลัก", Link2, "text-emerald-tac"],
  "link.update": ["แก้ไขลิงก์บนหน้าหลัก", Link2, "text-olive"],
  "link.image": ["เปลี่ยนรูปลิงก์บนหน้าหลัก", ImageIcon, "text-olive"],
  "link.open": ["เปิดลิงก์บนหน้าหลัก", Link2, "text-emerald-tac"],
  "link.close": ["ปิดลิงก์บนหน้าหลักชั่วคราว", Unlink, "text-gold"],
  "link.delete": ["ลบลิงก์บนหน้าหลัก", Unlink, "text-danger"],
  "passkey.add": ["เพิ่มอุปกรณ์สแกนหน้า", ScanFace, "text-sky-tac"],
  "passkey.remove": ["ลบอุปกรณ์สแกนหน้า", ScanFace, "text-mute"],
  "feed.channels": ["ตั้งห้องบันทึกในเกม", RadioTower, "text-sky-tac"],
  "auth.logout": ["ออกจากระบบ", LogOut, "text-mute"],
  "bot.command": ["ใช้คำสั่งบอท", Bot, "text-gold"],
  "roblox.sync": ["ตรวจสถานะจากแมพ", RefreshCw, "text-olive"],
  "regiment.assign": ["กำหนดสังกัดหลัก", Shield, "text-olive"],
  "regiment.emblem": ["เปลี่ยนตรากรม", ImageIcon, "text-olive"],
  "unit.request": ["ขอตั้งหน่วยใหม่", ShieldPlus, "text-gold"],
  "unit.cancel": ["ยกเลิกคำขอตั้งหน่วย", Shield, "text-mute"],
  "unit.approve": ["อนุมัติหน่วยใหม่", ShieldPlus, "text-emerald-tac"],
  "unit.reject": ["ปฏิเสธคำขอตั้งหน่วย", Shield, "text-danger"],
  "unit.remove": ["ยุบหน่วย", Shield, "text-danger"],
  "unit.emblem": ["เปลี่ยนตราหน่วยในเกม", ImageIcon, "text-olive"],
  "game.command": ["คำสั่งเกมจากเว็บ", Bot, "text-gold"],
  "game.ban": ["แบนผู้เล่น", Ban, "text-danger"],
  "game.unban": ["ปลดแบนผู้เล่น", UserCheck, "text-emerald-tac"],
  "game.announce": ["ประกาศในแมพ", Megaphone, "text-gold"],
  "zone.lock": ["ล็อกโซนลานฝึก", Ban, "text-danger"],
  "zone.unlock": ["ปลดล็อกโซนลานฝึก", CircleCheck, "text-emerald-tac"],
  "group.rank": ["ปรับยศในกลุ่ม Roblox", Medal, "text-gold"],
  "group.merge": ["รวมยศ/บทบาทตามกลุ่ม", RefreshCw, "text-olive"],
  "course.create": ["สร้างหลักสูตร", Medal, "text-sky-tac"],
  "course.update": ["แก้ไขหลักสูตร", Medal, "text-olive"],
  "training.create": ["ประกาศฝึก", Megaphone, "text-sky-tac"],
  "training.cancel": ["ยกเลิกการฝึก", Ban, "text-mute"],
  "training.close": ["ปิดการฝึก", CircleCheck, "text-olive"],
  "training.approve": ["ผลการฝึกผ่าน", CircleCheck, "text-emerald-tac"],
  "training.reject": ["ผลการฝึกไม่ผ่าน", TriangleAlert, "text-danger"],
  "training.pass": ["ผ่านการฝึก", Medal, "text-emerald-tac"],
  "training.apply": ["สมัครฝึก", UserPlus, "text-sky-tac"],
  "training.withdraw": ["ถอนตัวจากการฝึก", Ban, "text-mute"],
  "training.trainer_join": ["เข้าคุมฝึก", ShieldPlus, "text-gold"],
  "training.trainer_leave": ["ออกจากการคุมฝึก", Shield, "text-mute"],
  "assignment.create": ["สั่งงาน", Medal, "text-sky-tac"],
  "assignment.cancel": ["ยกเลิกงาน", Ban, "text-mute"],
  "assignment.approve": ["งานผ่าน", CircleCheck, "text-emerald-tac"],
  "assignment.return": ["งานถูกส่งกลับให้แก้", TriangleAlert, "text-gold"],
  "points.award": ["ได้คะแนนเลื่อนยศ", Medal, "text-emerald-tac"],
  "points.promote": ["เลื่อนยศอัตโนมัติ", Medal, "text-gold"],
  "points.step": ["ตั้งเกณฑ์คะแนน", Medal, "text-olive"],
  "conduct.deduct": ["ถูกหักความประพฤติ", TriangleAlert, "text-danger"],
  "conduct.revoke": ["คืนคะแนนความประพฤติ", CircleCheck, "text-emerald-tac"],
  "group.refresh": ["รีเฟรชยศจากกลุ่ม", RefreshCw, "text-olive"],
  "owner.bootstrap": ["ตั้งเจ้าของเว็บคนแรก", Crown, "text-gold"],
  "discord.link": ["เชื่อมบัญชี Discord", Link2, "text-emerald-tac"],
  "auth.password": ["ตั้งรหัสผ่านเข้าเว็บ", Lock, "text-gold"],
  "roblox.link": ["เชื่อมบัญชี Roblox", Link2, "text-emerald-tac"],
  "roblox.unlink": ["ยกเลิกการเชื่อม Roblox", Unlink, "text-danger"],
  "team.unlock": ["ปลดล็อกสังกัด", LockOpen, "text-emerald-tac"],
  "team.lock": ["ล็อกสังกัด", Lock, "text-danger"],
  "team.resync": ["ซิงก์สังกัดซ้ำ (ค่าในแมพไม่ตรง)", RefreshCw, "text-gold"],
  "team.sync_failed": ["ซิงก์เข้าแมพไม่สำเร็จ", TriangleAlert, "text-danger"],
};

/** กิจกรรมที่ไม่อยู่ใน Log หลังบ้าน (ดูได้ในหน้าความเคลื่อนไหว) */
export const ACTIVITY_ONLY = new Set(["idcard.view", "profile.image", "profile.update", "auth.login", "auth.logout", "bot.command", "roblox.sync", "training.apply", "training.withdraw", "training.trainer_join", "training.trainer_leave"]);

export const describe = (l: Log) =>
  l.action === "bot.command"
    ? [`/${l.detail.command}`, l.detail.team, l.detail.error].filter(Boolean).join(" · ")
    : l.action.startsWith("profile.")
      ? [l.detail.image, l.detail.removed ? "ลบออก" : "", l.detail.reason].filter(Boolean).join(" · ")
      : l.action === "regiment.assign"
        ? `${l.detail.from} → ${l.detail.to}`
        : l.action === "member.status"
    ? `${STATUS[l.detail.from as keyof typeof STATUS]} → ${STATUS[l.detail.to as keyof typeof STATUS]}`
    : l.action.startsWith("assignment.") || l.action.startsWith("training.") || l.action.startsWith("course.")
      ? [l.detail.title, l.detail.result, l.detail.reason].filter(Boolean).join(" · ")
    : l.action === "rank.change" || l.action === "group.rank" || l.action === "points.promote" || l.action === "scout.demote"
      ? [`${l.detail.from} → ${l.detail.to}`, l.detail.reason, l.detail.error].filter(Boolean).join(" · ")
      : [l.detail.command, l.detail.result, l.detail.item, l.detail.result, l.detail.title, l.detail.team, l.detail.role, l.detail.roblox, l.detail.error].filter(Boolean).join(" · ");

export const time = (iso: string) => new Date(iso).toLocaleString("th-TH", { dateStyle: "medium", timeStyle: "short" });

/** "อีก 2 วัน" หรือ "เลยมา 3 ชม." */
export function fromNow(iso: string) {
  const ms = new Date(iso).getTime() - Date.now();
  const min = Math.max(1, Math.round(Math.abs(ms) / 60_000));
  const text = min < 60 ? `${min} นาที` : min < 48 * 60 ? `${Math.round(min / 60)} ชม.` : `${Math.round(min / 1440)} วัน`;
  return ms >= 0 ? `อีก ${text}` : `เลยมา ${text}`;
}

/** วันที่แบบแผ่นปฏิทิน */
export const DateTile = ({ iso }: { iso: string }) => {
  const d = new Date(iso);
  return (
    <span className="grid w-12 shrink-0 overflow-hidden rounded-xl bg-raised text-center" aria-hidden>
      <span className="bg-sky-tac py-0.5 text-[11px] font-semibold leading-4 text-obsidian">{d.toLocaleDateString("th-TH", { month: "short" })}</span>
      <span className="py-1 font-mono text-lg font-semibold leading-6">{d.getDate()}</span>
    </span>
  );
};

export function Timeline({ logs }: { logs: Log[] }) {
  if (!logs.length) return <Empty>ยังไม่มีประวัติ</Empty>;
  return (
    <ol className="relative ml-4 border-l border-white/10">
      {logs.map((l) => {
        const [label, Icon, color] = ACTIONS[l.action] ?? [l.action, Shield, "text-mute"];
        return (
          <li key={l.id} className="relative pb-5 pl-7 last:pb-0">
            <span className="absolute -left-4 grid size-8 place-items-center rounded-full border border-white/10 bg-raised">
              <Icon className={cx("size-4", color)} aria-hidden />
            </span>
            <div className="text-sm font-medium">{label}</div>
            {describe(l) && <div className="break-words text-sm text-mute">{describe(l)}</div>}
            <div className="mt-0.5 font-mono text-xs text-mute/80">
              {time(l.createdAt)} · {l.actor ?? "ระบบ"} · {l.source}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
