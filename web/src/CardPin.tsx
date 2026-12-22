/** รหัสล็อกบัตร 6 หลัก: เปลี่ยนรหัส และยื่นคำร้องลืมรหัส */
import { Check, FileText, KeyRound } from "lucide-react";
import { useState, type FormEvent } from "react";
import type { PinRequest } from "../../src/server/services/cardDesk";
import { PIN_RESET_REASONS } from "../../src/server/services/levels";
import { api } from "./api";
import { Button, cx, inputClass, Modal, Notice, useFeedback } from "./components";

export const PinInput = ({ label, value, onChange, hint, autoFocus }: { label: string; value: string; onChange: (v: string) => void; hint?: string; autoFocus?: boolean }) => (
  <label className="block text-sm">
    {label}
    <input className={cx(inputClass, "mt-1 text-center !text-2xl tracking-[0.5em]")} type="password" inputMode="numeric" autoComplete="off" pattern="\d{6}" maxLength={6} required autoFocus={autoFocus}
      value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))} />
    {hint && <span className="mt-1 block text-xs text-mute">{hint}</span>}
  </label>
);

/** ขั้นของคำร้องลืมรหัส */
const FLOW = ["ยื่นคำร้องแล้ว", "เจ้าของแมพอนุมัติ", "รับรหัสเริ่มต้น", "ตั้งรหัสใหม่ของคุณ"] as const;

export function PinModal({ reset, starter, hasBirth, onClose, reload }: { reset: PinRequest | null; starter: boolean; hasBirth: boolean; onClose: () => void; reload: () => Promise<void> }) {
  const { toast } = useFeedback();
  const open = reset && (reset.status === "owner" || reset.status === "approved") ? reset : null;
  const [forgot, setForgot] = useState(!!open);
  const [code, setCode] = useState("");
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [ask, setAsk] = useState({ category: PIN_RESET_REASONS[0] as string, birthDate: "", reason: "" });
  const [busy, setBusy] = useState(false);
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  }
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (f.next !== f.again) return toast("รหัสใหม่สองช่องไม่ตรงกัน", "error");
    run(async () => {
      await api("/api/idcards/pin", "POST", { next: f.next, current: f.current });
      toast("ตั้งรหัสล็อกบัตรใหม่แล้ว");
      await reload();
      onClose();
    });
  };
  const change = (
    <form className="space-y-4" onSubmit={save}>
      <PinInput label={starter || code ? "รหัสเริ่มต้นที่ได้รับ" : "รหัสเดิม"} value={f.current} onChange={(current) => setF({ ...f, current })} />
      <PinInput label="รหัสใหม่ 6 หลัก" hint="ห้ามใช้เลขเรียงหรือเลขซ้ำ" value={f.next} onChange={(next) => setF({ ...f, next })} />
      <PinInput label="รหัสใหม่อีกครั้ง" value={f.again} onChange={(again) => setF({ ...f, again })} />
      <Button type="submit" variant="primary" className="w-full" loading={busy}>บันทึกรหัสใหม่</Button>
    </form>
  );
  if (!forgot)
    return (
      <Modal title="เปลี่ยนรหัสล็อกบัตร" onClose={onClose}>
        {change}
        <Button variant="ghost" className="mt-3 w-full" onClick={() => setForgot(true)}>ลืมรหัสเดิม</Button>
      </Modal>
    );
  const at = !open ? 0 : open.status === "owner" ? 1 : code || starter ? 3 : 2;
  return (
    <Modal title="ลืมรหัสล็อกบัตร" onClose={onClose}>
      <ol className="mb-5 space-y-2.5">
        {FLOW.map((s, i) => (
          <li key={s} aria-current={i === at ? "step" : undefined} className={cx("flex items-center gap-3 text-sm", i === at ? "font-semibold text-gold" : i > at && "text-mute")}>
            <span className={cx("grid size-7 shrink-0 place-items-center rounded-full font-mono text-xs", i < at ? "bg-emerald-tac text-obsidian" : i === at ? "bg-gold text-obsidian" : "bg-raised")}>{i < at ? <Check className="size-4" aria-label="เสร็จแล้ว" /> : i + 1}</span>
            {i === 0 && !open ? "ยื่นคำร้อง" : s}
          </li>
        ))}
      </ol>
      {!open ? (
        <form className="space-y-4" onSubmit={(e) => {
          e.preventDefault();
          run(async () => {
            await api("/api/idcards/pin/request", "POST", ask);
            toast("ส่งคำร้องถึงเจ้าของแมพแล้ว");
            await reload();
          });
        }}>
          {reset?.status === "rejected" && <Notice tone="danger">คำร้องครั้งก่อนไม่ผ่าน{reset.note && `: ${reset.note}`}</Notice>}
          <label className="block text-sm">เรื่องที่ยื่น<select className={cx(inputClass, "mt-1")} value={ask.category} onChange={(e) => setAsk({ ...ask, category: e.target.value })}>{PIN_RESET_REASONS.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="block text-sm">วันเกิดที่อยู่บนบัตร<input type="date" required className={cx(inputClass, "mt-1")} value={ask.birthDate} onChange={(e) => setAsk({ ...ask, birthDate: e.target.value })} />{hasBirth && <span className="mt-1 block text-xs text-mute">ดูได้จากบัตรหลักของคุณ ใช้ช่วยยืนยันว่าเป็นเจ้าของ</span>}</label>
          <label className="block text-sm">เล่าว่าเกิดอะไรขึ้น<textarea required minLength={10} maxLength={500} rows={3} className={cx(inputClass, "mt-1")} value={ask.reason} onChange={(e) => setAsk({ ...ask, reason: e.target.value })} /></label>
          <Button type="submit" variant="primary" className="w-full" icon={FileText} loading={busy}>ส่งคำร้อง</Button>
          <Button variant="ghost" className="w-full" onClick={() => setForgot(false)}>จำรหัสเดิมได้</Button>
        </form>
      ) : open.status === "owner" ? (
        <>
          <p className="text-sm text-mute">ผลจะแจ้งใน Discord บนเว็บ และในแมพ ระหว่างนี้บัตรของคุณยังใช้ได้ตามปกติ</p>
          <Button variant="ghost" className="mt-4 w-full" loading={busy} onClick={() => run(async () => { await api(`/api/idcards/pin/request/${open.id}/cancel`, "POST"); await reload(); })}>ยกเลิกคำร้อง</Button>
        </>
      ) : (
        <>
          {code ? (
            <div className="mb-5 rounded-2xl border border-gold/40 bg-obsidian/60 p-4 text-center">
              <p className="text-sm text-mute">รหัสเริ่มต้นของคุณ</p>
              <p className="font-mono text-4xl font-bold tracking-[0.2em] text-gold">{code}</p>
              <p className="mt-1 text-xs text-mute">แสดงครั้งเดียว ใช้ตั้งรหัสใหม่ด้านล่างได้เลย</p>
            </div>
          ) : (
            <Button variant="primary" icon={KeyRound} className="mb-5 w-full" loading={busy} onClick={() => run(async () => { const r = await api<{ code: string }>("/api/idcards/pin/starter", "POST"); setCode(r.code); setF((x) => ({ ...x, current: r.code })); })}>{starter ? "ขอรหัสเริ่มต้นใหม่อีกครั้ง" : "รับรหัสเริ่มต้น"}</Button>
          )}
          {(code || starter) && change}
        </>
      )}
    </Modal>
  );
}
