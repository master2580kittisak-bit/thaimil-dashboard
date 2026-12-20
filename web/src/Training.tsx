/** การฝึก: ประกาศฝึกและใบสมัคร, การฝึกของฉัน, จัดการการฝึก, หลักสูตร และตรวจการฝึก */
import { BookOpen, CalendarClock, Check, GraduationCap, ListChecks, Megaphone, Pencil, Send, UserPlus, Users, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MAX_AWARD, MAX_TRAINEES, MAX_TRAINING_IMAGES, ATTENDANCE_EARLY_MINUTES } from "../../src/server/services/levels";
import { api } from "./api";
import { Badge, Button, Card, cx, Drawer, Empty, inputClass, Notice, SectionTitle, SkeletonRows, useFeedback, type Tone } from "./components";
import { Avatar, DateTile, Rank, time } from "./shared";
import { AddImages, Images, uploadImages, useList } from "./upload";

type Status = "open" | "review" | "approved" | "rejected" | "cancelled";
interface TrainingCard {
  id: number;
  title: string;
  detail: string;
  status: Status;
  course: string;
  coursePoints: number;
  fromName: string | null;
  toName: string | null;
  startsAt: string;
  endsAt: string;
  capacity: number;
  taken: number;
  trainers: { userId: number; name: string }[];
  closeNote: string | null;
  reviewNote: string | null;
}
export interface OpenItem extends TrainingCard { applied: boolean; started: boolean; blocked: string | null }
export interface MyItem extends TrainingCard {
  attendance: "present" | "absent" | null;
  result: "passed" | "failed" | null;
  awarded: number | null;
  student: boolean;
  appliedAt: string;
  reason: string;
  myStatus: "applied" | "withdrawn";
}
interface ManagedItem extends TrainingCard { supervising: boolean; canManage: boolean }
interface Trainee {
  id: number;
  userId: number;
  name: string;
  discordId: string | null;
  avatar: string | null;
  rank: string | null;
  roblox: string | null;
  reason: string;
  experience: string;
  note: string;
  points: number;
  conduct: number;
  student: boolean;
  source: "web" | "bot";
  attendance: "present" | "absent" | null;
  result: "passed" | "failed" | null;
  awarded: number | null;
}
interface Detail {
  training: TrainingCard & { images: number[] };
  roster: Trainee[];
  canManage: boolean;
  canCancel: boolean;
  attendanceOpen: boolean;
  started: boolean;
}
interface QueueItem extends TrainingCard {
  images: number[];
  closedAt: string;
  closedBy: string | null;
  roster: Trainee[];
  blocked: string | null;
}
interface Options {
  courses: { id: number; name: string; points: number }[];
  ranks: { id: number; name: string; order: number }[];
  trainers: { userId: number; name: string }[];
  me: number;
  discord: boolean;
}
interface Course { id: number; name: string; detail: string; points: number; active: boolean; by: string | null; used: number; canEdit: boolean }

const imageUrl = (id: number) => `/api/trainings/images/${id}`;
const STATUS: Record<Status, [string, Tone]> = {
  open: ["เปิดอยู่", "ok"],
  review: ["รอตรวจผล", "warn"],
  approved: ["ตรวจแล้ว", "ok"],
  rejected: ["ไม่ผ่านการตรวจ", "danger"],
  cancelled: ["ยกเลิก", "neutral"],
};
const rankRange = (from: string | null, to: string | null) =>
  from && to ? `${from} → ${to}` : from ? `ตั้งแต่ ${from} ขึ้นไป` : to ? `ต่ำกว่า ${to} → ${to}` : "ทุกยศ";
const names = (t: TrainingCard) => t.trainers.map((x) => x.name).join(", ") || "ยังไม่มี";

function Seats({ taken, capacity }: { taken: number; capacity: number }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-xs text-mute">
        <span>สมัครแล้ว</span>
        <span className={cx("font-mono", taken >= capacity && "text-gold")}>{taken}/{capacity}</span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
        <div className="h-full rounded-full bg-emerald-tac" style={{ width: `${Math.min(100, (taken / capacity) * 100)}%` }} />
      </div>
    </div>
  );
}

function Facts({ t }: { t: TrainingCard }) {
  const rows: [string, string][] = [
    ["หลักสูตร", t.course],
    ["ยศ", rankRange(t.fromName, t.toName)],
    ["เริ่ม", time(t.startsAt)],
    ["จบ", time(t.endsAt)],
    ["ครูคุมฝึก", names(t)],
  ];
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-mute">{k}</dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function ListRow({ t, onClick, children }: { t: TrainingCard; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" data-training onClick={onClick} className="relative z-10 flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 text-left transition hover:bg-sky-tac/[0.07]">
      <DateTile iso={t.startsAt} />
      <span className="min-w-0 flex-1 basis-44">
        <span className="block break-words text-sm font-medium">{t.title}</span>
        <span className="mt-0.5 flex flex-wrap items-center gap-x-1 text-xs text-mute">
          <CalendarClock className="size-3.5 shrink-0" aria-hidden />
          {time(t.startsAt)} · {t.course}
        </span>
      </span>
      {children}
    </button>
  );
}

// ---------- ประกาศฝึกและใบสมัคร ----------
function ApplyDrawer({ t, onClose, onChanged }: { t: OpenItem; onClose: () => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const { toast, confirm } = useFeedback();

  async function apply(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    setBusy(true);
    try {
      const r = await api<{ student: boolean }>(`/api/trainings/${t.id}/apply`, "POST", {
        reason: String(data.get("reason")),
        experience: String(data.get("experience")),
        note: String(data.get("note")),
      });
      toast(r.student ? "ส่งใบสมัครแล้ว คุณอยู่ในสถานะนักเรียน" : "ส่งใบสมัครแล้ว");
    } catch (err) {
      toast((err as Error).message, "error");
    }
    await onChanged();
    setBusy(false);
  }

  async function withdraw() {
    if ((await confirm({ title: "ถอนตัว", body: `ถอนตัวจาก "${t.title}"? สมัครใหม่ได้ถ้ายังไม่ถึงเวลาและมีที่ว่าง`, danger: true, confirmLabel: "ถอนตัว" })) === null) return;
    setBusy(true);
    try {
      await api(`/api/trainings/${t.id}/withdraw`, "POST");
      toast("ถอนตัวแล้ว");
    } catch (err) {
      toast((err as Error).message, "error");
    }
    await onChanged();
    setBusy(false);
  }

  return (
    <Drawer title={t.title} onClose={onClose}>
      <div className="space-y-4 p-5">
        <Facts t={t} />
        <Seats taken={t.taken} capacity={t.capacity} />
        <p className="whitespace-pre-wrap break-words text-sm">{t.detail}</p>
        {t.applied ? (
          <>
            <Badge tone="ok" icon={Check}>คุณสมัครแล้ว</Badge>
            {t.started ? (
              <p className="text-sm text-mute">การฝึกเริ่มแล้ว ถ้าไปไม่ได้ให้แจ้งครูคุมฝึก</p>
            ) : (
              <Button variant="danger" icon={X} loading={busy} onClick={withdraw} className="w-full">ถอนตัว</Button>
            )}
          </>
        ) : t.blocked ? (
          <Notice>{t.blocked}</Notice>
        ) : (
          <form onSubmit={apply} className="space-y-3 border-t border-white/10 pt-4">
            <h3 className="font-semibold">ใบสมัครเลื่อนยศ</h3>
            <p className="text-xs text-mute">ชื่อ ยศ บัญชี Roblox คะแนน และความประพฤติ ระบบแนบให้ครูฝึกเอง</p>
            <label className="block text-sm">
              เหตุผลที่สมัคร
              <textarea name="reason" required minLength={10} maxLength={500} rows={3} className={cx(inputClass, "mt-1")} placeholder="อย่างน้อย 10 ตัวอักษร" />
            </label>
            <label className="block text-sm">
              ประสบการณ์หรือการฝึกที่ผ่านมา (ไม่บังคับ)
              <textarea name="experience" maxLength={500} rows={2} className={cx(inputClass, "mt-1")} />
            </label>
            <label className="block text-sm">
              หมายเหตุถึงครูฝึก (ไม่บังคับ)
              <input name="note" maxLength={200} className={cx(inputClass, "mt-1")} />
            </label>
            <label className="relative z-10 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <input type="checkbox" required className="size-4 shrink-0 accent-sky-tac" />
              ยืนยันว่าเข้าฝึกได้ตามเวลาที่ประกาศ
            </label>
            <Button type="submit" variant="primary" icon={Send} loading={busy} className="w-full">ส่งใบสมัคร</Button>
          </form>
        )}
      </div>
    </Drawer>
  );
}

export function TrainingBoardPage() {
  const { items, error, load } = useList<OpenItem>("/api/trainings");
  const [selected, setSelected] = useState<number | null>(null);
  const current = items?.find((t) => t.id === selected);
  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {!items ? (
        !error && <SkeletonRows />
      ) : !items.length ? (
        <Empty>ยังไม่มีประกาศฝึกที่เปิดอยู่</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((t) => (
            <Card key={t.id} className="flex flex-col gap-4 p-5">
              <div className="flex items-start gap-3">
                <DateTile iso={t.startsAt} />
                <h3 className="min-w-0 flex-1 break-words text-lg font-semibold leading-snug">{t.title}</h3>
                {t.applied ? <Badge tone="ok" icon={Check}>สมัครแล้ว</Badge> : t.started ? <Badge>ปิดรับ</Badge> : t.taken >= t.capacity ? <Badge tone="warn">เต็ม</Badge> : <Badge tone="ok">เปิดรับ</Badge>}
              </div>
              <Facts t={t} />
              <Seats taken={t.taken} capacity={t.capacity} />
              <Button variant={t.applied || t.blocked ? "secondary" : "primary"} icon={t.applied || t.blocked ? BookOpen : UserPlus} onClick={() => setSelected(t.id)} className="relative z-10 mt-auto w-full">
                {t.applied || t.blocked ? "ดูรายละเอียด" : "ดูรายละเอียดและสมัคร"}
              </Button>
            </Card>
          ))}
        </div>
      )}
      {current && <ApplyDrawer key={`${current.id}-${current.applied}`} t={current} onClose={() => setSelected(null)} onChanged={load} />}
    </>
  );
}

// ---------- การฝึกของฉัน ----------
function myState(t: MyItem): [string, Tone] {
  if (t.myStatus === "withdrawn") return ["ถอนตัว", "neutral"];
  if (t.status === "cancelled") return ["การฝึกถูกยกเลิก", "neutral"];
  if (t.attendance === "absent") return ["ไม่ได้เข้าฝึก", "danger"];
  if (t.result === "passed") return [`ผ่าน +${t.awarded ?? 0}`, "ok"];
  if (t.result === "failed") return ["ไม่ผ่าน", "danger"];
  if (t.status === "review") return ["รอตรวจผล", "warn"];
  if (t.attendance === "present") return ["เช็กชื่อแล้ว", "ok"];
  return t.student ? ["นักเรียน", "warn"] : ["สมัครแล้ว", "ok"];
}

export function MyTrainings() {
  const { items, error } = useList<MyItem>("/api/trainings/mine");
  const [selected, setSelected] = useState<MyItem | null>(null);
  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      {!items ? (
        !error && <SkeletonRows />
      ) : !items.length ? (
        <Empty>ยังไม่เคยสมัครการฝึก</Empty>
      ) : (
        <Card className="divide-y divide-white/5 overflow-hidden">
          {items.map((t) => {
            const [text, tone] = myState(t);
            return (
              <ListRow key={t.id} t={t} onClick={() => setSelected(t)}>
                <Badge tone={tone}>{text}</Badge>
              </ListRow>
            );
          })}
        </Card>
      )}
      {selected && (
        <Drawer title={selected.title} onClose={() => setSelected(null)}>
          <div className="space-y-4 p-5">
            <Badge tone={myState(selected)[1]}>{myState(selected)[0]}</Badge>
            <Facts t={selected} />
            <p className="whitespace-pre-wrap break-words text-sm">{selected.detail}</p>
            {selected.reviewNote && <Notice tone={selected.result === "passed" ? "warn" : "danger"}>ผลการตรวจ: {selected.reviewNote}</Notice>}
            {selected.status === "cancelled" && selected.closeNote && <Notice>เหตุผลที่ยกเลิก: {selected.closeNote}</Notice>}
            <div className="rounded-xl bg-white/[0.04] p-3 text-sm">
              <div className="text-xs text-mute">ใบสมัครของคุณ · {time(selected.appliedAt)}</div>
              <p className="whitespace-pre-wrap break-words">{selected.reason}</p>
            </div>
          </div>
        </Drawer>
      )}
    </>
  );
}

// ---------- จัดการการฝึก ----------
function NewTrainingForm({ options, onCreated }: { options: Options; onCreated: () => void }) {
  const [trainers, setTrainers] = useState(() => new Set(options.trainers.some((t) => t.userId === options.me) ? [options.me] : []));
  const [busy, setBusy] = useState(false);
  const { toast, confirm } = useFeedback();

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const title = String(data.get("title"));
    const start = new Date(String(data.get("startsAt")));
    const end = new Date(String(data.get("endsAt")));
    const rank = (name: string) => (data.get(name) ? Number(data.get(name)) : null);
    if (!(start.getTime() > Date.now())) return toast("เวลาเริ่มต้องเป็นเวลาในอนาคต", "error");
    if (!(end.getTime() > start.getTime())) return toast("เวลาจบต้องหลังเวลาเริ่ม", "error");
    if (!trainers.size) return toast("เลือกครูคุมฝึกอย่างน้อย 1 คน", "error");
    if ((await confirm({ title: "ประกาศฝึก", body: `ประกาศ "${title}"${options.discord ? " และส่งเข้า Discord" : ""}?`, confirmLabel: "ประกาศ" })) === null) return;
    setBusy(true);
    try {
      const r = await api<{ notified: boolean }>("/api/trainings", "POST", {
        courseId: Number(data.get("courseId")),
        title,
        detail: String(data.get("detail")),
        fromRankId: rank("fromRankId"),
        toRankId: rank("toRankId"),
        startsAt: start.toISOString(),
        endsAt: end.toISOString(),
        capacity: Number(data.get("capacity")),
        trainerIds: [...trainers],
      });
      toast(`ประกาศแล้ว${!options.discord ? "" : r.notified ? " และส่งเข้า Discord แล้ว" : " (ยังส่งเข้า Discord ไม่ได้ ระบบจะลองใหม่เอง)"}`);
      form.reset();
      onCreated();
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setBusy(false);
  }

  if (!options.courses.length) return <Empty>ยังไม่มีหลักสูตร ให้ลำดับ 500+ สร้างในหน้า "หลักสูตร" ก่อน</Empty>;
  const rankSelect = (name: string, label: string) => (
    <label className="block text-xs text-mute">
      {label}
      <select name={name} defaultValue="" className={cx(inputClass, "mt-1")}>
        <option value="">ไม่จำกัด</option>
        {options.ranks.map((r) => (
          <option key={r.id} value={r.id}>{r.name}</option>
        ))}
      </select>
    </label>
  );
  return (
    <Card className="p-4">
      <form onSubmit={submit} className="relative z-10 space-y-3">
        <label className="block text-xs text-mute">
          หลักสูตร
          <select name="courseId" required className={cx(inputClass, "mt-1")}>
            {options.courses.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.points} คะแนน)</option>
            ))}
          </select>
        </label>
        <input name="title" required minLength={3} maxLength={120} className={inputClass} placeholder="หัวข้อ เช่น ฝึกเลื่อนยศสิบตรี รุ่น 1" aria-label="หัวข้อประกาศฝึก" />
        <textarea name="detail" required minLength={3} maxLength={1500} rows={4} className={inputClass} placeholder="เนื้อหา: จุดรวมพล การแต่งกาย สิ่งที่ต้องเตรียม" aria-label="เนื้อหาประกาศ" />
        <div className="grid gap-3 sm:grid-cols-2">
          {rankSelect("fromRankId", "ยศจาก (ผู้สมัครต้องมียศนี้ขึ้นไป)")}
          {rankSelect("toRankId", "ยศไป (ผู้สมัครต้องต่ำกว่ายศนี้)")}
          <label className="block text-xs text-mute">
            เวลาเริ่ม (ปิดรับสมัครตอนนี้)
            <input name="startsAt" type="datetime-local" required className={cx(inputClass, "mt-1")} />
          </label>
          <label className="block text-xs text-mute">
            เวลาจบ
            <input name="endsAt" type="datetime-local" required className={cx(inputClass, "mt-1")} />
          </label>
          <label className="block text-xs text-mute">
            จำนวนรับ
            <input name="capacity" type="number" required min={1} max={MAX_TRAINEES} defaultValue={10} className={cx(inputClass, "mt-1")} />
          </label>
        </div>
        <fieldset className="rounded-xl border border-white/10 p-2">
          <legend className="px-1 text-xs text-mute">ครูคุมฝึก (เลือก {trainers.size})</legend>
          <div className="max-h-48 overflow-y-auto">
            {options.trainers.map((t) => (
              <label key={t.userId} className="relative z-10 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-white/[0.05]">
                <input
                  type="checkbox"
                  className="size-4 shrink-0 accent-sky-tac"
                  checked={trainers.has(t.userId)}
                  onChange={() => {
                    const next = new Set(trainers);
                    if (!next.delete(t.userId)) next.add(t.userId);
                    setTrainers(next);
                  }}
                />
                <span className="min-w-0 flex-1 break-words">{t.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <Button type="submit" variant="primary" icon={Megaphone} loading={busy} className="w-full">ประกาศฝึก</Button>
        {!options.discord && <p className="text-xs text-mute">ยังไม่ได้ตั้งห้องประกาศฝึกใน Discord ประกาศจะอยู่บนเว็บอย่างเดียว</p>}
      </form>
    </Card>
  );
}

function Application({ a }: { a: Trainee }) {
  return (
    <details className="relative z-10 text-sm">
      <summary className="cursor-pointer py-1 text-mute">ใบสมัคร</summary>
      <div className="space-y-1 rounded-xl bg-white/[0.04] p-3">
        <p className="whitespace-pre-wrap break-words">{a.reason}</p>
        {a.experience && <p className="whitespace-pre-wrap break-words text-mute">ประสบการณ์: {a.experience}</p>}
        {a.note && <p className="break-words text-mute">หมายเหตุ: {a.note}</p>}
        <p className="text-xs text-mute">ตอนสมัคร: {a.points} คะแนน · ความประพฤติ {a.conduct} · สมัครผ่าน{a.source === "bot" ? " Discord" : "เว็บ"}</p>
      </div>
    </details>
  );
}

function Who({ a }: { a: Trainee }) {
  return (
    <div className="flex items-center gap-3">
      <Avatar m={a} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-medium">{a.name}</span>
          {a.student && <Badge tone="warn" icon={GraduationCap}>นักเรียน</Badge>}
        </div>
        <Rank name={a.rank} />
        <div className="truncate text-xs text-mute">{a.roblox ? `Roblox: ${a.roblox}` : "ยังไม่เชื่อม Roblox"}</div>
      </div>
    </div>
  );
}

function ManageDrawer({ item, onClose, onChanged }: { item: ManagedItem; onClose: () => void; onChanged: () => Promise<void> }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const { toast, confirm } = useFeedback();

  const reload = useCallback(
    () => (item.canManage ? api<Detail>(`/api/trainings/${item.id}`).then(setDetail, (e) => setError(e.message)) : Promise.resolve()),
    [item.id, item.canManage],
  );
  useEffect(() => {
    reload();
  }, [reload]);

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      await action();
      if (done) toast(done);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await Promise.all([reload(), onChanged()]);
    setBusy(false);
  }

  const mark = (id: number, attendance: "present" | "absent" | null) => api(`/api/trainings/applications/${id}/attendance`, "POST", { attendance });

  async function markRest(attendance: "present" | "absent") {
    const rest = detail!.roster.filter((a) => a.attendance === null);
    if (attendance === "absent" && (await confirm({ title: "ถอนคนไม่มา", body: `ถอน ${rest.length} คนที่ยังไม่ได้เช็กชื่อ?`, danger: true, confirmLabel: "ถอน" })) === null) return;
    await run(async () => {
      for (const a of rest) await mark(a.id, attendance);
    }, "บันทึกแล้ว");
  }

  async function close() {
    if ((await confirm({ title: "ปิดการฝึก", body: "ส่งให้ ผบ./บอร์ด ตรวจ ปิดแล้วแก้รายชื่อและรูปไม่ได้", confirmLabel: "ปิดการฝึก" })) === null) return;
    await run(() => api(`/api/trainings/${item.id}/close`, "POST", { note }), "ปิดการฝึกแล้ว รอตรวจผล");
  }

  async function cancel() {
    const reason = await confirm({ title: "ยกเลิกการฝึก", body: "ผู้สมัครจะไม่ได้รับคะแนนจากรอบนี้", danger: true, confirmLabel: "ยกเลิกการฝึก", inputLabel: "เหตุผล (จำเป็น)" });
    if (reason === null) return;
    if (reason.length < 3) return toast("ใส่เหตุผลอย่างน้อย 3 ตัวอักษร", "error");
    await run(() => api(`/api/trainings/${item.id}/cancel`, "POST", { reason }), "ยกเลิกการฝึกแล้ว");
  }

  const t = detail?.training ?? item;
  const editable = !!detail?.canManage && t.status === "open";
  const unchecked = detail?.roster.filter((a) => a.attendance === null).length ?? 0;

  return (
    <Drawer title={item.title} onClose={onClose}>
      <div className="space-y-4 p-5">
        <Badge tone={STATUS[t.status][1]}>{STATUS[t.status][0]}</Badge>
        <Facts t={t} />
        <Seats taken={t.taken} capacity={t.capacity} />
        {t.reviewNote && <Notice>ผลการตรวจ: {t.reviewNote}</Notice>}
        {t.closeNote && <p className="break-words text-sm text-mute">{t.status === "cancelled" ? "เหตุผลที่ยกเลิก" : "สรุปจากครูฝึก"}: {t.closeNote}</p>}

        {item.status === "open" &&
          (item.supervising ? (
            <Button variant="secondary" loading={busy} onClick={() => run(() => api(`/api/trainings/${item.id}/trainer`, "POST", { join: false }), "ออกจากการคุมฝึกแล้ว").then(onClose)} className="w-full">
              ออกจากการคุมฝึก
            </Button>
          ) : (
            <Button variant="primary" icon={UserPlus} loading={busy} onClick={() => run(() => api(`/api/trainings/${item.id}/trainer`, "POST", { join: true }), "เข้าคุมฝึกแล้ว").then(onClose)} className="w-full">
              เข้าคุมฝึกรอบนี้
            </Button>
          ))}

        {!item.canManage ? (
          <p className="text-sm text-mute">รายชื่อผู้สมัครเห็นได้เฉพาะครูคุมฝึก ผู้ประกาศ และ ผบ.</p>
        ) : error ? (
          <Notice tone="danger">{error}</Notice>
        ) : !detail ? (
          <SkeletonRows rows={3} />
        ) : (
          <>
            <SectionTitle icon={Users}>ผู้สมัคร {detail.roster.length} คน</SectionTitle>
            {editable && !detail.attendanceOpen && <p className="text-xs text-mute">เช็กชื่อได้ตั้งแต่ {ATTENDANCE_EARLY_MINUTES} นาทีก่อนเวลาเริ่ม</p>}
            {editable && detail.attendanceOpen && unchecked > 0 && (
              <div className="grid grid-cols-2 gap-2">
                <Button icon={Check} disabled={busy} onClick={() => markRest("present")}>ที่เหลือมาครบ</Button>
                <Button variant="danger" icon={X} disabled={busy} onClick={() => markRest("absent")}>ถอนคนไม่มา ({unchecked})</Button>
              </div>
            )}
            {!detail.roster.length ? (
              <Empty>ยังไม่มีผู้สมัคร</Empty>
            ) : (
              detail.roster.map((a) => (
                <Card key={a.id} className="space-y-2 p-3">
                  <Who a={a} />
                  <Application a={a} />
                  {editable && detail.attendanceOpen ? (
                    <div className="relative z-10 grid grid-cols-2 gap-2" role="group" aria-label={`เช็กชื่อ ${a.name}`}>
                      <Button variant={a.attendance === "present" ? "primary" : "secondary"} aria-pressed={a.attendance === "present"} disabled={busy} onClick={() => run(() => mark(a.id, a.attendance === "present" ? null : "present"))}>
                        มา
                      </Button>
                      <Button variant={a.attendance === "absent" ? "danger" : "secondary"} aria-pressed={a.attendance === "absent"} disabled={busy} onClick={() => run(() => mark(a.id, a.attendance === "absent" ? null : "absent"))}>
                        ไม่มา (ถอน)
                      </Button>
                    </div>
                  ) : (
                    a.attendance && (
                      <Badge tone={a.attendance === "present" ? "ok" : "danger"}>
                        {a.attendance === "absent" ? "ไม่มา" : a.result === "passed" ? `ผ่าน +${a.awarded ?? 0}` : a.result === "failed" ? "ไม่ผ่าน" : "มา"}
                      </Badge>
                    )
                  )}
                </Card>
              ))
            )}

            <SectionTitle icon={ListChecks}>หลักฐานการฝึก</SectionTitle>
            <Images ids={detail.training.images} url={imageUrl} onRemove={editable ? (id) => run(() => api(`/api/trainings/images/${id}`, "DELETE")) : undefined} />
            {editable && <AddImages count={detail.training.images.length} max={MAX_TRAINING_IMAGES} busy={busy} onPick={(files) => run(() => uploadImages(`/api/trainings/${item.id}/images`, files))} />}

            {editable && detail.started && (
              <div className="space-y-2">
                <label className="block text-sm">
                  สรุปผลการฝึก (ไม่บังคับ)
                  <textarea maxLength={500} rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={cx(inputClass, "mt-1")} />
                </label>
                <Button variant="primary" icon={Check} loading={busy} onClick={close} className="w-full">ปิดการฝึกและส่งตรวจ</Button>
                <p className="text-xs text-mute">ต้องเช็กชื่อครบ มีคนมาอย่างน้อย 1 คน และมีรูปอย่างน้อย 1 รูป</p>
              </div>
            )}
            {detail.canCancel && <Button variant="danger" icon={X} disabled={busy} onClick={cancel} className="w-full">ยกเลิกการฝึก</Button>}
          </>
        )}
      </div>
    </Drawer>
  );
}

export function TrainingDesk() {
  const { items, error, load } = useList<ManagedItem>("/api/trainings/manage");
  const [options, setOptions] = useState<Options | null>(null);
  const [optionsError, setOptionsError] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => {
    api<Options>("/api/trainings/options").then(setOptions, (e) => setOptionsError(e.message));
  }, []);
  const current = items?.find((t) => t.id === selected);
  return (
    <>
      {(optionsError || error) && <Notice tone="danger">{optionsError || error}</Notice>}
      <SectionTitle icon={Megaphone}>ประกาศฝึกใหม่</SectionTitle>
      {options ? <NewTrainingForm options={options} onCreated={load} /> : !optionsError && <SkeletonRows rows={3} />}
      <SectionTitle icon={ListChecks}>การฝึกทั้งหมด</SectionTitle>
      {!items ? (
        !error && <SkeletonRows />
      ) : !items.length ? (
        <Empty>ยังไม่มีการฝึก</Empty>
      ) : (
        <Card className="divide-y divide-white/5 overflow-hidden">
          {items.map((t) => (
            <ListRow key={t.id} t={t} onClick={() => setSelected(t.id)}>
              {t.supervising && <Badge>คุณคุมฝึก</Badge>}
              <span className="font-mono text-xs text-mute">{t.taken}/{t.capacity}</span>
              <Badge tone={STATUS[t.status][1]}>{STATUS[t.status][0]}</Badge>
            </ListRow>
          ))}
        </Card>
      )}
      {current && <ManageDrawer key={`${current.id}-${current.status}-${current.canManage}`} item={current} onClose={() => setSelected(null)} onChanged={load} />}
    </>
  );
}

// ---------- หลักสูตร ----------
function CourseForm({ course, onDone }: { course: Course | null; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    setBusy(true);
    try {
      await api(course ? `/api/courses/${course.id}` : "/api/courses", course ? "PUT" : "POST", {
        name: String(data.get("name")),
        detail: String(data.get("detail")),
        points: Number(data.get("points")),
        active: course ? data.get("active") === "on" : true,
      });
      toast(course ? "บันทึกหลักสูตรแล้ว" : "สร้างหลักสูตรแล้ว");
      form.reset();
      onDone();
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} className="relative z-10 space-y-3">
      <input name="name" required minLength={3} maxLength={80} defaultValue={course?.name} className={inputClass} placeholder="ชื่อหลักสูตร" aria-label="ชื่อหลักสูตร" />
      <textarea name="detail" required minLength={3} maxLength={2000} rows={4} defaultValue={course?.detail} className={inputClass} placeholder="เนื้อหาที่ฝึกและเกณฑ์ผ่าน" aria-label="เนื้อหาหลักสูตร" />
      <label className="block text-xs text-mute">
        คะแนนแนะนำเมื่อผ่าน (ผู้ตรวจปรับได้)
        <input name="points" type="number" required min={0} max={MAX_AWARD} defaultValue={course?.points ?? 120} className={cx(inputClass, "mt-1")} />
      </label>
      {course && (
        <label className="relative z-10 flex min-h-11 cursor-pointer items-center gap-3 text-sm">
          <input type="checkbox" name="active" defaultChecked={course.active} className="size-4 accent-sky-tac" />
          เปิดใช้ (เลือกตอนประกาศฝึกได้)
        </label>
      )}
      <Button type="submit" variant="primary" icon={Check} loading={busy} className="w-full">{course ? "บันทึก" : "สร้างหลักสูตร"}</Button>
    </form>
  );
}

export function Courses() {
  const [data, setData] = useState<{ canCreate: boolean; items: Course[] } | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Course | null>(null);
  const load = useCallback(() => {
    api<{ canCreate: boolean; items: Course[] }>("/api/courses").then(setData, (e) => setError(e.message));
  }, []);
  useEffect(load, [load]);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <SkeletonRows />;
  return (
    <>
      {data.canCreate && (
        <>
          <SectionTitle icon={BookOpen}>สร้างหลักสูตร</SectionTitle>
          <Card className="p-4"><CourseForm course={null} onDone={load} /></Card>
        </>
      )}
      <SectionTitle icon={ListChecks}>หลักสูตรทั้งหมด</SectionTitle>
      {!data.items.length ? (
        <Empty>ยังไม่มีหลักสูตร</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.items.map((c) => (
            <Card key={c.id} className={cx("flex flex-col gap-2 p-4", !c.active && "opacity-60")}>
              <div className="flex items-start gap-2">
                <h3 className="min-w-0 flex-1 break-words font-semibold">{c.name}</h3>
                <Badge tone="ok">{c.points} คะแนน</Badge>
                {!c.active && <Badge>ปิดใช้</Badge>}
              </div>
              <p className="whitespace-pre-wrap break-words text-sm text-mute">{c.detail}</p>
              <p className="mt-auto text-xs text-mute">โดย {c.by ?? "ไม่ทราบ"} · จัดฝึกแล้ว {c.used} ครั้ง</p>
              {c.canEdit && <Button icon={Pencil} onClick={() => setEditing(c)} className="relative z-10">แก้ไข</Button>}
            </Card>
          ))}
        </div>
      )}
      {editing && (
        <Drawer title={editing.name} onClose={() => setEditing(null)}>
          <div className="p-5">
            <CourseForm course={editing} onDone={() => { setEditing(null); load(); }} />
          </div>
        </Drawer>
      )}
    </>
  );
}

// ---------- ตรวจการฝึก ----------
function ReviewCard({ item, onDone }: { item: QueueItem; onDone: () => Promise<void> }) {
  const [passed, setPassed] = useState(() => new Set(item.roster.map((a) => a.id)));
  const [points, setPoints] = useState(String(item.coursePoints));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast, confirm } = useFeedback();

  async function review(approve: boolean) {
    if (reason.trim().length < 3) return toast("ใส่เหตุผลอย่างน้อย 3 ตัวอักษร", "error");
    const value = Number(points);
    if (approve && !(Number.isInteger(value) && value >= 0 && value <= MAX_AWARD)) return toast(`ให้คะแนนได้ 0 ถึง ${MAX_AWARD}`, "error");
    const body = approve ? `ให้ผ่าน ${passed.size}/${item.roster.length} คน คนละ ${value} คะแนน?` : "ไม่ผ่านทั้งรอบ ไม่มีใครได้คะแนน และแก้กลับไม่ได้";
    if ((await confirm({ title: approve ? "อนุมัติผลการฝึก" : "ไม่ผ่านทั้งรอบ", body, danger: !approve, confirmLabel: approve ? "อนุมัติ" : "ไม่ผ่าน" })) === null) return;
    setBusy(true);
    try {
      const r = await api<{ passed: number; promoted: string[]; errors: string[]; deferred: number; notified: boolean }>(`/api/trainings/${item.id}/review`, "POST", {
        approve,
        passedIds: approve ? [...passed] : [],
        points: approve ? value : 0,
        reason: reason.trim(),
      });
      toast(`${approve ? `อนุมัติแล้ว ผ่าน ${r.passed} คน` : "บันทึกว่าไม่ผ่านแล้ว"}${r.promoted.length ? ` · เลื่อนยศ ${r.promoted.join(", ")}` : ""}${r.notified ? "" : " (ยังส่งแจ้งเตือนเข้า Discord ไม่ได้)"}`);
      if (r.errors.length) toast(`เลื่อนยศไม่สำเร็จ: ${r.errors.join(" / ")}`, "error");
      if (r.deferred) toast(`อีก ${r.deferred} คนระบบจะตรวจเลื่อนยศในรอบรายวัน`);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await onDone();
    setBusy(false);
  }

  return (
    <Card className="space-y-3 p-4">
      <h3 className="break-words font-semibold">{item.title}</h3>
      <Facts t={item} />
      <p className="text-xs text-mute">ปิดโดย {item.closedBy ?? "ไม่ทราบ"} · {time(item.closedAt)} · มาฝึก {item.roster.length} คน</p>
      {item.closeNote && <p className="whitespace-pre-wrap break-words rounded-xl bg-white/[0.04] p-3 text-sm">{item.closeNote}</p>}
      <Images ids={item.images} url={imageUrl} />
      <div className="divide-y divide-white/5">
        {item.roster.map((a) => (
          <div key={a.id} className="py-2">
            <label className="relative z-10 flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="size-5 shrink-0 accent-sky-tac"
                aria-label={`ให้ ${a.name} ผ่าน`}
                disabled={!!item.blocked || busy}
                checked={passed.has(a.id)}
                onChange={() => {
                  const next = new Set(passed);
                  if (!next.delete(a.id)) next.add(a.id);
                  setPassed(next);
                }}
              />
              <span className="min-w-0 flex-1"><Who a={a} /></span>
            </label>
            <div className="pl-8"><Application a={a} /></div>
          </div>
        ))}
      </div>
      {item.blocked ? (
        <Notice>{item.blocked}</Notice>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
            <label className="block text-xs text-mute">
              คะแนนต่อคน
              <input type="number" min={0} max={MAX_AWARD} value={points} onChange={(e) => setPoints(e.target.value)} className={cx(inputClass, "relative z-10 mt-1")} />
            </label>
            <label className="block text-xs text-mute">
              เหตุผล (จำเป็น)
              <input maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} className={cx(inputClass, "relative z-10 mt-1")} />
            </label>
          </div>
          <div className="relative z-10 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button variant="danger" icon={X} disabled={busy} onClick={() => review(false)}>ไม่ผ่านทั้งรอบ</Button>
            <Button variant="primary" icon={Check} loading={busy} disabled={!passed.size} onClick={() => review(true)}>อนุมัติ {passed.size} คน</Button>
          </div>
        </>
      )}
    </Card>
  );
}

export function TrainingReview() {
  const { items, error, load } = useList<QueueItem>("/api/trainings/review");
  if (error && !items) return <Notice tone="danger">{error}</Notice>;
  if (!items) return <SkeletonRows />;
  if (!items.length) return <Empty>ไม่มีการฝึกรอตรวจ</Empty>;
  return (
    <div className="space-y-3">
      {error && <Notice tone="danger">{error}</Notice>}
      {items.map((item) => (
        <ReviewCard key={item.id} item={item} onDone={load} />
      ))}
    </div>
  );
}
