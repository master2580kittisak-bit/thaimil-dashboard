/** งานที่มอบหมาย: งานของฉัน, สั่งงาน และตรวจงาน */
import { CalendarClock, Check, ClipboardList, ListChecks, Send, Undo2, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { MAX_AWARD, MAX_TASK_IMAGES } from "../../src/server/services/levels";
import { api } from "./api";
import { Badge, Button, Card, cx, Drawer, Empty, inputClass, Notice, SectionTitle, SkeletonRows, useFeedback, type Tone } from "./components";
import { Avatar, Rank, time } from "./shared";
import { AddImages, Images, uploadImages, useList } from "./upload";

type Status = "pending" | "submitted" | "approved" | "returned";
const STATUS: Record<Status, [string, Tone]> = {
  pending: ["รอส่ง", "neutral"],
  submitted: ["รอตรวจ", "warn"],
  approved: ["ผ่าน", "ok"],
  returned: ["ส่งแก้", "danger"],
};
const StatusTag = ({ status, cancelled }: { status: Status; cancelled?: boolean }) =>
  cancelled && status !== "approved" ? <Badge>ยกเลิกแล้ว</Badge> : <Badge tone={STATUS[status][1]}>{STATUS[status][0]}</Badge>;

interface MyTask {
  id: number;
  title: string;
  detail: string;
  points: number;
  dueAt: string;
  by: string | null;
  status: Status;
  note: string;
  submittedAt: string | null;
  reviewNote: string | null;
  reviewer: string | null;
  cancelled: boolean;
  images: number[];
}
interface Review {
  id: number;
  round: number;
  name: string;
  discordId: string | null;
  avatar: string | null;
  rank: string | null;
  title: string;
  detail: string;
  points: number;
  dueAt: string;
  note: string;
  submittedAt: string;
  late: boolean;
  images: number[];
}
interface Managed {
  id: number;
  title: string;
  detail: string;
  points: number;
  dueAt: string;
  audience: string;
  createdAt: string;
  cancelled: boolean;
  by: string | null;
  total: number;
  submitted: number;
  approved: number;
  canCancel: boolean;
}
interface Person { userId: number; name: string; team: string | null; rankId: number | null; rank: string | null }
interface Options { members: Person[]; teams: string[]; ranks: { id: number; name: string }[] }

const overdue = (iso: string) => new Date(iso).getTime() < Date.now();
const imageUrl = (id: number) => `/api/assignments/images/${id}`;


const Due = ({ at, warn }: { at: string; warn?: boolean }) => (
  <span className={cx("inline-flex items-center gap-1", warn && overdue(at) && "text-danger")}>
    <CalendarClock className="size-3.5 shrink-0" aria-hidden />
    ส่งภายใน {time(at)}
    {warn && overdue(at) && " (เกินกำหนด)"}
  </span>
);

// ---------- งานของฉัน ----------
function TaskDrawer({ task, onClose, onChanged }: { task: MyTask; onClose: () => void; onChanged: () => Promise<void> }) {
  const [note, setNote] = useState(task.note);
  const [busy, setBusy] = useState(false);
  const { toast, confirm } = useFeedback();
  const editable = !task.cancelled && (task.status === "pending" || task.status === "returned");

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      await action();
      if (done) toast(done);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await onChanged();
    setBusy(false);
  }

  const upload = (files: File[]) => run(() => uploadImages(`/api/assignments/work/${task.id}/images`, files));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if ((await confirm({ title: "ส่งงาน", body: "ส่งแล้วจะแก้ไขไม่ได้จนกว่าผู้ตรวจจะส่งกลับ" })) === null) return;
    await run(() => api(`/api/assignments/work/${task.id}/submit`, "POST", { note }), "ส่งงานแล้ว รอตรวจ");
  }

  return (
    <Drawer title={task.title} onClose={onClose}>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
          <StatusTag status={task.status} cancelled={task.cancelled} />
          <Badge tone="ok">{task.points} คะแนน</Badge>
          <Due at={task.dueAt} warn={editable} />
        </div>
        <p className="whitespace-pre-wrap break-words text-sm">{task.detail}</p>
        <p className="text-xs text-mute">สั่งโดย {task.by ?? "ไม่ทราบ"}</p>
        {task.reviewNote && (
          <Notice tone={task.status === "returned" ? "danger" : "warn"}>
            {task.status === "returned" ? "ให้แก้" : "ความเห็นผู้ตรวจ"}: {task.reviewNote}
            {task.reviewer && ` (${task.reviewer})`}
          </Notice>
        )}
        {editable ? (
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-sm">
              รายละเอียดหลักฐาน
              <textarea required minLength={3} maxLength={2000} rows={5} value={note} onChange={(e) => setNote(e.target.value)} className={cx(inputClass, "mt-1")} placeholder="ทำอะไรไปบ้าง ที่ไหน เมื่อไร" />
            </label>
            <Images ids={task.images} url={imageUrl} onRemove={(id) => run(() => api(`/api/assignments/images/${id}`, "DELETE"))} />
            <AddImages count={task.images.length} max={MAX_TASK_IMAGES} busy={busy} onPick={upload} />
            <Button type="submit" variant="primary" icon={Send} loading={busy} className="w-full">
              {task.status === "returned" ? "ส่งงานอีกครั้ง" : "ส่งงาน"}
            </Button>
          </form>
        ) : (
          <>
            {task.submittedAt && (
              <>
                <p className="text-xs text-mute">ส่งเมื่อ {time(task.submittedAt)}</p>
                <p className="whitespace-pre-wrap break-words text-sm">{task.note}</p>
              </>
            )}
            <Images ids={task.images} url={imageUrl} />
          </>
        )}
      </div>
    </Drawer>
  );
}

export function MyTasks() {
  const { items, error, load } = useList<MyTask>("/api/assignments/mine");
  const [selected, setSelected] = useState<number | null>(null);
  const [filter, setFilter] = useState<Status | "all">("all");
  const shown = items?.filter((t) => filter === "all" || (t.status === filter && (!t.cancelled || filter === "approved")));
  const task = items?.find((t) => t.id === selected);
  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="flex flex-wrap gap-2">
        {(["all", "pending", "returned", "submitted", "approved"] as const).map((f) => (
          <Button key={f} variant={filter === f ? "primary" : "secondary"} aria-pressed={filter === f} onClick={() => setFilter(f)}>
            {f === "all" ? "ทั้งหมด" : STATUS[f][0]}
          </Button>
        ))}
      </div>
      <div className="mt-4 space-y-3">
        {!shown ? (
          !error && <SkeletonRows />
        ) : !shown.length ? (
          <Empty>ยังไม่มีงานในรายการนี้</Empty>
        ) : (
          shown.map((t) => (
            <Card key={t.id} className="overflow-hidden">
              <button type="button" data-task onClick={() => setSelected(t.id)} className="relative z-10 flex w-full flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3.5 text-left transition hover:bg-sky-tac/[0.07]">
                <span className="min-w-0 flex-1 basis-56">
                  <span className="block break-words text-sm font-medium">{t.title}</span>
                  <span className="mt-1 block text-xs text-mute">
                    <Due at={t.dueAt} warn={!t.cancelled && (t.status === "pending" || t.status === "returned")} />
                  </span>
                </span>
                <span className="font-mono text-xs text-emerald-tac">+{t.points}</span>
                <StatusTag status={t.status} cancelled={t.cancelled} />
              </button>
            </Card>
          ))
        )}
      </div>
      {task && <TaskDrawer key={`${task.id}-${task.status}`} task={task} onClose={() => setSelected(null)} onChanged={load} />}
    </>
  );
}

// ---------- สั่งงาน ----------
type Mode = "all" | "users" | "teams" | "ranks";
const MODES: [Mode, string][] = [["all", "ทุกคน"], ["users", "เลือกคน"], ["teams", "ตามสังกัด"], ["ranks", "ตามยศ"]];

const toggle = <T,>(set: Set<T>, value: T) => {
  const next = new Set(set);
  if (!next.delete(value)) next.add(value);
  return next;
};

function Checks<T extends string | number>({ label, items, selected, onToggle }: { label: string; items: [T, string, string?][]; selected: Set<T>; onToggle: (v: T) => void }) {
  const [search, setSearch] = useState("");
  const shown = items.filter(([, name]) => name.toLowerCase().includes(search.toLowerCase()));
  return (
    <fieldset className="rounded-xl border border-white/10 p-2">
      <legend className="px-1 text-xs text-mute">{label} (เลือก {selected.size})</legend>
      {items.length > 8 && <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหา" aria-label={`ค้นหา${label}`} className={cx(inputClass, "relative z-10 mb-1")} />}
      <div className="max-h-56 overflow-y-auto">
        {shown.map(([value, name, sub]) => (
          <label key={value} className="relative z-10 flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-2 text-sm hover:bg-white/[0.05]">
            <input type="checkbox" className="size-4 shrink-0 accent-sky-tac" checked={selected.has(value)} onChange={() => onToggle(value)} />
            <span className="min-w-0 flex-1 break-words">{name}</span>
            {sub && <span className="max-w-[45%] truncate text-xs text-mute">{sub}</span>}
          </label>
        ))}
        {!shown.length && <p className="px-2 py-3 text-xs text-mute">ไม่พบรายการ</p>}
      </div>
    </fieldset>
  );
}

function AssignForm({ options, onCreated }: { options: Options; onCreated: () => void }) {
  const [mode, setMode] = useState<Mode>("all");
  const [users, setUsers] = useState(new Set<number>());
  const [teams, setTeams] = useState(new Set<string>());
  const [ranks, setRanks] = useState(new Set<number>());
  const [excluded, setExcluded] = useState(new Set<number>());
  const [excluding, setExcluding] = useState(false);
  const [busy, setBusy] = useState(false);
  const { toast, confirm } = useFeedback();

  const people: [number, string, string?][] = options.members.map((m) => [m.userId, m.name, m.rank ?? undefined]);
  const picked = options.members.filter(
    (m) =>
      mode === "all" || (mode === "users" && users.has(m.userId)) || (mode === "teams" && !!m.team && teams.has(m.team)) || (mode === "ranks" && m.rankId !== null && ranks.has(m.rankId)),
  );
  const count = picked.filter((m) => !excluded.has(m.userId)).length;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const title = String(data.get("title"));
    const due = new Date(String(data.get("dueAt")));
    if (!(due.getTime() > Date.now())) return toast("กำหนดส่งต้องเป็นเวลาในอนาคต", "error");
    if ((await confirm({ title: "สั่งงาน", body: `มอบ "${title}" ให้ ${count} คน?` })) === null) return;
    setBusy(true);
    try {
      const result = await api<{ count: number; notified: boolean }>("/api/assignments", "POST", {
        title,
        detail: String(data.get("detail")),
        points: Number(data.get("points")),
        dueAt: due.toISOString(),
        audience: { mode, userIds: [...users], teams: [...teams], rankIds: [...ranks], excludeIds: [...excluded] },
      });
      toast(`สั่งงานให้ ${result.count} คนแล้ว${result.notified ? " และแจ้งใน Discord แล้ว" : " (ยังส่งแจ้งเตือนเข้า Discord ไม่ได้)"}`);
      form.reset();
      setUsers(new Set());
      setExcluded(new Set());
      onCreated();
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setBusy(false);
  }

  return (
    <Card className="p-4">
      <form onSubmit={submit} className="relative z-10 space-y-3">
        <input name="title" required minLength={3} maxLength={120} className={inputClass} placeholder="หัวข้องาน เช่น ตัดหญ้าหน้ากองพัน" aria-label="หัวข้องาน" />
        <textarea name="detail" required minLength={3} maxLength={2000} rows={4} className={inputClass} placeholder="รายละเอียด และหลักฐานที่ต้องแนบ" aria-label="รายละเอียดงาน" />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-xs text-mute">
            คะแนนเมื่อผ่าน
            <input name="points" type="number" required min={1} max={MAX_AWARD} className={cx(inputClass, "mt-1")} />
          </label>
          <label className="block text-xs text-mute">
            กำหนดส่ง
            <input name="dueAt" type="datetime-local" required className={cx(inputClass, "mt-1")} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" role="group" aria-label="ผู้รับงาน">
          {MODES.map(([value, label]) => (
            <Button key={value} variant={mode === value ? "primary" : "secondary"} aria-pressed={mode === value} onClick={() => setMode(value)}>{label}</Button>
          ))}
        </div>
        {mode === "users" && <Checks label="ผู้รับงาน" items={people} selected={users} onToggle={(v) => setUsers(toggle(users, v))} />}
        {mode === "teams" && <Checks label="สังกัดหลัก" items={options.teams.map((t) => [t, t])} selected={teams} onToggle={(v) => setTeams(toggle(teams, v))} />}
        {mode === "ranks" && <Checks label="ยศ" items={options.ranks.map((r) => [r.id, r.name])} selected={ranks} onToggle={(v) => setRanks(toggle(ranks, v))} />}
        {mode !== "users" && (
          <>
            <Button variant="ghost" aria-expanded={excluding} onClick={() => setExcluding(!excluding)}>
              ยกเว้นบางคน{excluded.size ? ` (${excluded.size})` : ""}
            </Button>
            {excluding && <Checks label="ยกเว้น" items={people} selected={excluded} onToggle={(v) => setExcluded(toggle(excluded, v))} />}
          </>
        )}
        <Button type="submit" variant="primary" icon={Send} loading={busy} disabled={!count} className="w-full">
          สั่งงานให้ {count} คน
        </Button>
        <p className="text-xs text-mute">มอบได้เฉพาะคนที่ใช้งานอยู่และลำดับต่ำกว่าคุณ · คนที่เข้ามาใหม่หลังสั่งงานจะไม่ได้รับงานนี้</p>
      </form>
    </Card>
  );
}

function ManagedDrawer({ task, onClose, onChanged }: { task: Managed; onClose: () => void; onChanged: () => void }) {
  const [members, setMembers] = useState<{ id: number; name: string; status: Status; reviewNote: string | null }[] | null>(null);
  const [error, setError] = useState("");
  const { toast, confirm } = useFeedback();
  useEffect(() => {
    api<{ members: NonNullable<typeof members> }>(`/api/assignments/${task.id}`).then((r) => setMembers(r.members), (e) => setError(e.message));
  }, [task.id]);

  async function cancel() {
    if ((await confirm({ title: "ยกเลิกงาน", body: "ผู้รับจะส่งงานนี้ไม่ได้อีก คะแนนที่อนุมัติไปแล้วยังอยู่", danger: true, confirmLabel: "ยกเลิกงาน" })) === null) return;
    try {
      await api(`/api/assignments/${task.id}`, "DELETE");
      toast("ยกเลิกงานแล้ว");
      onChanged();
      onClose();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  return (
    <Drawer title={task.title} onClose={onClose}>
      <div className="space-y-3 p-5">
        <p className="whitespace-pre-wrap break-words text-sm">{task.detail}</p>
        <p className="text-xs text-mute">{task.points} คะแนน · <Due at={task.dueAt} /> · {task.audience} · สั่งโดย {task.by ?? "ไม่ทราบ"}</p>
        {error && <Notice tone="danger">{error}</Notice>}
        {!members ? (
          !error && <SkeletonRows />
        ) : (
          <Card className="divide-y divide-white/5">
            {members.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{m.name}</span>
                  {m.status === "returned" && m.reviewNote && <span className="block break-words text-xs text-mute">{m.reviewNote}</span>}
                </span>
                <StatusTag status={m.status} cancelled={task.cancelled} />
              </div>
            ))}
          </Card>
        )}
        {task.canCancel && <Button variant="danger" icon={X} onClick={cancel} className="w-full">ยกเลิกงาน</Button>}
      </div>
    </Drawer>
  );
}

export function AssignDesk() {
  const { items, error, load } = useList<Managed>("/api/assignments");
  const [options, setOptions] = useState<Options | null>(null);
  const [optionsError, setOptionsError] = useState("");
  const [selected, setSelected] = useState<Managed | null>(null);
  useEffect(() => {
    api<Options>("/api/assignments/options").then(setOptions, (e) => setOptionsError(e.message));
  }, []);
  return (
    <>
      {(optionsError || error) && <Notice tone="danger">{optionsError || error}</Notice>}
      <SectionTitle icon={ClipboardList}>สั่งงานใหม่</SectionTitle>
      {options ? <AssignForm options={options} onCreated={load} /> : !optionsError && <SkeletonRows rows={3} />}
      <SectionTitle icon={ListChecks}>งานที่สั่งแล้ว</SectionTitle>
      {!items ? (
        !error && <SkeletonRows />
      ) : !items.length ? (
        <Empty>ยังไม่มีงาน</Empty>
      ) : (
        <Card className="divide-y divide-white/5 overflow-hidden">
          {items.map((t) => (
            <button key={t.id} type="button" onClick={() => setSelected(t)} className="relative z-10 flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3.5 text-left transition hover:bg-sky-tac/[0.07]">
              <span className="min-w-0 flex-1 basis-56">
                <span className="block break-words text-sm font-medium">{t.title}</span>
                <span className="block text-xs text-mute">{t.audience} · <Due at={t.dueAt} /></span>
              </span>
              {t.cancelled ? (
                <Badge>ยกเลิกแล้ว</Badge>
              ) : (
                <>
                  {t.submitted > 0 && <Badge tone="warn">รอตรวจ {t.submitted}</Badge>}
                  <Badge tone="ok">ผ่าน {t.approved}/{t.total}</Badge>
                </>
              )}
            </button>
          ))}
        </Card>
      )}
      {selected && <ManagedDrawer task={selected} onClose={() => setSelected(null)} onChanged={load} />}
    </>
  );
}

// ---------- ตรวจงาน ----------
export function ReviewDesk() {
  const { items, error, load } = useList<Review>("/api/assignments/review");
  const [busy, setBusy] = useState<number | null>(null);
  const { toast, confirm } = useFeedback();

  async function review(item: Review, approve: boolean) {
    const reason = await confirm(
      approve
        ? { title: "อนุมัติงาน", body: `ให้ ${item.points} คะแนนแก่ ${item.name}?`, confirmLabel: "อนุมัติ", inputLabel: "ความเห็น (ไม่บังคับ)" }
        : { title: "ตีกลับให้แก้", body: `ส่งงานกลับให้ ${item.name}`, confirmLabel: "ตีกลับ", danger: true, inputLabel: "เหตุผล (จำเป็น)" },
    );
    if (reason === null) return;
    if (!approve && reason.length < 3) return toast("ใส่เหตุผลที่ตีกลับอย่างน้อย 3 ตัวอักษร", "error");
    setBusy(item.id);
    try {
      const r = await api<{ promoted: string | null; error: string | null; notified: boolean | null }>(`/api/assignments/work/${item.id}/review`, "POST", { approve, reason, round: item.round });
      if (!approve) toast("ตีกลับแล้ว");
      else {
        toast(`อนุมัติแล้ว${r.promoted ? ` และเลื่อนเป็น ${r.promoted}` : ""}${r.notified ? "" : " (ยังส่งแจ้งเตือนเข้า Discord ไม่ได้)"}`);
        if (r.error) toast(`เลื่อนยศ: ${r.error}`, "error");
      }
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load();
    setBusy(null);
  }

  if (error && !items) return <Notice tone="danger">{error}</Notice>;
  if (!items) return <SkeletonRows />;
  if (!items.length) return <Empty>ไม่มีงานรอตรวจ</Empty>;
  return (
    <div className="space-y-3">
      {error && <Notice tone="danger">{error}</Notice>}
      {items.map((item) => (
        <Card key={item.id} className="space-y-3 p-4">
          <div className="flex items-center gap-3">
            <Avatar m={item} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{item.name}</div>
              <Rank name={item.rank} />
            </div>
            <Badge tone="ok">+{item.points}</Badge>
          </div>
          <div>
            <div className="break-words font-semibold">{item.title}</div>
            <details className="relative z-10 text-sm text-mute">
              <summary className="cursor-pointer py-1">รายละเอียดงาน</summary>
              <p className="whitespace-pre-wrap break-words">{item.detail}</p>
            </details>
          </div>
          <p className="whitespace-pre-wrap break-words rounded-xl bg-white/[0.04] p-3 text-sm">{item.note}</p>
          <Images ids={item.images} url={imageUrl} />
          <div className="flex flex-wrap items-center gap-2 text-xs text-mute">
            ส่งเมื่อ {time(item.submittedAt)} · <Due at={item.dueAt} />
            {item.late && <Badge tone="danger">ส่งช้า</Badge>}
            {item.round > 1 && <Badge tone="warn">แก้ครั้งที่ {item.round - 1}</Badge>}
          </div>
          <div className="relative z-10 grid grid-cols-2 gap-2 sm:flex sm:justify-end">
            <Button variant="danger" icon={Undo2} disabled={busy !== null} onClick={() => review(item, false)}>ตีกลับ</Button>
            <Button variant="primary" icon={Check} loading={busy === item.id} disabled={busy !== null} onClick={() => review(item, true)}>อนุมัติ</Button>
          </div>
        </Card>
      ))}
    </div>
  );
}
