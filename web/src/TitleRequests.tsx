/** ขอสร้าง Title ใหม่ และคิวอนุมัติของบอร์ดบริหาร/เจ้าของ */
import { Check, Clock, Send, Tag, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Notice, SectionTitle, SkeletonRows, useFeedback } from "./components";
import { time } from "./shared";

interface Item {
  id: number;
  text: string;
  bg: string;
  fg: string;
  iconId: string;
  reason: string;
  status: "pending" | "sending" | "approved" | "rejected" | "cancelled";
  note: string;
  createdAt: string;
  requesterId: number;
  requester: string;
  reviewer: string | null;
}
interface Data {
  items: Item[];
  canDecide: boolean;
  canRequest: boolean;
  userId: number;
}

const STATUS = {
  pending: ["รออนุมัติ", "warn"],
  sending: ["กำลังส่งเข้าเกม", "warn"],
  approved: ["อนุมัติแล้ว", "ok"],
  rejected: ["ไม่อนุมัติ", "danger"],
  cancelled: ["ยกเลิกแล้ว", "neutral"],
} as const;

const Chip = ({ text, bg, fg }: { text: string; bg: string; fg: string }) => (
  <span className="rounded-md px-2 py-0.5 text-xs font-semibold" style={{ background: bg, color: fg }}>{text || "ตัวอย่าง"}</span>
);

const empty = { text: "", bg: "#1f2937", fg: "#ffffff", iconId: "", reason: "" };

export function TitleRequests() {
  const { toast, confirm } = useFeedback();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(empty);

  const load = useCallback(() => api<Data>("/api/title-requests").then(setData, (e) => setError(e.message)), []);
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

  function submit(e: FormEvent) {
    e.preventDefault();
    run(async () => {
      await api("/api/title-requests", "POST", form);
      setForm(empty);
    }, "ส่งคำขอแล้ว รอบอร์ดบริหารหรือเจ้าของอนุมัติ");
  }

  async function decide(item: Item, approve: boolean) {
    const note = await confirm({
      title: approve ? "อนุมัติ Title" : "ไม่อนุมัติ Title",
      body: approve ? `บันทึก "${item.text}" เข้าคลังในเกม ต้องมีเซิร์ฟเวอร์เกมเปิดอยู่` : `คำขอ "${item.text}" ของ ${item.requester}`,
      confirmLabel: approve ? "อนุมัติ" : "ไม่อนุมัติ",
      danger: !approve,
      inputLabel: approve ? "หมายเหตุ (เว้นว่างได้)" : "เหตุผล",
    });
    if (note === null) return;
    run(() => api(`/api/title-requests/${item.id}/decision`, "POST", { approve, note }), approve ? "อนุมัติแล้ว" : "ปฏิเสธแล้ว");
  }

  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <SkeletonRows />;

  return (
    <>
      {data.canRequest && (
        <>
          <SectionTitle icon={Send}>ขอสร้าง Title ใหม่</SectionTitle>
          <Card className="p-5">
            <form className="space-y-3" onSubmit={submit}>
              <label className="block text-sm">
                ข้อความ (ไม่เกิน 40 ตัวอักษร)
                <input className={cx(inputClass, "mt-1")} required maxLength={40} value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
              </label>
              <div className="flex flex-wrap items-end gap-4">
                <label className="text-sm">สีพื้น<input type="color" className="mt-1 block h-9 w-16" value={form.bg} onChange={(e) => setForm({ ...form, bg: e.target.value })} /></label>
                <label className="text-sm">สีตัวอักษร<input type="color" className="mt-1 block h-9 w-16" value={form.fg} onChange={(e) => setForm({ ...form, fg: e.target.value })} /></label>
                <label className="min-w-0 flex-1 basis-48 text-sm">Image ID ไอคอน (ถ้ามี)<input className={cx(inputClass, "mt-1")} pattern="\d{0,19}" value={form.iconId} onChange={(e) => setForm({ ...form, iconId: e.target.value })} /></label>
                <Chip {...form} />
              </div>
              <label className="block text-sm">
                เหตุผลที่ขอ
                <textarea className={cx(inputClass, "mt-1 min-h-20")} required minLength={3} maxLength={300} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
              </label>
              <Button type="submit" variant="primary" icon={Send} loading={busy}>ส่งคำขอ</Button>
            </form>
          </Card>
        </>
      )}

      <SectionTitle icon={data.canDecide ? Clock : Tag}>{data.canDecide ? "คิวคำขอ Title" : "คำขอของคุณ"}</SectionTitle>
      {!data.items.length ? (
        <Empty>ยังไม่มีคำขอ</Empty>
      ) : (
        <Card className="divide-y divide-white/5">
          {data.items.map((item) => {
            const [label, tone] = STATUS[item.status];
            return (
              <div key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <Chip {...item} />
                <span className="min-w-0 flex-1 text-sm">
                  <span className="block break-words">{item.reason}</span>
                  <span className="text-xs text-mute">
                    โดย {item.requester} · {time(item.createdAt)}
                    {item.reviewer && ` · ตรวจโดย ${item.reviewer}`}
                    {item.note && ` · ${item.note}`}
                  </span>
                </span>
                <Badge tone={tone}>{label}</Badge>
                {item.status === "pending" && data.canDecide && item.requesterId !== data.userId && (
                  <>
                    <Button variant="primary" icon={Check} disabled={busy} onClick={() => decide(item, true)}>อนุมัติ</Button>
                    <Button variant="danger" icon={X} disabled={busy} onClick={() => decide(item, false)}>ไม่อนุมัติ</Button>
                  </>
                )}
                {item.status === "pending" && item.requesterId === data.userId && (
                  <Button variant="ghost" disabled={busy} onClick={() => run(() => api(`/api/title-requests/${item.id}`, "DELETE"), "ยกเลิกคำขอแล้ว")}>ยกเลิก</Button>
                )}
              </div>
            );
          })}
        </Card>
      )}
    </>
  );
}
