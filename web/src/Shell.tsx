import {
  Activity as ActivityIcon,
  BookOpen,
  FilePlus2,
  Gamepad2,
  Flag,
  Palette,
  Contact,
  LayoutDashboard,
  LogOut,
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

export type Page = "units" | "control" | "regiments" | "customize" | "activity" | "profile" | "news" | "handbook" | "roster" | "overview" | "members" | "roles" | "logs";

interface PageInfo { id: Page; label: string; icon: LucideIcon; group: "ทั่วไป" | "หลังบ้าน"; needs: string[]; activeOnly?: boolean; ownerOnly?: boolean; show?: (me: Me) => boolean }

const PAGES: PageInfo[] = [
  { id: "profile", label: "โปรไฟล์", icon: UserRound, group: "ทั่วไป", needs: [] },
  { id: "customize", label: "แต่งโปรไฟล์", icon: Palette, group: "ทั่วไป", needs: [], activeOnly: true },
  { id: "news", label: "ประกาศ", icon: Megaphone, group: "ทั่วไป", needs: ["page.profile"] },
  { id: "handbook", label: "ศูนย์ข้อมูล", icon: BookOpen, group: "ทั่วไป", needs: ["page.profile"] },
  { id: "roster", label: "ทำเนียบกำลังพล", icon: Contact, group: "ทั่วไป", needs: ["page.roster"] },
  { id: "regiments", label: "ศูนย์บัญชาการกรม", icon: Flag, group: "ทั่วไป", needs: ["page.roster"] },
  { id: "units", label: "หน่วยงานใหม่", icon: FilePlus2, group: "ทั่วไป", needs: ["page.roster"], show: (me) => canCreateUnit(me) || me.permissions.includes("unit.approve") },
  { id: "control", label: "ควบคุมเกม", icon: Gamepad2, group: "หลังบ้าน", needs: [], ownerOnly: true },
  { id: "overview", label: "ภาพรวม", icon: LayoutDashboard, group: "หลังบ้าน", needs: ["page.admin"] },
  { id: "members", label: "สมาชิก", icon: Users, group: "หลังบ้าน", needs: ["page.members", "member.view"] },
  { id: "activity", label: "ความเคลื่อนไหว", icon: ActivityIcon, group: "หลังบ้าน", needs: ["page.members", "member.view", "member.activity"] },
  { id: "roles", label: "บทบาท", icon: ShieldCheck, group: "หลังบ้าน", needs: ["page.admin", "role.manage"] },
  { id: "logs", label: "Log", icon: ScrollText, group: "หลังบ้าน", needs: ["page.logs", "log.view"] },
];

/** ซ่อนเมนูตามสิทธิ์ การตรวจจริงอยู่ที่เซิร์ฟเวอร์ */
export const visiblePages = (me: Me) => PAGES.filter((p) => (!p.activeOnly || me.user.status === "active") && (!p.ownerOnly || me.isOwner) && (!p.show || p.show(me)) && p.needs.every((n) => me.permissions.includes(n)));

function Sidebar({ me, page, onNavigate }: { me: Me; page: Page; onNavigate: (p: Page) => void }) {
  const { toast } = useFeedback();
  const pages = visiblePages(me);
  const top = [...me.roles].sort((a, b) => b.level - a.level)[0];
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        <span className="grid size-10 place-items-center rounded-xl border border-gold/40 bg-gold/10">
          <ShieldCheck className="size-5 text-gold" aria-hidden />
        </span>
        <div>
          <div className="font-bold leading-tight">ชีวิตทหารไทย</div>
          <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-mute">Command</div>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3" aria-label="เมนูหลัก">
        {(["ทั่วไป", "หลังบ้าน"] as const).map((group) => {
          const items = pages.filter((p) => p.group === group);
          if (!items.length) return null;
          return (
            <div key={group} className="mb-4">
              <div className="px-2 pb-1 text-xs font-medium text-mute/70">{group}</div>
              {items.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  data-sound="nav"
                  aria-current={id === page ? "page" : undefined}
                  onClick={() => onNavigate(id)}
                  className={cx(
                    "mb-0.5 flex w-full items-center gap-3 rounded-lg border px-3 py-2 text-sm transition",
                    id === page
                      ? "border-emerald-tac/25 bg-emerald-tac/10 font-semibold text-emerald-tac"
                      : "border-transparent text-mute hover:bg-white/5 hover:text-ink",
                  )}
                >
                  <Icon className="size-4" aria-hidden />
                  {label}
                </button>
              ))}
            </div>
          );
        })}
      </nav>

      <div className="m-3 flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <Avatar m={me.user} className="size-9" />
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
          onClick={() => api("/auth/logout", "POST").then(() => location.assign("/"), (e) => toast(e.message, "error"))}
        />
      </div>
      <VersionBadge className="-mt-1 pb-2 text-center" />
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
      <span className={cx("size-2 rounded-full", color, online && "animate-pulse")} aria-hidden />
      {text}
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
  const title = PAGES.find((p) => p.id === page)!.label;
  const go = (p: Page) => {
    setOpen(false);
    onNavigate(p);
  };
  return (
    <div className="lg:pl-64">
      <aside className="fixed inset-y-0 left-0 hidden w-64 border-r border-white/10 bg-panel/70 backdrop-blur lg:block">
        <Sidebar me={me} page={page} onNavigate={go} />
      </aside>
      {open && (
        <Drawer title="เมนู" side="left" onClose={() => setOpen(false)}>
          <Sidebar me={me} page={page} onNavigate={go} />
        </Drawer>
      )}
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b border-white/10 bg-obsidian/80 px-4 py-3 backdrop-blur lg:px-8">
        <Button variant="ghost" icon={Menu} aria-label="เปิดเมนู" className="lg:hidden" onClick={() => setOpen(true)} />
        <h1 className="mr-auto min-w-0 truncate text-lg font-semibold">{title}</h1>
        <SoundToggle />
        <SystemStatus />
      </header>
      <main key={page} className="mx-auto max-w-6xl animate-rise px-4 pb-16 pt-5 lg:px-8">{children}</main>
    </div>
  );
}
