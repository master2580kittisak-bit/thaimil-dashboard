/** เงินเดือนของฉัน: ยอดงวดนี้ ติ๊กถูกที่ทำได้ ตารางอัตรา ใบเสร็จ และการชี้แจง */
import { Banknote, Check, ChevronRight, CircleAlert, IdCard, ReceiptText, ShieldAlert, Table2, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { POSITION_PAY, SALARY_BASE, SALARY_MUST, SALARY_TICKS, TIER_NAME, type SalaryTier } from "../../src/server/services/levels";
import type { MoneyAlert } from "../../src/server/services/moneyWatch";
import type { Receipt, SalaryRow } from "../../src/server/services/salary";
import { api } from "./api";
import { Badge, Button, Card, CountUp, cx, Empty, inputClass, Notice, SectionTitle, SkeletonRows, useFeedback, type Tone } from "./components";
import { money, ReceiptModal } from "./Receipt";
import { time } from "./shared";

interface Mine { me: SalaryRow; position: number; slips: Receipt[]; rates: { tier: SalaryTier; amount: number }[]; nextAt: string; alerts: MoneyAlert[] }

export const ALERT_STATUS: Record<MoneyAlert["status"], [string, Tone]> = { open: ["รอคำชี้แจง", "warn"], explained: ["ชี้แจงแล้ว รอตรวจ", "warn"], cleared: ["ปิดเรื่องแล้ว", "ok"], upheld: ["คงคำสั่ง", "danger"] };

const Tick = ({ ok, label, hint, value }: { ok: boolean; label: string; hint: string; value: string }) => (
  <li className="flex items-center gap-3 border-b border-white/[0.06] py-2.5 last:border-0">
    <span className={cx("grid size-7 shrink-0 place-items-center rounded-lg", ok ? "bg-emerald-tac text-obsidian" : "border border-white/15 text-mute")}>
      {ok ? <Check className="size-4" aria-label="ผ่าน" /> : <X className="size-4" aria-label="ยังไม่ผ่าน" />}
    </span>
    <span className="min-w-0 flex-1"><span className={cx("block text-sm", ok ? "font-semibold" : "text-ink/85")}>{label}</span>{!ok && <span className="block text-xs text-mute">{hint}</span>}</span>
    <span className={cx("shrink-0 font-mono text-sm tabular-nums", ok ? "font-semibold text-emerald-tac" : "text-mute")}>{value}</span>
  </li>
);

export function SalaryPage({ onIdCard }: { onIdCard: () => void }) {
  const [data, setData] = useState<Mine | null>(null);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const load = useCallback(() => api<Mine>("/api/salary/me").then((d) => { setData(d); setError(""); }, (e: Error) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={6} />;
  const { me } = data;
  const must = SALARY_MUST.every((m) => m.ok(me));
  return (
    <div className="space-y-5">
      {data.alerts.filter((a) => a.status !== "cleared").map((a) => <MyAlert key={a.id} a={a} reload={load} />)}
      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <section className="bank-card self-start rounded-3xl border border-gold/35 p-5 sm:p-7">
          <p className="text-sm text-ink/80">เงินเดือนงวดนี้ของคุณ</p>
          <p className="mt-1 font-display text-4xl font-bold tabular-nums text-gold sm:text-5xl">฿<CountUp value={me.amount} /></p>
          <div className="mt-3"><Badge tone={me.paid ? "ok" : must ? "warn" : "danger"}>{me.paid ? "จ่ายงวดนี้แล้ว" : must ? "รอผู้บังคับบัญชาจ่าย" : "ยังไม่ผ่านเงื่อนไข"}</Badge></div>
          <dl className="mt-6 space-y-2 border-t border-white/10 pt-4 text-sm">
            <div className="flex justify-between gap-3"><dt className="text-ink/75">อัตราชั้น{TIER_NAME[me.tier]}</dt><dd className="tabular-nums">{money(me.rate)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink/75">เงินประจำตำแหน่ง</dt><dd className="tabular-nums">{money(data.position)}</dd></div>
            <div className="flex justify-between gap-3"><dt className="text-ink/75">ผลงาน 7 วันล่าสุด</dt><dd className="font-semibold tabular-nums text-gold">× {me.percent}%</dd></div>
          </dl>
          <p className="mt-4 text-xs text-ink/70">งวดใหม่เริ่มทุกวันพฤหัส 00:00 น. ยอดคิดตอนผู้บังคับบัญชากดจ่าย แล้วเงินเข้ากระเป๋าเมื่อคุณอยู่ในเกม</p>
          {!me.card && <Button variant="primary" className="mt-4 w-full sm:w-auto" icon={IdCard} onClick={onIdCard}>ทำบัตรประจำตัว</Button>}
        </section>
        <Card className="p-5">
          <h2 className="text-sm font-semibold">ต้องครบทุกข้อ</h2>
          <ul>{SALARY_MUST.map((m) => <Tick key={m.label} ok={m.ok(me)} label={m.label} hint={m.hint} value={m.ok(me) ? "ผ่าน" : "ขาด"} />)}</ul>
        </Card>
      </div>
      <Card className="p-5">
        <h2 className="text-sm font-semibold">ทำเพิ่ม ได้เงินเดือนเพิ่ม</h2>
        <p className="text-xs text-mute">ครบเงื่อนไขเริ่มที่ {SALARY_BASE}% สูงสุด 140%</p>
        <ul className="mt-2 md:columns-2 md:gap-8 [&>li]:break-inside-avoid">{SALARY_TICKS.map((t) => <Tick key={t.label} ok={t.ok(me)} label={t.label} hint={t.hint} value={`+${t.percent}%`} />)}</ul>
      </Card>

      <SectionTitle icon={Table2}>ตารางเงินเดือนต่อสัปดาห์</SectionTitle>
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="overflow-x-auto p-5">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs text-mute"><th className="pb-2 font-normal">ชั้นยศ</th><th className="pb-2 text-right font-normal">ฐาน 100%</th><th className="pb-2 text-right font-normal">สูงสุด 140%</th></tr></thead>
            <tbody>{data.rates.map((r) => (
              <tr key={r.tier} className={cx("border-t border-white/[0.06]", r.tier === me.tier && "font-semibold text-gold")}>
                <td className="py-2">{TIER_NAME[r.tier]}</td><td className="text-right tabular-nums">{money(r.amount)}</td><td className="text-right tabular-nums">{money(r.amount * 1.4)}</td>
              </tr>
            ))}</tbody>
          </table>
        </Card>
        <Card className="p-5">
          <h3 className="text-xs text-mute">เงินประจำตำแหน่ง บวกก่อนคูณผลงาน</h3>
          <dl className="mt-2 text-sm">{POSITION_PAY.map(([level, amount]) => <div key={level} className="flex justify-between border-t border-white/[0.06] py-2"><dt>ลำดับ {level} ขึ้นไป</dt><dd className="tabular-nums">{money(amount)}</dd></div>)}</dl>
        </Card>
      </div>

      <SectionTitle icon={ReceiptText}>สลิปของฉัน</SectionTitle>
      {!data.slips.length ? <Empty><Banknote className="mx-auto mb-2 size-6" aria-hidden />ยังไม่มีสลิป จะขึ้นหลังได้รับเงินเดือนงวดแรก</Empty> : <EntryList items={data.slips} onOpen={setReceipt} />}
      {receipt && <ReceiptModal items={[receipt]} onClose={() => setReceipt(null)} />}
    </div>
  );
}

export function EntryList({ items, onOpen }: { items: Receipt[]; onOpen: (r: Receipt) => void }) {
  return (
    <ul className="space-y-2">
      {items.map((r) => (
        <li key={r.id}>
          <button type="button" onClick={() => onOpen(r)} className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.06] bg-panel/70 px-4 py-3 text-left hover:bg-white/[0.05]">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-semibold">{r.category}{r.status === "rejected" && " (ไม่อนุมัติ)"}</span>
              <span className="block truncate text-xs text-mute">{r.from} → {r.to}</span>
              <span className="block text-xs text-mute">{time(r.doneAt ?? r.createdAt)}</span>
            </span>
            <span className="shrink-0 font-mono text-sm font-semibold tabular-nums">{money(r.amount)}</span>
            <ChevronRight className="size-4 shrink-0 text-mute" aria-hidden />
          </button>
        </li>
      ))}
    </ul>
  );
}

function MyAlert({ a, reload }: { a: MoneyAlert; reload: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [label, tone] = ALERT_STATUS[a.status];
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/salary/alerts/${a.id}/explain`, "POST", { text });
      toast("ส่งคำชี้แจงแล้ว");
      await reload();
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setBusy(false);
  }
  return (
    <section className={cx("rounded-3xl border p-5", a.froze ? "border-danger/50 bg-danger/10" : "border-gold/40 bg-gold/[0.07]")}>
      <div className="flex items-start gap-3">
        {a.froze ? <ShieldAlert className="size-6 shrink-0 text-danger" aria-hidden /> : <CircleAlert className="size-6 shrink-0 text-gold" aria-hidden />}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{a.froze ? "ระบบอายัดบัญชีของคุณ" : "ระบบพบรายการเงินผิดปกติ"}</h2><Badge tone={tone}>{label}</Badge></div>
          <p className="mt-1 text-sm">{a.rule}: {a.detail}</p>
          <p className="text-xs text-mute">{time(a.createdAt)}</p>
          {a.explanation && <p className="mt-2 text-sm text-ink/85">คำชี้แจงของคุณ: {a.explanation}</p>}
          {a.note && <p className="mt-1 text-sm">ผู้ตรวจ: {a.note}</p>}
          {a.status === "open" && (
            <form onSubmit={send} className="mt-3 space-y-2">
              <label className="block text-sm">เล่าว่าโอนเพราะอะไร
                <textarea className={cx(inputClass, "mt-1 min-h-24")} minLength={20} maxLength={600} required value={text} onChange={(e) => setText(e.target.value)} placeholder="อย่างน้อย 20 ตัวอักษร" />
              </label>
              <Button type="submit" variant="primary" loading={busy}>ส่งคำชี้แจง</Button>
            </form>
          )}
        </div>
      </div>
    </section>
  );
}
