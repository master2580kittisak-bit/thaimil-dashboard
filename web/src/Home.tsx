/** หน้าหลัก: บอกสิ่งที่ต้องทำต่อ แล้วตามด้วยงาน การฝึก ประกาศ และทางลัด */
import { ArrowRight, CalendarCheck, ClipboardCheck, GraduationCap, ListTodo, Megaphone, Pin, Scale, ShieldCheck, Target, Undo2, type LucideIcon } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { api, type Announcement, type Me } from "./api";
import type { MyTask } from "./Assignments";
import parade from "./assets/parade.webp";
import paradeSmall from "./assets/parade-sm.webp";
import { Button, Card, Chevrons, cx, SectionTitle, Skeleton } from "./components";
import { InstallHint } from "./appShell";
import { SiteLinks } from "./Links";
import { PAGES, visiblePages, type Page } from "./pages";
import type { Score } from "./Points";
import { Checklist } from "./Profile";
import { RobloxLink } from "./RobloxLink";
import { OFFENCES, stageOf, type Offence, type StageKey } from "../../src/server/services/courtRules";
import { Avatar, DateTile, fromNow, Rank, time } from "./shared";
import type { MyItem, OpenItem } from "./Training";

/** undefined = กำลังโหลด, null = โหลดไม่ได้ (แต่ละกล่องพังแยกกัน ไม่ทำให้ทั้งหน้าใช้ไม่ได้) */
function useGet<T>(path: string | null): T | null | undefined {
  const [data, setData] = useState<T | null | undefined>(undefined);
  useEffect(() => {
    if (path) api<T>(path).then(setData, () => setData(null));
    else setData(null);
  }, [path]);
  return data;
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? "ดึกแล้ว พักบ้างนะ" : h < 12 ? "สวัสดีตอนเช้า" : h < 17 ? "สวัสดีตอนบ่าย" : "สวัสดีตอนเย็น";
};

interface Next { icon: LucideIcon; title: string; detail: string; cta: string; page: Page }

interface Duty { cases: { id: number; choices: string[]; stage: StageKey; offence: Offence; dueAt: string | null }[] }
interface Daily { daily: { code: string; title: string; points: number; goal: number; value: number; unit: string; done: boolean }[] }

function nextStep(tasks: MyTask[], mine: MyItem[], open: OpenItem[], duty: Duty | null, missions: Daily | null): Next {
  const due = duty?.cases.find((c) => c.choices.length && c.stage !== "appeal") ?? duty?.cases.find((c) => c.choices.length);
  if (due) return { icon: Scale, title: `${stageOf(due.stage).label}: ${OFFENCES[due.offence].label}`, detail: due.dueAt ? `ครบกำหนด ${time(due.dueAt)} (${fromNow(due.dueAt)})` : "ศาลรอคุณอยู่", cta: "เปิดคดี", page: "court" };
  const todo = tasks.filter((t) => !t.cancelled);
  const returned = todo.find((t) => t.status === "returned");
  if (returned) return { icon: Undo2, title: `แก้งาน "${returned.title}"`, detail: returned.reviewNote ?? "ผู้ตรวจส่งกลับให้แก้", cta: "ไปแก้งาน", page: "tasks" };
  const pending = todo.filter((t) => t.status === "pending").sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0];
  if (pending) return { icon: ListTodo, title: `ส่งงาน "${pending.title}"`, detail: `ส่งภายใน ${time(pending.dueAt)} ได้ ${pending.points} คะแนน`, cta: "ไปส่งงาน", page: "tasks" };
  const soon = mine.filter((t) => t.myStatus === "applied" && t.status === "open" && new Date(t.endsAt).getTime() > Date.now()).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  if (soon) return { icon: CalendarCheck, title: `เตรียมตัวฝึก "${soon.title}"`, detail: `เริ่ม ${time(soon.startsAt)} (${fromNow(soon.startsAt)})`, cta: "ดูการฝึก", page: "mytrainings" };
  const join = open.find((t) => !t.applied && !t.blocked && !t.started && t.taken < t.capacity);
  if (join) return { icon: GraduationCap, title: `สมัครฝึก "${join.title}"`, detail: `เหลือ ${join.capacity - join.taken} ที่ เริ่ม ${time(join.startsAt)}`, cta: "ดูและสมัคร", page: "trainings" };
  const mission = missions?.daily.find((m) => !m.done);
  if (mission) return { icon: Target, title: mission.title, detail: `ภารกิจวันนี้ ได้ ${mission.points} คะแนน`, cta: "ดูภารกิจ", page: "missions" };
  return { icon: ShieldCheck, title: "ไม่มีงานค้าง", detail: "ดูคะแนนของคุณ หรืออ่านประกาศล่าสุดด้านล่างได้", cta: "ดูคะแนน", page: "points" };
}

function Panel({ icon: Icon, title, action, children }: { icon: LucideIcon; title: string; action: { label: string; go: () => void }; children: ReactNode }) {
  return (
    <Card className="flex flex-col p-2">
      <div className="flex items-center gap-2.5 py-1 pl-3 pr-1">
        <Icon className="size-4.5 text-sky-tac" aria-hidden />
        <h2 className="mr-auto text-base font-semibold">{title}</h2>
        <Button variant="ghost" data-sound="nav" className="!text-xs" aria-label={`${action.label}: ${title}`} onClick={action.go}>{action.label}</Button>
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
    </Card>
  );
}

const Row = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <button type="button" data-sound="nav" onClick={onClick} className="flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors hover:bg-white/[0.05]">{children}</button>
);
const Quiet = ({ children }: { children: ReactNode }) => <p className="m-auto px-3 py-8 text-center text-sm text-mute">{children}</p>;
const Loading = () => <div className="space-y-2 p-2"><Skeleton className="h-14" /><Skeleton className="h-14" /></div>;

/** ทางลัดเรียงตามคนใช้: งานของทีมงานมาก่อน ถ้าไม่ใช่ทีมงานจะเหลือของสมาชิกทั่วไป */
const SHORTCUTS: Page[] = ["treasury", "courtdesk", "salary", "missions", "court", "idcard", "bank", "prizes", "moneywatch", "cardcheck", "carddesk", "review", "traindesk", "assign", "trainer", "trainreview", "members", "overview", "profile", "mytrainings", "scoutcamp", "roster", "scores", "regiments", "handbook", "customize"];

export function Home({ me, onNavigate, onChanged }: { me: Me; onNavigate: (p: Page) => void; onChanged: () => void }) {
  const active = me.user.status === "active";
  const allowed = new Set(visiblePages(me).map((p) => p.id));
  const points = useGet<{ score: Score }>(allowed.has("points") ? "/api/points/me" : null);
  const tasks = useGet<{ items: MyTask[] }>(allowed.has("tasks") ? "/api/assignments/mine" : null);
  const open = useGet<{ items: OpenItem[] }>(allowed.has("trainings") ? "/api/trainings" : null);
  const mine = useGet<{ items: MyItem[] }>(allowed.has("mytrainings") ? "/api/trainings/mine" : null);
  const news = useGet<{ announcements: Announcement[] }>(allowed.has("news") ? "/api/announcements" : null);

  const duty = useGet<Duty>(allowed.has("court") && active ? "/api/court" : null);
  const missions = useGet<Daily>(allowed.has("missions") ? "/api/missions" : null);

  const ready = duty !== undefined && missions !== undefined && tasks !== undefined && open !== undefined && mine !== undefined;
  const failed = active && (tasks === null || open === null || mine === null);
  const next = ready && active && !failed ? nextStep(tasks?.items ?? [], mine?.items ?? [], open?.items ?? [], duty, missions) : null;
  const todo = tasks?.items.filter((t) => !t.cancelled && (t.status === "pending" || t.status === "returned")) ?? [];
  const upcoming = open?.items.filter((t) => !t.started) ?? [];
  const posts = news?.announcements.filter((a) => a.category !== "knowledge").slice(0, 3) ?? [];
  const score = points?.score;
  const shortcuts = SHORTCUTS.filter((id) => allowed.has(id)).slice(0, 8).map((id) => PAGES.find((p) => p.id === id)!);

  return (
    <>
      <section className="relative overflow-hidden rounded-3xl bg-panel">
        <picture>
          <source media="(min-width: 640px)" srcSet={parade} />
          <img src={paradeSmall} alt="" className="absolute inset-x-0 top-0 h-44 w-full object-cover object-[50%_40%] sm:h-full sm:object-[50%_30%]" />
        </picture>
        <div className="hero-fade absolute inset-0" aria-hidden />
        <div className="relative flex flex-col gap-6 p-5 pt-28 sm:p-8 lg:min-h-80 lg:p-10">
          <div className="flex items-center gap-4">
            <Avatar m={me.user} className="size-16 text-2xl !ring-2 !ring-gold/80 sm:size-20" />
            <div className="min-w-0">
              <p className="text-sm text-ink/85">{greeting()}</p>
              <h2 className="break-words text-2xl font-bold leading-tight sm:text-4xl">{me.user.name}</h2>
              <Rank name={me.user.rank} />
            </div>
          </div>

          {active && !failed && (
            <div className="mt-auto flex max-w-2xl flex-wrap items-center gap-4 rounded-2xl border border-gold/35 bg-obsidian/85 p-4">
              {next ? (
                <>
                  <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-gold text-obsidian"><next.icon className="size-6" aria-hidden /></span>
                  <div className="min-w-0 flex-1 basis-48">
                    <h3 className="break-words text-base font-semibold sm:text-lg">{next.title}</h3>
                    <p className="line-clamp-2 break-words text-sm text-mute">{next.detail}</p>
                  </div>
                  <Button variant="primary" data-sound="nav" className="max-sm:w-full" onClick={() => onNavigate(next.page)}>{next.cta} <ArrowRight className="size-4" aria-hidden /></Button>
                </>
              ) : (
                <Skeleton className="h-12 w-full" />
              )}
            </div>
          )}
        </div>
      </section>

      <InstallHint onOpen={() => onNavigate("install")} />
      <SiteLinks onManage={() => onNavigate("links")} />

      {/* บัญชียังไม่เปิด: ทำขั้นตอนได้จากหน้านี้เลย */}
      {!active && (
        <>
          <Checklist me={me} />
          <div className="mt-4"><RobloxLink me={me} onChanged={onChanged} /></div>
        </>
      )}

      {score && (
        <Card className="mt-4 flex flex-wrap items-center gap-x-8 gap-y-4 p-5">
          <div className="min-w-0 flex-1 basis-64">
            <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3">
              <h2 className="text-base font-semibold">{score.next ? `เลื่อนเป็น ${score.next.name}` : score.inGroup ? "ยศนี้เลื่อนโดยผู้บังคับบัญชา" : "ยังไม่พบยศในกลุ่ม Roblox"}</h2>
              {score.next && <span className="text-sm text-mute"><b className="font-mono text-lg text-gold">{score.points}</b> จาก {score.next.required} คะแนน</span>}
            </div>
            {score.next && <Chevrons value={score.points} max={score.next.required} label="คะแนนเลื่อนยศ" />}
          </div>
          <div className="flex items-center gap-6">
            <div>
              <div className="font-mono text-2xl font-semibold">{score.conduct}<span className="text-sm text-mute">/100</span></div>
              <div className="text-xs text-mute">ความประพฤติ</div>
            </div>
            <Button data-sound="nav" onClick={() => onNavigate("points")}>ดูที่มาคะแนน</Button>
          </div>
        </Card>
      )}

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {allowed.has("missions") && (
          <Panel icon={Target} title="ภารกิจวันนี้" action={{ label: "ดูทั้งหมด", go: () => onNavigate("missions") }}>
            {missions === undefined ? <Loading /> : missions === null ? <Quiet>โหลดภารกิจไม่ได้ ลองรีเฟรชหน้า</Quiet> : missions.daily.map((m) => (
              <Row key={m.code} onClick={() => onNavigate("missions")}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{m.title}</span>
                  <span className="block text-xs text-mute">{m.done ? "สำเร็จแล้ว" : `${m.value} จาก ${m.goal} ${m.unit}`}</span>
                </span>
                <span className={cx("font-mono text-sm font-semibold", m.done ? "text-emerald-tac" : "text-gold")}>+{m.points}</span>
              </Row>
            ))}
          </Panel>
        )}
        {allowed.has("tasks") && (
          <Panel icon={ListTodo} title={todo.length ? `งานที่ต้องส่ง ${todo.length}` : "งานที่ต้องส่ง"} action={{ label: "ดูทั้งหมด", go: () => onNavigate("tasks") }}>
            {tasks === undefined ? <Loading /> : tasks === null ? <Quiet>โหลดงานไม่ได้ ลองรีเฟรชหน้า</Quiet> : !todo.length ? <Quiet>ไม่มีงานค้าง</Quiet> : todo.slice(0, 3).map((t) => (
              <Row key={t.id} onClick={() => onNavigate("tasks")}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{t.title}</span>
                  <span className={cx("block text-xs", new Date(t.dueAt).getTime() < Date.now() ? "text-danger" : "text-mute")}>{t.status === "returned" ? "ส่งกลับให้แก้ " : ""}{fromNow(t.dueAt)}</span>
                </span>
                <span className="font-mono text-sm font-semibold text-emerald-tac">+{t.points}</span>
              </Row>
            ))}
          </Panel>
        )}
        {allowed.has("trainings") && (
          <Panel icon={GraduationCap} title="การฝึกที่เปิดรับ" action={{ label: "ดูทั้งหมด", go: () => onNavigate("trainings") }}>
            {open === undefined ? <Loading /> : open === null ? <Quiet>โหลดการฝึกไม่ได้ ลองรีเฟรชหน้า</Quiet> : !upcoming.length ? <Quiet>ยังไม่มีรอบฝึกเปิดรับ</Quiet> : upcoming.slice(0, 3).map((t) => (
              <Row key={t.id} onClick={() => onNavigate("trainings")}>
                <DateTile iso={t.startsAt} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{t.title}</span>
                  <span className="block text-xs text-mute">{t.applied ? "คุณสมัครแล้ว" : t.taken >= t.capacity ? "เต็มแล้ว" : `เหลือ ${t.capacity - t.taken} ที่`}</span>
                </span>
              </Row>
            ))}
          </Panel>
        )}
        {allowed.has("news") && (
          <Panel icon={Megaphone} title="ประกาศ" action={{ label: "ดูทั้งหมด", go: () => onNavigate("news") }}>
            {news === undefined ? <Loading /> : news === null ? <Quiet>โหลดประกาศไม่ได้ ลองรีเฟรชหน้า</Quiet> : !posts.length ? <Quiet>ยังไม่มีประกาศ</Quiet> : posts.map((a) => (
              <Row key={a.id} onClick={() => onNavigate("news")}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-medium">{a.pinned && <Pin className="size-3.5 shrink-0 text-gold" aria-label="ปักหมุด" />}<span className="truncate">{a.title}</span></span>
                  <span className="block truncate text-xs text-mute">{a.body}</span>
                </span>
              </Row>
            ))}
          </Panel>
        )}
      </div>

      <SectionTitle icon={ClipboardCheck}>ทางลัด</SectionTitle>
      <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
        {shortcuts.map((p) => <PageTile key={p.id} id={p.id} onClick={() => onNavigate(p.id)} />)}
      </div>
    </>
  );
}

export function PageTile({ id, current, onClick }: { id: Page; current?: boolean; onClick: () => void }) {
  const { icon: Icon, label, hint } = PAGES.find((p) => p.id === id)!;
  return (
    <button
      type="button"
      data-sound="nav"
      aria-current={current ? "page" : undefined}
      onClick={onClick}
      className={cx("group flex min-h-16 items-center gap-3 rounded-2xl p-3 text-left transition duration-200 active:scale-[0.98]", current ? "bg-sky-tac/16" : "bg-panel hover:bg-raised")}
    >
      <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl transition-colors", current ? "bg-sky-tac text-obsidian" : "bg-white/[0.07] text-sky-tac group-hover:bg-sky-tac group-hover:text-obsidian")}>
        <Icon className="size-5" aria-hidden />
      </span>
      <span className="min-w-0">
        <span className="block text-sm font-semibold leading-snug">{label}</span>
        <span className="block text-xs leading-snug text-mute">{hint}</span>
      </span>
    </button>
  );
}
