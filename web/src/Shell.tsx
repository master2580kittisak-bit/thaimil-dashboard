import {
  Activity as ActivityIcon,
  BadgeCheck,
  BookOpen,
  Tag,
  Tent,
  FilePlus2,
  Gamepad2,
  Flag,
  Palette,
  Contact,
  LayoutDashboard,
  LogOut,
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
  TrendingUp,
  Megaphone,
  Menu,
  ScrollText,
  ShieldCheck,
  UserRound,
  Users,
  Volume2,
  VolumeX,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { canCreateUnit } from "../../src/server/services/levels";
import { api, type Me } from "./api";
import { Button, cx, Drawer, useFeedback } from "./components";
import { Avatar } from "./shared";
import { VersionBadge } from "./VersionBadge";
import { play, setSoundEnabled, soundEnabled } from "./sound";

export type Page = "titlerequests" | "scoutcamp" | "scoutreview" | "trainings" | "mytrainings" | "traindesk" | "courses" | "trainreview" | "tasks" | "assign" | "review" | "points" | "scores" | "trainer" | "units" | "control" | "regiments" | "customize" | "activity" | "profile" | "news" | "handbook" | "roster" | "overview" | "members" | "roles" | "logs";

const GROUPS = ["ของฉัน", "ข่าวสาร", "การฝึก", "กำลังพล", "ครูฝึก", "ผู้บังคับบัญชา", "ระบบ"] as const;
type Group = (typeof GROUPS)[number];

interface PageInfo { id: Page; label: string; icon: LucideIcon; group: Group; needs: string[]; activeOnly?: boolean; ownerOnly?: boolean; show?: (me: Me) => boolean }

const PAGES: PageInfo[] = [
  { id: "profile", label: "โปรไฟล์", icon: UserRound, group: "ของฉัน", needs: [] },
  { id: "points", label: "คะแนนและยศ", icon: TrendingUp, group: "ของฉัน", needs: ["page.profile"], activeOnly: true },
  { id: "tasks", label: "งานที่ได้รับ", icon: ListTodo, group: "ของฉัน", needs: ["page.profile"], activeOnly: true },
  { id: "customize", label: "แต่งโปรไฟล์", icon: Palette, group: "ของฉัน", needs: [], activeOnly: true },
  { id: "news", label: "ประกาศ", icon: Megaphone, group: "ข่าวสาร", needs: ["page.profile"] },
  { id: "handbook", label: "ศูนย์ข้อมูล", icon: BookOpen, group: "ข่าวสาร", needs: ["page.profile"] },
  { id: "trainings", label: "ประกาศฝึกและใบสมัคร", icon: GraduationCap, group: "การฝึก", needs: ["page.profile"], activeOnly: true },
  { id: "mytrainings", label: "การฝึกของฉัน", icon: CalendarCheck, group: "การฝึก", needs: ["page.profile"], activeOnly: true },
  { id: "scoutcamp", label: "อบรมค่ายลูกเสือ", icon: Tent, group: "การฝึก", needs: ["page.profile"] },
  { id: "scoutreview", label: "อนุมัติอบรมลูกเสือ", icon: BadgeCheck, group: "ผู้บังคับบัญชา", needs: ["scout.review"] },
  { id: "roster", label: "ทำเนียบกำลังพล", icon: Contact, group: "กำลังพล", needs: ["page.roster"] },
  { id: "scores", label: "ตารางคะแนน", icon: Medal, group: "กำลังพล", needs: ["page.roster"] },
  { id: "regiments", label: "ศูนย์บัญชาการกรม", icon: Flag, group: "กำลังพล", needs: ["page.roster"] },
  { id: "trainer", label: "คะแนนและความประพฤติ", icon: ClipboardCheck, group: "ครูฝึก", needs: [], show: (me) => me.trainer.view },
  { id: "traindesk", label: "จัดการการฝึก", icon: School, group: "ครูฝึก", needs: [], show: (me) => me.trainer.assign },
  { id: "courses", label: "หลักสูตร", icon: NotebookPen, group: "ครูฝึก", needs: [], show: (me) => me.trainer.assign },
  { id: "assign", label: "สั่งงาน", icon: ClipboardList, group: "ครูฝึก", needs: [], show: (me) => me.trainer.assign },
  { id: "review", label: "ตรวจงาน", icon: ListChecks, group: "ครูฝึก", needs: [], show: (me) => me.trainer.staff },
  { id: "overview", label: "ภาพรวม", icon: LayoutDashboard, group: "ผู้บังคับบัญชา", needs: ["page.admin"] },
  { id: "trainreview", label: "ตรวจการฝึก", icon: Stamp, group: "ผู้บังคับบัญชา", needs: [], show: (me) => me.trainer.override },
  { id: "members", label: "สมาชิก", icon: Users, group: "ผู้บังคับบัญชา", needs: ["page.members", "member.view"] },
  { id: "activity", label: "ความเคลื่อนไหว", icon: ActivityIcon, group: "ผู้บังคับบัญชา", needs: ["page.members", "member.view", "member.activity"] },
  { id: "roles", label: "บทบาท", icon: ShieldCheck, group: "ระบบ", needs: ["page.admin", "role.manage"] },
  { id: "units", label: "หน่วยงานใหม่", icon: FilePlus2, group: "ระบบ", needs: ["page.roster"], show: (me) => canCreateUnit(me) || me.permissions.includes("unit.approve") || me.permissions.includes("unit.request") },
  { id: "titlerequests", label: "สร้าง Title ใหม่", icon: Tag, group: "ระบบ", needs: [], show: (me) => isExecutive(me) || me.permissions.includes("title.request") },
  { id: "control", label: "ควบคุมเกม", icon: Gamepad2, group: "ระบบ", needs: [], ownerOnly: true },
  { id: "logs", label: "Log", icon: ScrollText, group: "ระบบ", needs: ["page.logs", "log.view"] },
];

/** เจ้าของ (รวมเจ้าของแมพ) หรือบอร์ดบริหาร */
const isExecutive = (me: Me) => me.isOwner || me.roles.some((r) => r.key === "board" && !r.teamScope);

/** ซ่อนเมนูตามสิทธิ์ การตรวจจริงอยู่ที่เซิร์ฟเวอร์ */
export const visiblePages = (me: Me) => PAGES.filter((p) => (!p.activeOnly || me.user.status === "active") && (!p.ownerOnly || isExecutive(me)) && (!p.show || p.show(me)) && p.needs.every((n) => me.permissions.includes(n)));

function Sidebar({ me, page, onNavigate }: { me: Me; page: Page; onNavigate: (p: Page) => void }) {
  const { toast } = useFeedback();
  const pages = visiblePages(me);
  const top = [...me.roles].sort((a, b) => b.level - a.level)[0];
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        <span className="orbit grid size-11 place-items-center rounded-2xl border border-gold/30 bg-gradient-to-br from-gold/25 to-gold/5">
          <ShieldCheck className="size-6 text-gold drop-shadow-[0_0_8px_rgb(242_199_92/0.8)]" aria-hidden />
        </span>
        <div>
          <div className="text-gradient text-base font-bold leading-tight">ชีวิตทหารไทย</div>
          <div className="font-mono text-[10px] uppercase tracking-[0.3em] text-mute">Command</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3" aria-label="เมนูหลัก">
        {GROUPS.map((group) => {
          const items = pages.filter((p) => p.group === group);
          if (!items.length) return null;
          return (
            <div key={group} className="mb-5">
              <div className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-mute/60">{group}</div>
              {items.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  data-sound="nav"
                  aria-current={id === page ? "page" : undefined}
                  onClick={() => onNavigate(id)}
                  className={cx(
                    "group relative mb-1 flex min-h-10 w-full items-center gap-3 rounded-xl px-3 py-2 text-sm transition duration-200",
                    id === page
                      ? "bg-gradient-to-r from-sky-tac/20 via-emerald-tac/10 to-transparent font-semibold text-ink"
                      : "text-mute hover:translate-x-1 hover:bg-white/[0.06] hover:text-ink",
                  )}
                >
                  {id === page && <span className="absolute left-0 h-5 w-1 rounded-r-full bg-gradient-to-b from-sky-tac to-emerald-tac shadow-[0_0_12px_rgb(76_201_255/0.9)]" aria-hidden />}
                  <Icon className={cx("size-4 transition", id === page ? "text-sky-tac" : "group-hover:text-sky-tac")} aria-hidden />
                  {label}
                </button>
              ))}
            </div>
          );
        })}
      </nav>

      <div className="card m-3 flex items-center gap-3 !rounded-2xl p-3">
        <Avatar m={me.user} className="size-10 !ring-2 !ring-sky-tac/50" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{me.user.name}</div>
          <div className="truncate text-xs" style={{ color: top?.color }}>{top?.name ?? "สมาชิก"}</div>
          {me.user.rankFromGroup && <div className="truncate text-xs text-gold" title={me.user.rank ?? ""}>{me.user.rank}</div>}
        </div>
        <Button
          variant="ghost"
          icon={LogOut}
          aria-label="ออกจากระบบ"
          title="ออกจากระบบ"
          className="relative z-10"
          onClick={() => api("/auth/logout", "POST").then(() => location.assign("/"), (e) => toast(e.message, "error"))}
        />
      </div>
      <VersionBadge className="-mt-1 pb-2 text-center" />
    </div>
  );
}

/** แถบเมนูล่างบนมือถือ: หน้าที่ใช้บ่อย 4 อย่าง + ปุ่มเปิดเมนูทั้งหมด */
const TAB_ORDER: Page[] = ["profile", "trainings", "tasks", "points", "news", "members", "roster", "overview", "regiments", "handbook"];
const TAB_LABEL: Partial<Record<Page, string>> = { trainings: "ฝึก", tasks: "งาน", points: "คะแนน", roster: "ทำเนียบ", regiments: "กรม", handbook: "ข้อมูล" };

function BottomNav({ me, page, onNavigate, onMore }: { me: Me; page: Page; onNavigate: (p: Page) => void; onMore: () => void }) {
  const allowed = visiblePages(me);
  const tabs = TAB_ORDER.map((id) => allowed.find((p) => p.id === id)).filter((p) => !!p).slice(0, 4);
  const item = "relative flex min-h-14 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] transition active:scale-90";
  const inMore = !tabs.some((t) => t.id === page);
  return (
    <div className="fixed inset-x-0 bottom-0 z-20 px-3 pb-[max(0.6rem,env(safe-area-inset-bottom))] lg:hidden">
      <div className="flex gap-1 rounded-3xl border border-white/10 bg-panel/85 p-1.5 shadow-2xl shadow-black/60 backdrop-blur-xl">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" data-tab data-sound="nav" aria-current={id === page ? "page" : undefined} onClick={() => onNavigate(id)}
            className={cx(item, id === page ? "font-semibold text-ink" : "text-mute")}>
            {id === page && <span className="absolute inset-0 animate-pop rounded-2xl bg-gradient-to-b from-sky-tac/25 to-emerald-tac/10" aria-hidden />}
            <Icon className={cx("relative size-5", id === page && "text-sky-tac drop-shadow-[0_0_6px_rgb(76_201_255/0.9)]")} aria-hidden />
            <span className="relative">{TAB_LABEL[id] ?? label}</span>
          </button>
        ))}
        <button type="button" data-tab onClick={onMore} className={cx(item, inMore ? "font-semibold text-sky-tac" : "text-mute")}>
          <Menu className="size-5" aria-hidden />
          <span>เมนู</span>
        </button>
      </div>
    </div>
  );
}

function SystemStatus() {
  const [online, setOnline] = useState<boolean | null>(null);
  useEffect(() => {
    const check = () => fetch("/healthz").then((r) => setOnline(r.ok), () => setOnline(false));
    check();
    // ถามไม่ถี่ และเฉพาะตอนดูหน้าอยู่ ฐานข้อมูล Neon จะได้พักได้
    const timer = setInterval(() => !document.hidden && check(), 5 * 60_000);
    return () => clearInterval(timer);
  }, []);
  const [color, text] =
    online === null ? ["bg-mute", "กำลังตรวจ"] : online ? ["bg-emerald-tac", "ระบบออนไลน์"] : ["bg-danger", "ติดต่อระบบไม่ได้"];
  return (
    <span className="flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1 text-xs text-mute">
      <span className={cx("size-2 rounded-full", color, online && "animate-pulse shadow-[0_0_8px_rgb(52_227_166)]")} aria-hidden />
      <span className="max-sm:sr-only">{text}</span>
    </span>
  );
}

function SoundToggle() {
  const [on, setOn] = useState(soundEnabled);
  return (
    <Button
      variant="ghost"
      icon={on ? Volume2 : VolumeX}
      aria-label={on ? "ปิดเสียง" : "เปิดเสียง"}
      aria-pressed={on}
      title={on ? "ปิดเสียง" : "เปิดเสียง"}
      onClick={() => {
        setSoundEnabled(!on);
        setOn(!on);
        if (!on) play("success");
      }}
    />
  );
}

export function Shell({ me, page, onNavigate, children }: { me: Me; page: Page; onNavigate: (p: Page) => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const info = PAGES.find((p) => p.id === page)!;
  const Icon = info.icon;
  const go = (p: Page) => {
    setOpen(false);
    onNavigate(p);
    window.scrollTo({ top: 0 });
  };
  return (
    <div className="lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-20 hidden w-64 border-r border-white/10 bg-panel/60 backdrop-blur-xl lg:block">
        <Sidebar me={me} page={page} onNavigate={go} />
      </aside>
      {open && (
        <Drawer title="เมนู" side="left" onClose={() => setOpen(false)}>
          <Sidebar me={me} page={page} onNavigate={go} />
        </Drawer>
      )}
      <header className="sticky top-0 z-10 border-b border-white/10 bg-obsidian/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5 lg:px-8">
          <Button variant="ghost" icon={Menu} aria-label="เปิดเมนู" className="lg:hidden" onClick={() => setOpen(true)} />
          <span key={`icon-${page}`} className="hidden size-10 animate-pop place-items-center rounded-2xl bg-gradient-to-br from-sky-tac to-emerald-tac text-obsidian shadow-lg shadow-sky-tac/30 sm:grid">
            <Icon className="size-5" aria-hidden />
          </span>
          <h1 key={page} className="mr-auto min-w-0 animate-rise truncate text-xl font-bold">{info.label}</h1>
          <SoundToggle />
          <SystemStatus />
        </div>
      </header>
      <main key={page} className="page mx-auto max-w-6xl px-4 pb-32 pt-5 lg:px-8 lg:pb-16">{children}</main>
      <BottomNav me={me} page={page} onNavigate={go} onMore={() => setOpen(true)} />
    </div>
  );
}
