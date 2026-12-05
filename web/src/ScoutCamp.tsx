/** อบรมค่ายลูกเสือ: ส่งหลักฐาน ตรวจอนุมัติ คำเตือนกลางจอ และเครื่องหมายผ่านการอบรม */
import { BadgeCheck, CircleAlert, Hourglass, Send, ShieldCheck, Tent } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { MAX_EVIDENCE_IMAGES } from "../../src/server/services/scoutRankRule";
import { api } from "./api";
import { Badge, Button, Card, Empty, inputClass, Modal, Notice, SectionTitle, SkeletonRows, Switch, useFeedback } from "./components";
import { time } from "./shared";
import { AddImages, Images, uploadImages } from "./upload";

const base = "/api/scout-training";
const imageUrl = (id: number) => `${base}/images/${id}`;

export interface ScoutStatus {
  enforced: boolean;
  certified: boolean;
  certification: { approvedAt: string; by: string | null } | null;
  linked: boolean;
  rank: string | null;
  required: boolean;
  deadline: string | null;
  demoted: { at: string; from: string | null } | null;
  graceDays: number;
  canReview: boolean;
}
interface Submission {
  id: number;
  userId: number;
  status: "draft" | "pending" | "approved" | "rejected";
  detail: string;
  trainedOn: string;
  trainer: string;
  sentAt: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  reviewer: string | null;
  images: number[];
}
type Queued = Submission & { name: string; robloxName: string | null; rank: string | null; deadline: string | null };

const STATUS_TEXT = { draft: ["ร่าง ยังไม่ได้ส่ง", "neutral"], pending: ["รอตรวจ", "warn"], approved: ["ผ่านการอบรม", "ok"], rejected: ["ไม่ผ่าน", "danger"] } as const;

export const ScoutBadge = () => <Badge tone="ok" icon={BadgeCheck}>ผ่านการอบรมค่ายลูกเสือ</Badge>;

const left = (deadline: string) => {
  const ms = new Date(deadline).getTime() - Date.now();
  if (ms <= 0) return "ครบกำหนดแล้ว รอระบบปรับยศ";
  const days = Math.floor(ms / 86_400_000);
  const hours = Math.floor((ms % 86_400_000) / 3_600_000);
  return days ? `เหลือ ${days} วัน ${hours} ชั่วโมง` : `เหลือ ${hours} ชั่วโมง`;
};

/** รายชื่อ id ของคนที่ผ่านแล้ว (ว่างถ้าไม่มีสิทธิ์ดู) */
export function useCertified() {
  const [ids, setIds] = useState<Set<number>>(new Set());
  const load = useCallback(() => api<{ ids: number[] }>(`${base}/certified`).then((r) => setIds(new Set(r.ids)), () => {}), []);
  useEffect(() => {
    load();
  }, [load]);
  return { ids, reload: load };
}

/** เครื่องหมายบนโปรไฟล์ตัวเอง */
export function MyScoutBadge() {
  const [status, setStatus] = useState<ScoutStatus | null>(null);
  useEffect(() => {
    api<{ status: ScoutStatus }>(`${base}/me`).then((r) => setStatus(r.status), () => {});
  }, []);
  if (status?.certified) return <ScoutBadge />;
  if (status?.required) return <Badge tone="danger" icon={CircleAlert}>ยังไม่ผ่านอบรมค่ายลูกเสือ</Badge>;
  return null;
}

/** คำเตือนกลางจอเมื่อเข้าเว็บ การแสดงครั้งแรกคือจุดเริ่มนับ 7 วัน */
export function ScoutWarning({ onSubmit }: { onSubmit: () => void }) {
  const [status, setStatus] = useState<ScoutStatus | null>(null);
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    let alive = true;
    api<{ status: ScoutStatus }>(`${base}/me`)
      .then(async ({ status }) => {
        if (!status.required && !status.demoted) return;
        // บอกเซิร์ฟเวอร์ว่ากำลังจะเห็นคำเตือน แล้วแสดงเส้นตายจริงที่ได้กลับมา
        const shown = status.required ? (await api<{ status: ScoutStatus }>(`${base}/seen`, "POST")).status : status;
        if (alive) setStatus(shown);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  if (!status || closed || (!status.required && !status.demoted)) return null;
  const go = () => {
    setClosed(true);
    onSubmit();
  };
  return (
    <Modal title={status.required ? "คุณต้องรับการฝึกอบรมค่ายลูกเสือ" : "ยศของคุณถูกปรับ"} onClose={() => setClosed(true)}>
      <div className="space-y-3 text-center">
        <CircleAlert className="mx-auto size-12 text-danger" aria-hidden />
        {status.required ? (
          <>
            <p className="text-base font-semibold">
              ต้องผ่านการฝึกอบรมค่ายลูกเสือภายใน {status.graceDays} วัน ไม่เช่นนั้นยศในกลุ่มจะเหลือ สิบตรีกองประจำการ ทันที
            </p>
            <p className="text-sm text-mute">ยศปัจจุบัน: {status.rank}</p>
            {status.deadline && (
              <p className="text-lg font-bold text-gold">
                {left(status.deadline)}
                <span className="block text-xs font-normal text-mute">ครบกำหนด {time(status.deadline)}</span>
              </p>
            )}
            <p className="text-sm text-mute">ต้องได้รับการอนุมัติจากผู้ตรวจก่อนครบกำหนด การส่งหลักฐานอย่างเดียวยังไม่นับว่าผ่าน</p>
          </>
        ) : (
          <p className="text-base">
            ยศถูกปรับจาก {status.demoted!.from} เป็น สิบตรีกองประจำการ เพราะยังไม่ผ่านการอบรมค่ายลูกเสือตามกำหนด
          </p>
        )}
        <div className="flex justify-center gap-2 pt-2">
          <Button variant="ghost" onClick={() => setClosed(true)}>ปิด</Button>
          <Button variant="primary" icon={Send} onClick={go}>ส่งหลักฐานการอบรม</Button>
        </div>
      </div>
    </Modal>
  );
}

function SubmissionCard({ s, children }: { s: Submission; children?: React.ReactNode }) {
  const [text, tone] = STATUS_TEXT[s.status];
  return (
    <Card className="space-y-2.5 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>{text}</Badge>
        {s.sentAt && <span className="font-mono text-xs text-mute">ส่งเมื่อ {time(s.sentAt)}</span>}
      </div>
      <p className="whitespace-pre-wrap break-words text-sm">{s.detail}</p>
      <p className="text-xs text-mute">
        {[s.trainedOn && `วันที่ฝึก: ${s.trainedOn}`, s.trainer && `ผู้ฝึก: ${s.trainer}`].filter(Boolean).join(" · ")}
      </p>
      <Images ids={s.images} url={imageUrl} />
      {s.reviewedAt && (
        <p className="text-sm text-mute">
          ตรวจโดย {s.reviewer ?? "-"} · {time(s.reviewedAt)}
          {s.reviewNote && ` · ${s.reviewNote}`}
        </p>
      )}
      {children}
    </Card>
  );
}

/** หน้าของทุกคน: สถานะของตัวเอง และส่งหลักฐาน */
export function ScoutTrainingPage() {
  const { toast, confirm } = useFeedback();
  const [data, setData] = useState<{ status: ScoutStatus; items: Submission[] } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ detail: "", trainedOn: "", trainer: "" });

  const load = useCallback(
    () =>
      api<{ status: ScoutStatus; items: Submission[] }>(`${base}/me`).then(
        (r) => {
          setData(r);
          const draft = r.items.find((i) => i.status === "draft");
          if (draft) setForm({ detail: draft.detail, trainedOn: draft.trainedOn, trainer: draft.trainer });
        },
        (e) => setError(e.message),
      ),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<unknown>, done?: string) {
    setBusy(true);
    try {
      await action();
      if (done) toast(done);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load();
    setBusy(false);
  }

  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <SkeletonRows />;
  const { status, items } = data;
  const draft = items.find((i) => i.status === "draft");
  const pending = items.find((i) => i.status === "pending");
  const save = () => api<{ id: number }>(`${base}/draft`, "PUT", form);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!draft?.images.length) return toast("แนบรูปหลักฐานอย่างน้อย 1 รูป", "error");
    const ok = await confirm({ title: "ส่งหลักฐาน", body: "ส่งให้ผู้ตรวจพิจารณา ส่งแล้วแก้ไขไม่ได้จนกว่าจะตรวจเสร็จ" });
    if (ok === null) return;
    run(async () => {
      const { id } = await save();
      await api(`${base}/${id}/send`, "POST");
    }, "ส่งหลักฐานแล้ว รอผู้ตรวจอนุมัติ");
  }

  return (
    <>
      <Card className="flex flex-wrap items-center gap-3 p-5">
        <Tent className="size-8 text-gold" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">การอบรมค่ายลูกเสือ</h2>
          <p className="text-sm text-mute">ยศในกลุ่มของคุณ: {status.rank ?? "ยังไม่พบ"}</p>
          {status.certification && (
            <p className="text-sm text-mute">อนุมัติโดย {status.certification.by ?? "-"} · {time(status.certification.approvedAt)}</p>
          )}
        </div>
        {status.certified ? <ScoutBadge /> : <Badge tone={pending ? "warn" : "neutral"} icon={Hourglass}>{pending ? "รอผู้ตรวจอนุมัติ" : "ยังไม่ผ่าน"}</Badge>}
      </Card>
      {status.required && (
        <Notice tone="danger">
          ต้องผ่านการอบรมก่อน ไม่เช่นนั้นยศจะเหลือ สิบตรีกองประจำการ{status.deadline ? ` (${left(status.deadline)})` : ""}
        </Notice>
      )}
      {!status.linked && <Notice>ต้องเชื่อมบัญชี Roblox ที่หน้าโปรไฟล์ก่อน จึงส่งหลักฐานได้</Notice>}

      {!status.certified && !pending && (
        <>
          <SectionTitle icon={Send}>ส่งหลักฐานการฝึกอบรม</SectionTitle>
          <Card className="p-5">
            <form onSubmit={submit} className="space-y-3">
              <label className="block text-sm">
                รายละเอียดการฝึก (อย่างน้อย 10 ตัวอักษร)
                <textarea className={`${inputClass} mt-1 min-h-32`} required minLength={10} maxLength={1500} value={form.detail}
                  placeholder="ฝึกอะไรบ้าง ฝึกกับใคร ผ่านฐานไหน" onChange={(e) => setForm({ ...form, detail: e.target.value })} />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="block text-sm">
                  วันและเวลาที่ฝึก
                  <input className={`${inputClass} mt-1`} maxLength={60} value={form.trainedOn} onChange={(e) => setForm({ ...form, trainedOn: e.target.value })} />
                </label>
                <label className="block text-sm">
                  ผู้ฝึกสอน
                  <input className={`${inputClass} mt-1`} maxLength={80} value={form.trainer} onChange={(e) => setForm({ ...form, trainer: e.target.value })} />
                </label>
              </div>
              <Images ids={draft?.images ?? []} url={imageUrl} onRemove={(id) => run(() => api(`${base}/images/${id}`, "DELETE"))} />
              <AddImages
                count={draft?.images.length ?? 0}
                max={MAX_EVIDENCE_IMAGES}
                busy={busy || !status.linked}
                onPick={(files) => {
                  if (form.detail.trim().length < 10) return toast("กรอกรายละเอียดก่อนแนบรูป", "error");
                  run(async () => uploadImages(`${base}/${(await save()).id}/images`, files));
                }}
              />
              <Button type="submit" variant="primary" icon={Send} loading={busy} disabled={!status.linked}>ส่งให้ผู้ตรวจ</Button>
            </form>
          </Card>
        </>
      )}

      <SectionTitle icon={ShieldCheck}>หลักฐานที่เคยส่ง</SectionTitle>
      {items.some((i) => i.status !== "draft") ? (
        <div className="space-y-3">
          {items.filter((i) => i.status !== "draft").map((s) => (
            <SubmissionCard key={s.id} s={s} />
          ))}
        </div>
      ) : (
        <Empty>ยังไม่เคยส่งหลักฐาน</Empty>
      )}
    </>
  );
}

interface Overview {
  enforced: boolean;
  canToggle: boolean;
  affected: number;
  deadlines: { userId: number; name: string; robloxName: string | null; deadline: string; demotedAt: string | null; fromName: string | null; error: string | null }[];
}

/** หน้าของผู้บัญชาการลูกเสือ/ผู้ตรวจ */
export function ScoutReviewPage() {
  const { toast, confirm } = useFeedback();
  const [items, setItems] = useState<Queued[] | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    () =>
      Promise.all([api<{ items: Queued[] }>(`${base}/queue`), api<Overview>(`${base}/overview`)]).then(
        ([q, o]) => {
          setItems(q.items);
          setOverview(o);
        },
        (e) => setError(e.message),
      ),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await action();
      toast(done);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load();
    setBusy(false);
  }

  async function decide(s: Queued, approve: boolean) {
    const note = await confirm({
      title: approve ? "อนุมัติให้ผ่านการอบรม" : "ไม่ผ่านการอบรม",
      body: `${s.name}${s.robloxName ? ` (@${s.robloxName})` : ""}`,
      confirmLabel: approve ? "อนุมัติ" : "ไม่ผ่าน",
      danger: !approve,
      inputLabel: approve ? "หมายเหตุ (เว้นว่างได้)" : "เหตุผลที่ไม่ผ่าน",
    });
    if (note === null) return;
    run(() => api(`${base}/${s.id}/review`, "POST", { approve, note }), approve ? "อนุมัติแล้ว" : "ส่งผลไม่ผ่านแล้ว");
  }

  async function toggle(enforced: boolean) {
    const ok = await confirm({
      title: enforced ? "เปิดบังคับใช้กฎยศ" : "ปิดบังคับใช้กฎยศ",
      body: enforced
        ? `ตอนนี้มีสมาชิกเว็บ ${overview!.affected} คนที่ยศเข้าข่ายและยังไม่ผ่าน เมื่อเห็นคำเตือนจะเริ่มนับ 7 วัน ครบแล้วระบบลดยศในกลุ่ม Roblox จริงและคืนให้เองไม่ได้ ระหว่างนี้จะให้ยศสิบตรีขึ้นไปกับคนที่ยังไม่ผ่านไม่ได้`
        : "การนับถอยหลังที่ค้างอยู่จะถูกยกเลิก และให้ยศได้ตามปกติ (คนที่ถูกลดไปแล้วไม่ได้ยศคืนอัตโนมัติ)",
      confirmLabel: enforced ? "เปิดใช้" : "ปิด",
      danger: enforced,
    });
    if (ok === null) return;
    run(() => api(`${base}/rule`, "PUT", { enforced }), enforced ? "เปิดบังคับใช้แล้ว" : "ปิดบังคับใช้แล้ว");
  }

  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!items || !overview) return <SkeletonRows />;

  return (
    <>
      <Card className="flex flex-wrap items-center gap-3 p-5">
        <div className="min-w-0 flex-1">
          <h2 className="text-base font-semibold">กฎยศ: สิบตรี (OR-3) ถึง OF-7 ต้องผ่านอบรมค่ายลูกเสือ</h2>
          <p className="text-sm text-mute">
            {overview.enforced ? "กำลังบังคับใช้" : "ยังไม่บังคับใช้"} · สมาชิกเว็บที่เข้าข่ายและยังไม่ผ่าน {overview.affected} คน
            {!overview.canToggle && " · เปิดปิดได้เฉพาะเจ้าของเว็บ"}
          </p>
        </div>
        <Switch label="บังคับใช้กฎยศ" checked={overview.enforced} disabled={busy || !overview.canToggle} onChange={toggle} />
      </Card>

      <SectionTitle icon={ShieldCheck} aside={<Badge tone={items.length ? "warn" : "neutral"}>{items.length} รายการ</Badge>}>
        หลักฐานรออนุมัติ
      </SectionTitle>
      {!items.length ? (
        <Empty>ไม่มีหลักฐานรอตรวจ</Empty>
      ) : (
        <div className="space-y-3">
          {items.map((s) => (
            <div key={s.id}>
              <div className="mb-1 flex flex-wrap items-center gap-2 text-sm">
                <b>{s.name}</b>
                <span className="font-mono text-xs text-mute">{s.robloxName ? `@${s.robloxName}` : "ยกเลิกการเชื่อม Roblox แล้ว"}</span>
                <span className="text-xs text-gold">{s.rank}</span>
                {s.deadline && <Badge tone="danger">{left(s.deadline)}</Badge>}
              </div>
              <SubmissionCard s={s}>
                <div className="flex gap-2">
                  <Button variant="primary" icon={BadgeCheck} disabled={busy} onClick={() => decide(s, true)}>อนุมัติให้ผ่าน</Button>
                  <Button variant="danger" disabled={busy} onClick={() => decide(s, false)}>ไม่ผ่าน</Button>
                </div>
              </SubmissionCard>
            </div>
          ))}
        </div>
      )}

      <SectionTitle icon={Hourglass}>กำลังนับถอยหลัง และคนที่ถูกลดยศ</SectionTitle>
      {!overview.deadlines.length ? (
        <Empty>ยังไม่มีรายการ</Empty>
      ) : (
        <Card className="divide-y divide-white/5">
          {overview.deadlines.map((d) => (
            <div key={d.userId} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
              <span className="min-w-0 flex-1">
                <b>{d.name}</b> <span className="font-mono text-xs text-mute">{d.robloxName && `@${d.robloxName}`}</span>
                {d.error && <span className="block text-xs text-danger">ลดยศไม่สำเร็จ จะลองใหม่: {d.error}</span>}
              </span>
              {d.demotedAt ? <Badge tone="danger">ถูกลดจาก {d.fromName} · {time(d.demotedAt)}</Badge> : <Badge tone="warn">{left(d.deadline)}</Badge>}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
