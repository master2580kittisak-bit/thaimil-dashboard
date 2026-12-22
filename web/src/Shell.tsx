/** โครงเว็บ: จอใหญ่มีแถบหมวดด้านซ้าย มือถือมีแถบล่าง หน้าในหมวดเดียวกันสลับด้วยแท็บด้านบน */
import { LayoutGrid, LogOut, Search, UserRound, Volume2, VolumeX, WifiOff, X } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { api, type Me } from "./api";
import emblem from "./assets/favicon.png";
import { Button, cx, Dialog, inputClass, Modal, Switch, useFeedback } from "./components";
import { PageTile } from "./Home";
import { GROUP_LOOK, GROUPS, PAGES, visiblePages, type Page } from "./pages";
import { Avatar, Rank, RoleChip } from "./shared";
import { play, setSoundEnabled, setSoundVolume, soundEnabled, soundVolume, subscribeSound } from "./sound";
import { VersionBadge } from "./VersionBadge";

type Go = (p: Page) => void;

function Rail({ me, page, onNavigate, onMenu }: { me: Me; page: Page; onNavigate: Go; onMenu: () => void }) {
  const pages = visiblePages(me);
  const group = PAGES.find((p) => p.id === page)!.group;
  const item = "group flex w-full flex-col items-center gap-1 rounded-2xl py-1.5 text-xs transition-colors";
  const tile = "grid h-9 w-14 place-items-center rounded-xl transition-colors";
  return (
    <aside className="no-bar fixed inset-y-0 left-0 z-20 hidden w-24 flex-col items-center gap-1 overflow-y-auto bg-panel px-2 py-3 lg:flex">
      <img src={emblem} alt="ทหารสยาม | RTA" className="mb-2 size-14 shrink-0 rounded-2xl" />
      <nav className="w-full space-y-0.5" aria-label="หมวดหลัก">
        {GROUPS.map((g) => {
          const first = pages.find((p) => p.group === g);
          if (!first) return null;
          const [Icon, label] = GROUP_LOOK[g];
          const on = g === group;
          return (
            <button key={g} type="button" data-sound="nav" aria-current={on ? "true" : undefined} onClick={() => onNavigate(first.id)} className={cx(item, on ? "font-semibold text-ink" : "text-mute hover:text-ink")}>
              <span className={cx(tile, on ? "bg-sky-tac text-obsidian" : "group-hover:bg-white/[0.07]")}><Icon className="size-5" aria-hidden /></span>
              {label}
            </button>
          );
        })}
      </nav>
      <button type="button" data-sound="none" onClick={onMenu} className={cx(item, "mt-auto text-mute hover:text-ink")}>
        <span className={cx(tile, "group-hover:bg-white/[0.07]")}><LayoutGrid className="size-5" aria-hidden /></span>
        เมนูทั้งหมด
      </button>
    </aside>
  );
}

/** แท็บของหน้าที่อยู่หมวดเดียวกัน */
function SectionTabs({ me, page, onNavigate }: { me: Me; page: Page; onNavigate: Go }) {
  const group = PAGES.find((p) => p.id === page)!.group;
  const pages = visiblePages(me).filter((p) => p.group === group);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const el = current.current;
    // เลื่อนเฉพาะแถบแท็บ ไม่เลื่อนทั้งหน้า
    el?.parentElement?.scrollTo({ left: el.offsetLeft - (el.parentElement.clientWidth - el.clientWidth) / 2 });
  }, [page]);
  if (pages.length < 2) return null;
  return (
    <nav className="no-bar relative mx-auto flex max-w-6xl gap-1 overflow-x-auto px-3 lg:px-7" aria-label={`หน้าในหมวด${group}`}>
      {pages.map(({ id, label }) => (
        <button key={id} ref={id === page ? current : undefined} type="button" data-sound="nav" aria-current={id === page ? "page" : undefined} onClick={() => onNavigate(id)}
          className={cx("relative min-h-11 shrink-0 whitespace-nowrap px-3 text-sm transition-colors", id === page ? "font-semibold text-ink" : "text-mute hover:text-ink")}>
          {label}
          {id === page && <span className="absolute inset-x-3 bottom-0 h-[3px] rounded-t-full bg-sky-tac" aria-hidden />}
        </button>
      ))}
    </nav>
  );
}

/** เมนูทุกหน้า แยกตามหมวด พิมพ์ค้นหาได้ */
function Launcher({ me, page, onNavigate, onClose }: { me: Me; page: Page; onNavigate: Go; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const input = useRef<HTMLInputElement>(null);
  // มือถือไม่โฟกัสให้ แป้นพิมพ์จะได้ไม่เด้งบังเมนู
  useEffect(() => {
    if (matchMedia("(pointer: fine)").matches) input.current?.focus();
  }, []);
  const q = search.trim().toLowerCase();
  const shown = visiblePages(me).filter((p) => !q || `${p.label} ${p.hint} ${p.group}`.toLowerCase().includes(q));
  return (
    <Dialog onClose={onClose} labelledBy="เมนูทั้งหมด" className="mx-auto mb-0 mt-auto w-full sm:my-auto sm:w-[calc(100%-2rem)] sm:max-w-4xl">
      <div className="flex h-[88dvh] animate-sheet flex-col rounded-t-3xl bg-obsidian sm:h-[min(44rem,85dvh)] sm:animate-pop sm:rounded-3xl">
        <form className="flex items-center gap-2 p-4" onSubmit={(e) => { e.preventDefault(); if (q && shown[0]) onNavigate(shown[0].id); }}>
          <label className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-4 size-4 text-mute" aria-hidden />
            <input ref={input} type="search" value={search} onChange={(e) => setSearch(e.target.value)} className={cx(inputClass, "pl-10")} placeholder="พิมพ์ชื่อเมนู เช่น งาน ฝึก ยศ" aria-label="ค้นหาเมนู" enterKeyHint="go" />
          </label>
          <Button variant="ghost" data-sound="none" icon={X} aria-label="ปิดเมนู" onClick={onClose} />
        </form>
        <div className="flex-1 space-y-5 overflow-y-auto overscroll-contain px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          {!shown.length && <p className="py-12 text-center text-sm text-mute">ไม่พบเมนูชื่อนี้ ลองคำที่สั้นลง</p>}
          {GROUPS.map((group) => {
            const items = shown.filter((p) => p.group === group);
            if (!items.length) return null;
            return (
              <section key={group}>
                {group !== "หน้าหลัก" && <h2 className="mb-2 text-sm font-semibold text-mute">{group}</h2>}
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((p) => <PageTile key={p.id} id={p.id} current={p.id === page} onClick={() => onNavigate(p.id)} />)}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}

/** แถบล่างบนมือถือ: หน้าที่ใช้บ่อย 4 อย่าง + ปุ่มเมนู */
const TAB_ORDER: Page[] = ["home", "trainings", "tasks", "points", "profile", "news", "handbook", "roster"];
const TAB_LABEL: Partial<Record<Page, string>> = { trainings: "ฝึก", tasks: "งาน", points: "คะแนน", roster: "ทำเนียบ", handbook: "ข้อมูล" };

function BottomNav({ me, page, onNavigate, onMenu }: { me: Me; page: Page; onNavigate: Go; onMenu: () => void }) {
  const allowed = visiblePages(me);
  const tabs = TAB_ORDER.map((id) => allowed.find((p) => p.id === id)).filter((p) => !!p).slice(0, 4);
  const inMenu = !tabs.some((t) => t.id === page); // หน้านี้ไม่มีในแถบล่าง
  const item = "flex min-h-15 flex-1 flex-col items-center justify-center gap-0.5 text-xs transition active:scale-90";
  const tile = "grid h-7 w-12 place-items-center rounded-full transition-colors";
  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 flex bg-panel px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-12px_30px_rgb(0_0_0/0.45)] lg:hidden" aria-label="เมนูลัด">
      {tabs.map(({ id, label, icon: Icon }) => (
        <button key={id} type="button" data-sound="nav" aria-current={id === page ? "page" : undefined} onClick={() => onNavigate(id)} className={cx(item, id === page ? "font-semibold text-ink" : "text-mute")}>
          <span className={cx(tile, id === page && "bg-sky-tac text-obsidian")}><Icon className="size-5" aria-hidden /></span>
          {TAB_LABEL[id] ?? label}
        </button>
      ))}
      <button type="button" data-sound="none" onClick={onMenu} className={cx(item, inMenu ? "font-semibold text-ink" : "text-mute")}>
        <span className={cx(tile, inMenu && "bg-sky-tac text-obsidian")}><LayoutGrid className="size-5" aria-hidden /></span>
        เมนู
      </button>
    </nav>
  );
}

/** เตือนเฉพาะตอนติดต่อเซิร์ฟเวอร์ไม่ได้จริง */
function useOffline() {
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const check = () => fetch("/healthz").then((r) => setOffline(r.status >= 500), () => setOffline(true));
    check();
    // ถามไม่ถี่ และเฉพาะตอนดูหน้าอยู่ ฐานข้อมูล Neon จะได้พักได้
    const timer = setInterval(() => !document.hidden && check(), 5 * 60_000);
    return () => clearInterval(timer);
  }, []);
  return offline;
}

const useSoundOn = () => useSyncExternalStore(subscribeSound, soundEnabled);
const toggleSound = (on: boolean) => {
  setSoundEnabled(on);
  if (on) play("on");
};

function Account({ me, onNavigate, onClose }: { me: Me; onNavigate: Go; onClose: () => void }) {
  const { toast } = useFeedback();
  const on = useSoundOn();
  const volume = useSyncExternalStore(subscribeSound, soundVolume);
  return (
    <Modal title="บัญชีและเสียง" onClose={onClose}>
      <div className="flex items-center gap-4">
        <Avatar m={me.user} className="size-16 text-2xl" />
        <div className="min-w-0">
          <div className="break-words text-lg font-semibold">{me.user.name}</div>
          <Rank name={me.user.rank} />
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">{me.roles.map((r) => <RoleChip key={`${r.id}${r.teamScope}`} role={r} />)}</div>

      <div className="mt-5 rounded-2xl bg-obsidian/60 p-4">
        <div className="flex items-center gap-3 text-sm">
          {on ? <Volume2 className="size-5 text-sky-tac" aria-hidden /> : <VolumeX className="size-5 text-mute" aria-hidden />}
          <span className="mr-auto font-medium">เสียงเอฟเฟกต์</span>
          <Switch label="เสียงเอฟเฟกต์" checked={on} onChange={toggleSound} />
        </div>
        <label className={cx("mt-4 flex items-center gap-3 text-sm", !on && "opacity-45")}>
          ความดัง
          <input type="range" min={0} max={100} step={5} value={volume} disabled={!on} onChange={(e) => setSoundVolume(Number(e.target.value))}
            onPointerUp={() => play("success")} onKeyUp={() => play("success")} className="h-11 min-w-0 flex-1 accent-sky-tac" />
          <span className="w-9 text-right font-mono">{volume}</span>
        </label>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Button data-sound="nav" icon={UserRound} onClick={() => onNavigate("profile")}>ดูโปรไฟล์</Button>
        <Button variant="danger" icon={LogOut} onClick={() => api("/auth/logout", "POST").then(() => location.assign("/"), (e) => toast(e.message, "error"))}>ออกจากระบบ</Button>
      </div>
      <VersionBadge className="mt-4 text-center" />
    </Modal>
  );
}

export function Shell({ me, page, onNavigate, children }: { me: Me; page: Page; onNavigate: Go; children: ReactNode }) {
  const [panel, setPanel] = useState<"menu" | "account" | null>(null);
  const offline = useOffline();
  const sound = useSoundOn();
  const info = PAGES.find((p) => p.id === page)!;
  const go: Go = (p) => {
    setPanel(null);
    onNavigate(p);
  };
  useEffect(() => {
    document.title = `${info.label} · ทหารสยาม | RTA`;
  }, [info.label]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ไม่เปิดซ้อนกล่องที่กำลังกรอกอยู่
      if ((e.ctrlKey || e.metaKey) && e.code === "KeyK" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        setPanel("menu");
      }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="lg:pl-24">
      <Rail me={me} page={page} onNavigate={go} onMenu={() => setPanel("menu")} />
      <header className="official-bar sticky top-0 z-10 bg-obsidian/92 shadow-[0_1px_0_rgb(214_206_170/0.12)] backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center gap-1.5 px-4 py-2.5 lg:px-8">
          <img src={emblem} alt="" className="mr-1.5 size-9 rounded-xl lg:hidden" />
          <div className="mr-auto min-w-0">
            <h1 className="truncate text-xl font-bold leading-tight lg:text-2xl">{info.label}</h1>
            <p className="truncate text-xs text-mute max-sm:hidden">{info.hint}</p>
            <span key={page} className="title-rule max-sm:hidden" aria-hidden />
          </div>
          <button type="button" data-sound="none" onClick={() => setPanel("menu")} className="hidden min-h-11 w-56 items-center gap-2 rounded-xl bg-panel px-3.5 text-sm text-mute transition-colors hover:bg-raised hover:text-ink md:flex">
            <Search className="size-4" aria-hidden /> ค้นหาเมนู
            <kbd className="ml-auto rounded-md bg-white/[0.08] px-1.5 py-0.5 font-sans text-xs">Ctrl K</kbd>
          </button>
          <Button variant="ghost" data-sound="none" icon={sound ? Volume2 : VolumeX} aria-label={sound ? "ปิดเสียง" : "เปิดเสียง"} title={sound ? "ปิดเสียง" : "เปิดเสียง"} onClick={() => toggleSound(!sound)} />
          <button type="button" data-sound="none" aria-label="บัญชีและเสียง" onClick={() => setPanel("account")} className="grid size-11 place-items-center rounded-full transition active:scale-95">
            <Avatar m={me.user} className="size-10 !ring-2 !ring-sky-tac/70" />
          </button>
        </div>
        <SectionTabs me={me} page={page} onNavigate={go} />
        {offline && (
          <p role="alert" className="flex items-center justify-center gap-2 bg-danger px-4 py-1.5 text-sm font-medium text-obsidian">
            <WifiOff className="size-4 shrink-0" aria-hidden /> ติดต่อระบบไม่ได้ ข้อมูลอาจไม่ล่าสุด
          </p>
        )}
      </header>
      <main key={page} className="page mx-auto max-w-6xl px-4 pb-28 pt-5 lg:px-8 lg:pb-16">{children}</main>
      <BottomNav me={me} page={page} onNavigate={go} onMenu={() => setPanel("menu")} />
      {panel === "menu" && <Launcher me={me} page={page} onNavigate={go} onClose={() => setPanel(null)} />}
      {panel === "account" && <Account me={me} onNavigate={go} onClose={() => setPanel(null)} />}
    </div>
  );
}
