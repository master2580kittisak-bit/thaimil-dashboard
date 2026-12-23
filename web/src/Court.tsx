/** ภารกิจประจำวัน คดีของฉัน กระดานนัดศาล ร้องทุกข์ และงานสอบสวนของผู้บังคับบัญชา */
import { ArrowLeft, Bot, CalendarClock, Check, CircleCheck, FileText, Gavel, ListChecks, MessageSquareWarning, Mic, PauseCircle, Scale, Search, Trophy, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  ACTOR_NAME, COMPLAINT_LIMIT, COMPLAINT_OFFENCES, confessPenalty, OFFENCES, OUTCOME, STAGES, stageOf,
  type Actor, type Choice, type Offence, type StageKey,
} from "../../src/server/services/courtRules";
import { api } from "./api";
import { Badge, Button, Card, Chevrons, cx, Empty, inputClass, Notice, SectionTitle, Segmented, SkeletonRows, useFeedback, type Tone } from "./components";
import { Avatar, DateTile, fromNow, time } from "./shared";

// ---------- ภารกิจ ----------
interface MissionView { code: string; title: string; hint: string; points: number; goal: number; unit: string; value: number; done: boolean }
interface Missions { day: string; daily: MissionView[]; weekly: MissionView; history: { reason: string; amount: number; at: string }[]; top: { id: number; name: string; discordId: string | null; avatar: string | null; points: number }[] }

function MissionCard({ m, action }: { m: MissionView; action?: ReactNode }) {
  return (
    <Card className={cx("flex flex-col gap-3 p-5", m.done && "!border-emerald-tac/40")}>
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-semibold leading-snug">{m.title}</h3>
        <b className="shrink-0 font-mono text-lg text-gold">+{m.points}</b>
      </div>
      <p className="text-sm text-mute">{m.hint}</p>
      <div className="mt-auto space-y-2">
        <Chevrons value={m.value} max={m.goal} label={m.title} />
        <p className="flex items-center justify-between text-sm">
          <span className="tabular-nums">{m.done ? m.goal : m.value} จาก {m.goal} {m.unit}</span>
          {m.done && <span className="inline-flex items-center gap-1 text-emerald-tac"><CircleCheck className="size-4" aria-hidden />ได้คะแนนแล้ว</span>}
        </p>
        {!m.done && action}
      </div>
    </Card>
  );
}

export function MissionsPage() {
  const { toast } = useFeedback();
  const [data, setData] = useState<Missions | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api<Missions>("/api/missions").then(setData, (e: Error) => setError(e.message)); }, []);
  async function report() {
    setBusy(true);
    try {
      setData(await api<Missions>("/api/missions/report", "POST"));
      toast("รายงานตัวแล้ว");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={4} />;
  return (
    <div className="space-y-4">
      <p className="text-sm text-mute">ระบบนับเวลาจากในแมพและให้คะแนนเอง ชุดใหม่มาทุกเที่ยงคืน คะแนนนำไปเลื่อนยศและมีผลกับเงินเดือน</p>
      <div className="grid gap-3 md:grid-cols-3">
        {data.daily.map((m) => <MissionCard key={m.code} m={m} action={m.code === "report" && <Button variant="primary" className="w-full" icon={Check} disabled={busy} onClick={report}>รายงานตัว</Button>} />)}
      </div>
      <SectionTitle icon={ListChecks}>ภารกิจประจำสัปดาห์</SectionTitle>
      <MissionCard m={data.weekly} />
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-semibold"><Trophy className="size-4.5 text-gold" aria-hidden />คะแนนภารกิจสูงสุดสัปดาห์นี้</h2>
          {data.top.length ? <ol className="mt-3 space-y-2">{data.top.map((t, i) => (
            <li key={t.id} className="flex items-center gap-3"><span className="w-4 font-mono text-sm text-mute">{i + 1}</span><Avatar m={t} className="size-9" /><span className="min-w-0 flex-1 truncate text-sm">{t.name}</span><b className="font-mono text-gold">{t.points}</b></li>
          ))}</ol> : <p className="mt-3 text-sm text-mute">ยังไม่มีใครทำภารกิจ เป็นคนแรกได้เลย</p>}
        </Card>
        <Card className="p-5">
          <h2 className="font-semibold">ที่ได้มาแล้ว</h2>
          {data.history.length ? <ul className="mt-3 divide-y divide-white/8">{data.history.slice(0, 8).map((h, i) => (
            <li key={i} className="flex items-baseline justify-between gap-3 py-2 text-sm"><span className="min-w-0">{h.reason.replace("ภารกิจ: ", "")}<span className="block text-xs text-mute">{time(h.at)}</span></span><b className="font-mono text-emerald-tac">+{h.amount}</b></li>
          ))}</ul> : <p className="mt-3 text-sm text-mute">ยังไม่มีคะแนนจากภารกิจ</p>}
        </Card>
      </div>
      <p className="text-xs text-mute">ถ้าเวลาไม่ขึ้น ตรวจว่าเชื่อมบัญชี Roblox แล้ว และอยู่ในแมพต่อเนื่องอย่างน้อย 2 ถึง 3 นาที</p>
    </div>
  );
}

// ---------- คดี ----------
interface CaseRow {
  id: number; number: string; offence: Offence; source: "system" | "complaint"; stage: StageKey; dueAt: string | null; accused: string; accusedId: number; lawyer: string | null; judge: string | null;
  plea: "confess" | "deny" | "silent" | null; hearingAt: string | null; room: string | null; roomId: string | null; outcome: string | null; penalty: number; createdAt: string; closedAt: string | null;
  choices: string[]; part?: "accused" | "lawyer" | "complainant";
}
interface CaseFull extends CaseRow { rule: string; suggested: number; postponed: boolean; roomUrl: string | null; events: { id: number; stage: string; title: string; text: string; by: string | null; createdAt: string; private: boolean }[] }
interface Person { id: number; name: string; discordId: string | null; avatar: string | null }

const OUTCOME_TONE: Record<string, Tone> = { guilty: "danger", probation: "warn", acquitted: "ok", dismissed: "neutral" };
const PART = { accused: "คุณเป็นผู้ถูกกล่าวหา", lawyer: "คุณเป็นทนาย", complainant: "คุณเป็นผู้ร้องทุกข์" };
const PLEA = { confess: "รับสารภาพ", deny: "ปฏิเสธ", silent: "ไม่ตอบหมายเรียก" };
const PHASES: string[] = [...new Set(STAGES.map((s) => s.phase))];
const waitingFor = (c: CaseRow) => ACTOR_NAME[stageOf(c.stage).who];

function CaseList({ items, onOpen, empty }: { items: CaseRow[]; onOpen: (id: number) => void; empty: string }) {
  if (!items.length) return <Empty><Scale className="mx-auto mb-2 size-6" aria-hidden />{empty}</Empty>;
  return (
    <ul className="space-y-3">{items.map((c) => (
      <li key={c.id}>
        <button type="button" data-sound="nav" onClick={() => onOpen(c.id)} className={cx("card w-full p-5 text-left transition-colors hover:bg-raised", c.choices.length > 0 && "!border-gold/50")}>
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{OFFENCES[c.offence].label}</span>
            {c.outcome && <Badge tone={OUTCOME_TONE[c.outcome]}>{OUTCOME[c.outcome]}{c.penalty > 0 && c.outcome !== "acquitted" ? ` ${c.penalty} คะแนน` : ""}</Badge>}
            {c.choices.length > 0 && <Badge tone="warn">ถึงตาคุณ</Badge>}
          </span>
          <span className="mt-1 block text-sm text-mute">คดีที่ {c.number} · {c.part ? PART[c.part] : c.accused}</span>
          <span className="mt-2 block text-sm">{c.closedAt ? `ปิดเมื่อ ${time(c.closedAt)}` : <>{stageOf(c.stage).label} · รอ{waitingFor(c)}{c.dueAt && <span className="text-mute"> · ครบกำหนด{fromNow(c.dueAt)}</span>}</>}</span>
        </button>
      </li>
    ))}</ul>
  );
}

function PersonPicker({ value, onChange, label }: { value: Person | null; onChange: (p: Person | null) => void; label: string }) {
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Person[] | null>(null);
  useEffect(() => {
    if (q.trim().length < 2) return setFound(null);
    let live = true;
    const t = setTimeout(() => api<{ people: Person[] }>(`/api/court/people?q=${encodeURIComponent(q.trim())}`).then((r) => live && setFound(r.people), () => live && setFound([])), 300);
    return () => { live = false; clearTimeout(t); };
  }, [q]);
  if (value) return (
    <div><p className="text-sm">{label}</p>
      <div className="mt-1 flex items-center gap-3 rounded-xl bg-white/[0.05] p-2 pl-3"><Avatar m={value} className="size-9" /><b className="min-w-0 flex-1 truncate text-sm">{value.name}</b><Button type="button" variant="ghost" icon={X} aria-label="เลือกคนใหม่" onClick={() => onChange(null)} /></div>
    </div>
  );
  return (
    <div>
      <label className="block text-sm">{label}
        <span className="relative mt-1 block"><Search className="pointer-events-none absolute left-3.5 top-4 size-4 text-mute" aria-hidden /><input className={cx(inputClass, "!pl-10")} value={q} onChange={(e) => setQ(e.target.value)} placeholder="ชื่อ Roblox หรือ Discord" /></span>
      </label>
      {found && (found.length ? <ul className="mt-2 space-y-1">{found.map((p) => (
        <li key={p.id}><button type="button" onClick={() => { onChange(p); setQ(""); }} className="flex min-h-12 w-full items-center gap-3 rounded-xl px-3 text-left text-sm transition-colors hover:bg-white/[0.06]"><Avatar m={p} className="size-8" />{p.name}</button></li>
      ))}</ul> : <p className="mt-2 text-sm text-mute">ไม่พบสมาชิกชื่อนี้</p>)}
    </div>
  );
}

const localInput = (ms: number) => new Date(ms - new Date(ms).getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** ปุ่มและแบบฟอร์มของขั้นปัจจุบัน อ่านจากกติกากลาง */
function Actions({ c, onDone }: { c: CaseFull; onDone: () => void }) {
  const { toast, confirm } = useFeedback();
  const stage = stageOf(c.stage);
  const choices = stage.choices.filter((x) => c.choices.includes(x.key));
  const [pick, setPick] = useState<Choice | null>(null);
  const [text, setText] = useState("");
  const [lawyer, setLawyer] = useState<Person | null>(null);
  const [at, setAt] = useState("");
  const [roomId, setRoomId] = useState("");
  const [penalty, setPenalty] = useState(String(c.suggested));
  const [rooms, setRooms] = useState<{ id: string; name: string }[] | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (pick?.form === "schedule" && !rooms) api<{ rooms: { id: string; name: string }[] }>("/api/court/rooms").then((r) => { setRooms(r.rooms); setRoomId(r.rooms.find((x) => x.name.includes("ศาลทหาร"))?.id ?? ""); }, (e: Error) => { setRooms([]); toast(e.message, "error"); });
  }, [pick, rooms, toast]);

  async function send(x: Choice) {
    setBusy(true);
    try {
      await api(`/api/court/cases/${c.id}/act`, "POST", {
        stage: c.stage, choice: x.key, ...(x.text && { text }), ...(x.form === "lawyer" && lawyer && { userId: lawyer.id }),
        ...(x.form === "schedule" && { at: new Date(at).toISOString(), ...(roomId && { roomId }) }), ...(x.form === "penalty" && { penalty: Number(penalty) }),
      });
      toast(`บันทึกแล้ว: ${x.label}`);
      setPick(null);
      setText("");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
      onDone();
    }
  }
  async function choose(x: Choice) {
    if (x.text || x.form) return setPick(x);
    if (x.tone === "danger") {
      const body = c.stage === "plea" ? (OFFENCES[c.offence].weight === 3 ? "คดีร้ายแรง รับสารภาพแล้วยังต้องขึ้นศาล" : `คดีจะปิดทันที และหักความประพฤติ ${confessPenalty(c.offence)} คะแนน`) : "ย้อนกลับไม่ได้";
      if ((await confirm({ title: x.label, body, confirmLabel: x.label, danger: true })) === null) return;
    }
    await send(x);
  }
  const submit = (e: FormEvent) => { e.preventDefault(); if (pick) void send(pick); };

  if (!choices.length) return null;
  return (
    <Card className="!border-gold/45 p-5">
      <h3 className="text-lg font-semibold">ถึงตาคุณ: {stage.label}</h3>
      <p className="mt-1 text-sm text-mute">{stage.hint}{c.dueAt && ` · ครบกำหนด ${time(c.dueAt)}`}</p>
      {c.stage === "plea" && (
        <ul className="mt-3 list-disc space-y-1 rounded-2xl bg-white/[0.04] p-4 pl-8 text-sm">
          <li>คุณยังไม่ผิดจนกว่าศาลจะตัดสิน</li><li>คุณเลือกเพื่อนมาเป็นทนายได้</li>
          <li>{OFFENCES[c.offence].weight === 3 ? "คดีนี้ร้ายแรง ต้องขึ้นศาลทุกกรณี" : `รับสารภาพหัก ${confessPenalty(c.offence)} คะแนน แทนอัตราปกติ ${OFFENCES[c.offence].penalty} คะแนน`}</li><li>ศาลตัดสินแล้วยังอุทธรณ์ได้ 3 วัน</li>
        </ul>
      )}
      {!pick ? (
        <div className="mt-4 flex flex-wrap gap-2">{choices.map((x) => <Button key={x.key} variant={x.tone ?? "primary"} disabled={busy} onClick={() => choose(x)}>{x.label}</Button>)}</div>
      ) : (
        <form className="mt-4 space-y-4" onSubmit={submit}>
          {pick.form === "lawyer" && <PersonPicker label="ทนายของคุณ" value={lawyer} onChange={setLawyer} />}
          {pick.form === "schedule" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">วันและเวลานัด<input className={cx(inputClass, "mt-1")} type="datetime-local" required min={localInput(Date.now() + 16 * 60_000)} max={localInput(Date.now() + 30 * 86_400_000)} value={at} onChange={(e) => setAt(e.target.value)} /></label>
              <label className="block text-sm">สถานที่<select className={cx(inputClass, "mt-1")} value={roomId} onChange={(e) => setRoomId(e.target.value)}><option value="">ในแมพ</option>{rooms?.map((r) => <option key={r.id} value={r.id}>ห้องเสียง: {r.name}</option>)}</select>{!rooms && <span className="text-xs text-mute">กำลังโหลดห้องเสียงจาก Discord</span>}</label>
            </div>
          )}
          {pick.form === "penalty" && <label className="block text-sm">หักความประพฤติกี่คะแนน<input className={cx(inputClass, "mt-1 tabular-nums")} type="number" inputMode="numeric" min={1} max={100} required value={penalty} onChange={(e) => setPenalty(e.target.value)} /><span className="text-xs text-mute">อัตราปกติของข้อหานี้ {c.suggested} คะแนน</span></label>}
          {pick.text && <label className="block text-sm">{pick.text.label}<textarea className={cx(inputClass, "mt-1 min-h-28")} required minLength={pick.text.min} maxLength={1500} value={text} onChange={(e) => setText(e.target.value)} /><span className="text-xs text-mute">{text.trim().length} จากอย่างน้อย {pick.text.min} ตัวอักษร</span></label>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" variant={pick.tone ?? "primary"} disabled={busy || (pick.form === "lawyer" && !lawyer) || (!!pick.text && text.trim().length < pick.text.min)}>{pick.label}</Button>
            <Button type="button" variant="ghost" onClick={() => setPick(null)}>ย้อนกลับ</Button>
          </div>
        </form>
      )}
    </Card>
  );
}

function CaseView({ id, onBack }: { id: number; onBack: () => void }) {
  const [c, setC] = useState<CaseFull | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => api<CaseFull>(`/api/court/cases/${id}`).then((r) => { setC(r); setError(""); }, (e: Error) => setError(e.message)), [id]);
  useEffect(() => { load(); window.scrollTo({ top: 0 }); }, [load]);
  // วันพิจารณาหลายคนกดสลับกัน หน้านี้จึงตามให้เอง
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === "visible" && load(), 15_000);
    return () => clearInterval(t);
  }, [load]);
  const back = <Button variant="ghost" icon={ArrowLeft} onClick={onBack}>กลับไปรายการ</Button>;
  if (!c) return <div className="space-y-4">{back}{error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={5} />}</div>;
  const stage = stageOf(c.stage);
  const phase = PHASES.indexOf(stage.phase);
  const step = STAGES.findIndex((s) => s.key === c.stage) + 1;
  const facts: [string, ReactNode][] = [
    ["ผู้ถูกกล่าวหา", c.accused], ["ที่มา", c.source === "system" ? "ระบบตรวจพบ" : "มีผู้ร้องทุกข์"], ["คำให้การ", c.plea ? PLEA[c.plea] : "ยังไม่ให้การ"],
    ["ทนาย", c.lawyer ?? "ไม่มี"], ["ตุลาการ", c.judge ?? "ยังไม่กำหนด"], ["วันเกิดเรื่อง", time(c.createdAt)],
  ];
  return (
    <div className="space-y-4">
      {back}
      <Card className="p-5">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-xl font-semibold">{OFFENCES[c.offence].label}</h2>
          {c.outcome && <Badge tone={OUTCOME_TONE[c.outcome]}>{OUTCOME[c.outcome]}{c.penalty > 0 && c.outcome !== "acquitted" ? ` หัก ${c.penalty} คะแนน` : ""}</Badge>}
        </div>
        <p className="text-sm text-mute">คดีที่ {c.number}{c.rule && ` · กติกา: ${c.rule}`}</p>
        <ol className="no-bar mt-5 flex gap-1.5 overflow-x-auto" aria-label="ความคืบหน้าของคดี">
          {PHASES.map((p, i) => (
            <li key={p} aria-current={i === phase ? "step" : undefined} className="flex-1 md:min-w-20">
              <span className={cx("block h-1.5 rounded-full", i < phase || c.closedAt ? "bg-emerald-tac" : i === phase ? "bg-gold" : "bg-white/12")} />
              <span className={cx("mt-1.5 text-xs max-md:sr-only md:block", i === phase ? "font-semibold text-ink" : "text-mute")}>{p}</span>
            </li>
          ))}
        </ol>
        <p className="mt-4 text-sm">{c.closedAt ? `ปิดสำนวนเมื่อ ${time(c.closedAt)}` : <><span className="text-gold md:hidden">{stage.phase} · </span>ขั้นที่ {step} จาก {STAGES.length}: <b>{stage.label}</b> รอ{ACTOR_NAME[stage.who]}{c.dueAt && <span className="text-mute"> ภายใน {time(c.dueAt)}</span>}</>}</p>
        <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3">{facts.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-mute">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>
      </Card>
      {c.hearingAt && !c.closedAt && !["appeal", "supreme"].includes(c.stage) && (
        <Card className="flex flex-wrap items-center gap-4 p-5">
          <DateTile iso={c.hearingAt} />
          <div className="min-w-0 flex-1 basis-40"><h3 className="font-semibold">นัดพิจารณา {fromNow(c.hearingAt)}</h3><p className="text-sm text-mute">{time(c.hearingAt)} · {c.roomId ? `ห้องเสียง ${c.room}` : "ในแมพ"}</p></div>
          {c.roomUrl && <a href={c.roomUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-white/[0.08] px-4 text-sm font-medium transition-colors hover:bg-white/[0.14]"><Mic className="size-4" aria-hidden />เข้าห้องเสียง</a>}
        </Card>
      )}
      <Actions key={c.stage} c={c} onDone={load} />
      <SectionTitle icon={FileText}>สำนวนคดี</SectionTitle>
      <Card className="p-5">
        <ol className="space-y-5">{c.events.map((e) => (
          <li key={e.id} className="relative border-l-2 border-white/12 pl-4">
            <p className="flex flex-wrap items-center gap-2 text-sm font-semibold">{e.title}{e.private && <Badge>เฉพาะเจ้าหน้าที่</Badge>}</p>
            {e.text && <p className="mt-1 whitespace-pre-wrap break-words text-sm">{e.text}</p>}
            <p className="mt-1 text-xs text-mute">{e.by ?? "ระบบ"} · {time(e.createdAt)}</p>
          </li>
        ))}</ol>
      </Card>
    </div>
  );
}

function Complain({ onSent }: { onSent: () => void }) {
  const { toast } = useFeedback();
  const [who, setWho] = useState<Person | null>(null);
  const [offence, setOffence] = useState<Offence | "">("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!who) return;
    setBusy(true);
    try {
      await api("/api/court/complaints", "POST", { userId: who.id, offence, text });
      toast("ส่งคำร้องทุกข์แล้ว");
      onSent();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="p-5">
      <form className="space-y-4" onSubmit={submit}>
        <p className="text-sm text-mute">เจ้าหน้าที่ 800 ขึ้นไปตรวจก่อนรับเรื่อง ผู้ถูกร้องไม่เห็นชื่อผู้ร้อง แต่จะเห็นข้อความที่คุณเขียน ร้องได้วันละ {COMPLAINT_LIMIT} เรื่อง</p>
        <PersonPicker label="ร้องทุกข์ใคร" value={who} onChange={setWho} />
        <label className="block text-sm">เรื่องอะไร<select className={cx(inputClass, "mt-1")} required value={offence} onChange={(e) => setOffence(e.target.value as Offence)}><option value="">เลือกข้อหา</option>{COMPLAINT_OFFENCES.map((o) => <option key={o} value={o}>{OFFENCES[o].label}</option>)}</select></label>
        <label className="block text-sm">เกิดอะไรขึ้น ที่ไหน เมื่อไร<textarea className={cx(inputClass, "mt-1 min-h-32")} required minLength={30} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /><span className="text-xs text-mute">{text.trim().length} จากอย่างน้อย 30 ตัวอักษร ใส่ลิงก์รูปหรือคลิปได้</span></label>
        <Button type="submit" variant="primary" disabled={busy || !who || text.trim().length < 30}>ส่งคำร้องทุกข์</Button>
      </form>
    </Card>
  );
}

function Rules() {
  return (
    <details className="card p-5">
      <summary className="cursor-pointer font-semibold">ระบบจับเรื่องอะไรบ้าง</summary>
      <p className="mt-2 text-sm text-mute">ผู้ช่วยตรวจการเป็นโปรแกรมที่ทำตามกติกาตายตัวนี้ ไม่ได้ตีความเอง</p>
      <ul className="mt-3 divide-y divide-white/8">{Object.values(OFFENCES).filter((o) => o.rule).map((o) => (
        <li key={o.label} className="flex items-baseline justify-between gap-4 py-2.5 text-sm"><span><b>{o.label}</b><span className="block text-mute">{o.rule}</span></span><span className="shrink-0 text-danger">-{o.penalty}</span></li>
      ))}</ul>
    </details>
  );
}

export function CourtPage() {
  const [data, setData] = useState<{ cases: CaseRow[]; upcoming: CaseRow[]; results: CaseRow[] } | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"mine" | "docket" | "complain">("mine");
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(() => api<NonNullable<typeof data>>("/api/court").then((r) => { setData(r); setError(""); }, (e: Error) => setError(e.message)), []);
  useEffect(() => { if (open === null) load(); }, [load, open]);
  if (open !== null) return <CaseView id={open} onBack={() => setOpen(null)} />;
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={5} />;
  return (
    <div className="space-y-4">
      <Segmented grid label="ศาลทหาร" value={tab} onChange={setTab} items={[["mine", "คดีของฉัน", Scale], ["docket", "นัดพิจารณา", CalendarClock], ["complain", "ร้องทุกข์", MessageSquareWarning]]} />
      {tab === "mine" && <><CaseList items={data.cases} onOpen={setOpen} empty="คุณไม่มีคดี รักษาวินัยแบบนี้ต่อไป" /><Rules /></>}
      {tab === "complain" && <Complain onSent={() => { setTab("mine"); load(); }} />}
      {tab === "docket" && (
        <>
          {data.upcoming.length ? <ul className="space-y-3">{data.upcoming.map((c) => (
            <li key={c.id}><Card className="flex items-center gap-4 p-4"><DateTile iso={c.hearingAt!} /><div className="min-w-0"><h3 className="font-semibold">{OFFENCES[c.offence].label}</h3><p className="text-sm text-mute">{c.accused} · คดีที่ {c.number}</p><p className="text-sm">{time(c.hearingAt!)} · {c.roomId ? `ห้องเสียง ${c.room}` : "ในแมพ"}</p></div></Card></li>
          ))}</ul> : <Empty><CalendarClock className="mx-auto mb-2 size-6" aria-hidden />ยังไม่มีนัดพิจารณา</Empty>}
          <SectionTitle icon={Gavel}>คำพิพากษาล่าสุด</SectionTitle>
          {data.results.length ? <Card className="p-5"><ul className="divide-y divide-white/8">{data.results.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm first:pt-0 last:pb-0"><span><b>{OFFENCES[c.offence].label}</b><span className="block text-mute">{c.accused} · คดีที่ {c.number}</span></span><Badge tone={OUTCOME_TONE[c.outcome!]}>{OUTCOME[c.outcome!]}{c.outcome !== "acquitted" && ` ${c.penalty} คะแนน`}</Badge></li>
          ))}</ul></Card> : <p className="text-sm text-mute">ยังไม่มีคำพิพากษา</p>}
        </>
      )}
    </div>
  );
}

/** งานสอบสวน อัยการ และตุลาการ */
export function CourtDeskPage() {
  const { toast } = useFeedback();
  const [data, setData] = useState<{ cases: CaseRow[]; pausedUntil: string | null; canPause: boolean } | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"todo" | "open" | "closed">("todo");
  const [open, setOpen] = useState<number | null>(null);
  const load = useCallback(() => api<NonNullable<typeof data>>("/api/court/desk").then((r) => { setData(r); setError(""); }, (e: Error) => setError(e.message)), []);
  useEffect(() => { if (open === null) load(); }, [load, open]);
  async function pause(hours: number) {
    try {
      await api("/api/court/pause", "POST", { hours });
      toast(hours ? `พักการตรวจ ${hours} ชั่วโมง` : "กลับมาตรวจแล้ว");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  if (open !== null) return <CaseView id={open} onBack={() => setOpen(null)} />;
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={5} />;
  const lists = { todo: data.cases.filter((c) => c.choices.length), open: data.cases.filter((c) => !c.closedAt), closed: data.cases.filter((c) => c.closedAt) };
  const steps: [Actor, string][] = [["staff", "ตรวจคำร้องและทำสำนวน"], ["prosecutor", "สั่งฟ้องหรือไม่ฟ้อง ต้องไม่ใช่คนที่สอบสวน"], ["judge", "รับฟ้อง นัดวัน เปิดศาล และตัดสิน"], ["supreme", "ชี้ขาดคดีที่อุทธรณ์"]];
  return (
    <div className="space-y-4">
      {data.canPause && (
        <Card className="flex flex-wrap items-center gap-4 p-5">
          <Bot className={cx("size-6", data.pausedUntil ? "text-mute" : "text-emerald-tac")} aria-hidden />
          <div className="min-w-0 flex-1 basis-56"><h2 className="font-semibold">{data.pausedUntil ? `พักการตรวจเหตุยิงถึง ${time(data.pausedUntil)}` : "ผู้ช่วยตรวจการกำลังดูทุกคน"}</h2><p className="text-sm text-mute">ก่อนซ้อมรบหรือกิจกรรมยิงกัน กดพักไว้ คนเล่นจะได้ไม่โดนคดี</p></div>
          {data.pausedUntil ? <Button variant="primary" onClick={() => pause(0)}>กลับมาตรวจ</Button> : <div className="flex gap-2">{[1, 3].map((h) => <Button key={h} icon={PauseCircle} onClick={() => pause(h)}>พัก {h} ชม.</Button>)}</div>}
        </Card>
      )}
      <Segmented label="สถานะคดี" value={tab} onChange={setTab} items={[["todo", `รอคุณ (${lists.todo.length})`], ["open", `เดินอยู่ (${lists.open.length})`], ["closed", "ปิดแล้ว 30 วัน"]]} />
      <CaseList items={lists[tab]} onOpen={setOpen} empty={tab === "todo" ? "ไม่มีคดีรอคุณ" : "ไม่มีคดี"} />
      <details className="card p-5"><summary className="cursor-pointer font-semibold">ใครทำอะไรในคดี</summary>
        <dl className="mt-3 space-y-3 text-sm">{steps.map(([k, v]) => <div key={k}><dt className="font-semibold">{ACTOR_NAME[k]}</dt><dd className="text-mute">{v}</dd></div>)}</dl>
        <p className="mt-3 text-sm text-mute">ทุกคนทำได้เฉพาะคดีของคนที่ลำดับต่ำกว่า และทำคดีของตัวเองไม่ได้ เจ้าของทำแทนได้ทุกหน้าที่</p>
      </details>
    </div>
  );
}
