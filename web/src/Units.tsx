import { Check, ImagePlus, Send, Trash2, Upload, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { UNIT_CREATE_LEVEL } from "../../src/server/services/levels";
import { MAX_UPLOAD_BYTES } from "../../src/server/services/profileOptions";
import { api, type Me } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Modal, Notice, SectionTitle, SkeletonRows, useFeedback, type Tone } from "./components";
import { time } from "./shared";

interface Unit {
  id: number; name: string; en: string; description: string; color: string;
  status: "pending" | "approved" | "rejected" | "cancelled" | "removed";
  reason: string | null; assetId: string | null; assetError: string | null; uploading: boolean; hasEmblem: boolean;
  requesterId: number; requester: string | null; reviewer: string | null; createdAt: string;
}
interface Data { units: Unit[]; canApprove: boolean; canCreate: boolean; isOwner: boolean; sync: { dirty: boolean; error: string | null; syncedAt: string | null } }

const STATUS: Record<Unit["status"], [string, Tone]> = {
  pending: ["รออนุมัติ", "warn"], approved: ["อนุมัติแล้ว", "ok"], rejected: ["ไม่อนุมัติ", "danger"],
  cancelled: ["ยกเลิก", "neutral"], removed: ["ยุบแล้ว", "neutral"],
};

export function Units({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState({ name: "", en: "", description: "", color: "#4e8046" });
  const [file, setFile] = useState<File | null>(null);
  const [review, setReview] = useState<{ unit: Unit; assetId: string; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, confirm } = useFeedback();

  const load = useCallback(async () => setData(await api<Data>("/api/units")), []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function act(done: string, action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      toast(done);
      setReview(null);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load().catch((e) => setError(e.message));
    onChanged();
    setBusy(false);
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    act("ส่งคำขอแล้ว", async () => {
      const { id } = await api<{ id: number }>("/api/units", "POST", form);
      if (file) {
        const res = await fetch(`/api/units/${id}/emblem`, { method: "PUT", headers: { "content-type": file.type }, body: file });
        if (!res.ok) throw new Error(`ส่งคำขอแล้ว แต่อัปตราไม่สำเร็จ: ${(await res.json().catch(() => ({}))).error ?? res.status} (ยกเลิกคำขอแล้วยื่นใหม่ได้)`);
      }
      setForm({ name: "", en: "", description: "", color: "#4e8046" });
      setFile(null);
    });
  }

  async function ask(title: string, body: string, done: string, action: () => Promise<unknown>) {
    if ((await confirm({ title, body, danger: true })) !== null) await act(done, action);
  }

  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows />;
  const mine = data.units.find((u) => u.requesterId === me.user.id && u.status === "pending");

  const card = (u: Unit) => (
    <Card key={u.id} className="flex flex-wrap items-start gap-4 p-4">
      {u.hasEmblem ? (
        <img src={`/api/units/${u.id}/emblem`} alt="" className="size-20 object-contain" />
      ) : (
        <span className="grid size-20 place-items-center rounded-2xl border-2 font-mono text-xs" style={{ borderColor: u.color, background: `${u.color}26` }}>ไม่มีตรา</span>
      )}
      <div className="min-w-52 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="size-3 rounded-full" style={{ background: u.color }} aria-hidden />
          <h3 className="font-semibold">{u.name}</h3>
          <Badge tone={STATUS[u.status][1]}>{STATUS[u.status][0]}</Badge>
        </div>
        {u.en && <div className="font-mono text-xs text-mute">{u.en}</div>}
        <p className="mt-1 text-sm text-mute">{u.description}</p>
        <p className="mt-1 text-xs text-mute">ยื่นโดย {u.requester ?? "-"} · {time(u.createdAt)}{u.reviewer ? ` · พิจารณาโดย ${u.reviewer}` : ""}</p>
        {u.reason && <p className="text-xs text-gold">เหตุผล: {u.reason}</p>}
        {u.status === "approved" && (
          <p className="mt-1 text-xs">
            {u.assetId ? <span className="font-mono text-emerald-tac">Asset ID {u.assetId}</span>
              : u.assetError ? <span className="text-danger">อัปตราไม่สำเร็จ: {u.assetError}</span>
              : u.uploading ? <span className="text-gold">Roblox กำลังประมวลผลตรา</span>
              : <span className="text-mute">ยังไม่มีตราในเกม (ใช้ตราสีแทน)</span>}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {u.status === "pending" && u.requesterId === me.user.id && (
          <Button variant="danger" icon={X} disabled={busy} onClick={() => ask("ยกเลิกคำขอ", `ยกเลิกคำขอ "${u.name}"?`, "ยกเลิกแล้ว", () => api(`/api/units/${u.id}/request`, "DELETE"))}>ยกเลิกคำขอ</Button>
        )}
        {u.status === "pending" && data.canApprove && u.requesterId !== me.user.id && (
          <Button variant="primary" icon={Check} onClick={() => setReview({ unit: u, assetId: "", reason: "" })}>พิจารณา</Button>
        )}
        {u.status === "approved" && data.canApprove && (
          <>
            {u.assetError && <Button icon={Upload} disabled={busy} onClick={() => act("ลองอัปโหลดใหม่แล้ว", () => api(`/api/units/${u.id}/asset`, "PUT", { assetId: null }))}>อัปใหม่</Button>}
            <Button icon={ImagePlus} disabled={busy} onClick={async () => {
              const value = await confirm({ title: "ใส่ Asset ID ตราเอง", body: "ใช้ Image ID (ไม่ใช่ Decal ID) ที่เกมมีสิทธิ์ใช้", inputLabel: "Asset ID" });
              if (value) act("บันทึก Asset ID แล้ว", () => api(`/api/units/${u.id}/asset`, "PUT", { assetId: value }));
            }}>ใส่ ID เอง</Button>
          </>
        )}
        {u.status === "approved" && data.isOwner && (
          <Button variant="danger" icon={Trash2} disabled={busy} onClick={() => ask("ยุบหน่วย", `ยุบ "${u.name}"? ทีมจะหายจากเกม สังกัดหลักและตำแหน่งในหน่วยนี้จะถูกถอด`, "ยุบหน่วยแล้ว", () => api(`/api/units/${u.id}`, "DELETE"))}>ยุบ</Button>
        )}
      </div>
    </Card>
  );

  const pending = data.units.filter((u) => u.status === "pending");
  const others = data.units.filter((u) => u.status !== "pending");

  return (
    <>
      {data.canCreate && !mine && (
        <Card className="p-5">
          <h2 className="font-semibold">สร้างหน่วยงานใหม่</h2>
          <p className="mb-3 text-xs text-mute">เฉพาะลำดับ {UNIT_CREATE_LEVEL} ขึ้นไป · ต้องให้ผู้มีสิทธิ์อนุมัติคนอื่นอนุมัติก่อนจึงขึ้นในเกม</p>
          <form className="space-y-3" onSubmit={submit}>
            <div className="grid gap-3 md:grid-cols-2">
              <label className="text-sm">ชื่อหน่วย (ไทย)
                <input className={cx(inputClass, "mt-1")} required minLength={3} maxLength={26} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
              </label>
              <label className="text-sm">ชื่ออังกฤษ (ไม่บังคับ)
                <input className={cx(inputClass, "mt-1")} maxLength={40} pattern="[A-Za-z0-9 .'\(\)\-]*" value={form.en} onChange={(e) => setForm({ ...form, en: e.target.value })} />
              </label>
            </div>
            <label className="block text-sm">คำอธิบาย
              <input className={cx(inputClass, "mt-1")} required minLength={5} maxLength={160} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </label>
            <div className="flex flex-wrap items-end gap-4">
              <label className="text-sm">สีประจำหน่วย
                <input type="color" className="mt-1 block h-10 w-20 rounded-lg border border-white/10 bg-transparent" value={form.color} onChange={(e) => setForm({ ...form, color: e.target.value })} />
              </label>
              <label className="text-sm">ไฟล์ตรากรม (PNG/JPG ไม่เกิน 4 MB)
                <input type="file" data-unit-emblem accept="image/jpeg,image/png,image/webp" className={cx(inputClass, "mt-1")} onChange={(e) => {
                  const picked = e.target.files?.[0] ?? null;
                  if (picked && picked.size > MAX_UPLOAD_BYTES) {
                    toast("ไฟล์ใหญ่เกิน 4 MB", "error");
                    e.target.value = "";
                  } else setFile(picked);
                }} />
              </label>
              <Button type="submit" variant="primary" icon={Send} loading={busy} className="ml-auto">ส่งคำขอ</Button>
            </div>
          </form>
        </Card>
      )}

      {data.canApprove && (data.sync.dirty || data.sync.error) && (
        <Notice>{data.sync.error ? `ส่งรายชื่อหน่วยเข้าแมพไม่สำเร็จ ระบบจะลองใหม่: ${data.sync.error}` : "กำลังส่งรายชื่อหน่วยเข้าแมพ"}</Notice>
      )}
      {error && <Notice tone="danger">{error}</Notice>}

      <SectionTitle icon={Send}>{data.canApprove ? `คิวรออนุมัติ (${pending.length})` : "คำขอที่รออนุมัติ"}</SectionTitle>
      <div className="space-y-3">{pending.length ? pending.map(card) : <Empty>ไม่มีคำขอที่รออยู่</Empty>}</div>
      {others.length > 0 && (
        <>
          <SectionTitle icon={Check}>ประวัติคำขอ</SectionTitle>
          <div className="space-y-3">{others.map(card)}</div>
        </>
      )}

      {review && (
        <Modal title={`พิจารณา: ${review.unit.name}`} onClose={() => setReview(null)}>
          <div className="space-y-3 text-sm">
            <p className="text-mute">{review.unit.description}</p>
            <p className="text-gold">ตรวจชื่อ คำอธิบาย และรูปตราให้เหมาะสม เมื่ออนุมัติ รูปจะถูกอัปโหลดขึ้น Roblox ในนามเจ้าของเกม</p>
            <label className="block">Asset ID ตรา (ไม่บังคับ ใส่ถ้ามีอยู่แล้ว จะไม่อัปโหลดใหม่)
              <input className={cx(inputClass, "mt-1 font-mono")} inputMode="numeric" value={review.assetId} onChange={(e) => setReview({ ...review, assetId: e.target.value.trim() })} />
            </label>
            <label className="block">เหตุผล (ไม่บังคับ)
              <input className={cx(inputClass, "mt-1")} maxLength={200} value={review.reason} onChange={(e) => setReview({ ...review, reason: e.target.value })} />
            </label>
            <div className="flex justify-end gap-2">
              <Button variant="danger" icon={X} disabled={busy} onClick={() => act("ปฏิเสธคำขอแล้ว", () => api(`/api/units/${review.unit.id}/decision`, "POST", { approve: false, reason: review.reason || undefined }))}>ไม่อนุมัติ</Button>
              <Button variant="primary" icon={Check} loading={busy} onClick={() => act("อนุมัติหน่วยแล้ว", () => api(`/api/units/${review.unit.id}/decision`, "POST", { approve: true, assetId: review.assetId || undefined, reason: review.reason || undefined }))}>อนุมัติ</Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
