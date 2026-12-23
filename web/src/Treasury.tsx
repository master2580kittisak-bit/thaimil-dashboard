/** กองทุนและจ่ายเงินเดือน (800+): นับถอยหลังงบ จ่ายเงินเดือน โอน อนุมัติ และตั้งค่าของเจ้าของ */
import { ArrowRight, BookText, Check, Clock, HandCoins, Landmark, PiggyBank, Search, Send, Settings2, Stamp, UsersRound, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { BONUS_MAX, BONUS_PURPOSES, FUND_PURPOSES, FUND_TRANSFER_MAX, fundRules, MAX_PAYROLL, TIER_NAME, type SalaryTier } from "../../src/server/services/levels";
import type { MoneyAlert } from "../../src/server/services/moneyWatch";
import type { Receipt, SalaryRow } from "../../src/server/services/salary";
import { api } from "./api";
import { PinInput } from "./CardPin";
import { Badge, Button, Card, CountUp, cx, Empty, inputClass, Modal, Notice, Segmented, SkeletonRows, useFeedback } from "./components";
import { money, ReceiptModal } from "./Receipt";
import { ALERT_STATUS, EntryList } from "./Salary";
import { time } from "./shared";

interface Staff { id: number; name: string; balance: number; frozen: boolean }
interface Fund {
  treasury: { balance: number; weekly: number; nextAt: string; payeeId: number | null; payee: string | null; blocked: string | null };
  myId: number; isOwner: boolean; balance: number; hasPin: boolean; entries: Receipt[]; waiting: (Receipt & { canDecide: boolean })[];
  staff: Staff[]; rates: { tier: SalaryTier; amount: number }[]; now: number;
}
type Tab = "home" | "payroll" | "send" | "approve" | "book" | "settings";
interface Props { data: Fund; reload: () => Promise<void>; onReceipts: (r: Receipt[]) => void }

export function TreasuryPage({ onIdCard }: { onIdCard: () => void }) {
  const [data, setData] = useState<Fund | null>(null);
  const [skew, setSkew] = useState(0);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<Tab>("home");
  const [receipts, setReceipts] = useState<Receipt[] | null>(null);
  const load = useCallback(() => api<Fund>("/api/treasury").then((d) => { setData(d); setSkew(d.now - Date.now()); setError(""); }, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    return () => clearInterval(t);
  }, [load]);
  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={6} />;
  const props: Props = { data, reload: load, onReceipts: setReceipts };
  const todo = data.waiting.filter((w) => w.canDecide).length;
  const tabs: [Tab, string, typeof Landmark][] = [
    ["home", "ภาพรวม", Landmark], ["payroll", "จ่ายเงินเดือน", UsersRound], ["send", "โอนเงิน", Send], ["approve", todo ? `รออนุมัติ (${todo})` : "รออนุมัติ", Stamp], ["book", "สมุดรายการ", BookText],
    ...(data.isOwner ? [["settings", "เติมและตั้งค่า", Settings2] as [Tab, string, typeof Landmark]] : []),
  ];
  return (
    <div className="space-y-5">
      <Segmented grid label="กองทุน" value={tab} onChange={setTab} items={tabs} />
      {error && <Notice tone="danger">{error}</Notice>}
      {!data.hasPin && (
        <Notice>
          <span className="block">ทุกการโอนต้องยืนยันด้วยรหัส 6 หลักของบัตรประจำตัว ทำบัตรหรือตั้งรหัสก่อนจึงจะโอนได้</span>
          <Button className="mt-2" onClick={onIdCard}>ไปหน้าบัตรประจำตัว</Button>
        </Notice>
      )}
      {tab === "home" && <Overview data={data} skew={skew} reload={load} go={setTab} />}
      {tab === "payroll" && <Payroll {...props} />}
      {tab === "send" && <SendForm {...props} />}
      {tab === "approve" && <Approve {...props} />}
      {tab === "book" && <Book {...props} />}
      {tab === "settings" && data.isOwner && <Settings {...props} />}
      {receipts && <ReceiptModal items={receipts} onClose={() => setReceipts(null)} />}
    </div>
  );
}

function Countdown({ at, skew, onZero }: { at: string; skew: number; onZero: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = Math.max(0, Math.floor((new Date(at).getTime() - now - skew) / 1000));
  const zero = left === 0;
  useEffect(() => {
    if (!zero) return;
    onZero();
    const t = setInterval(onZero, 5000);
    return () => clearInterval(t);
  }, [zero, onZero]);
  const parts: [number, string][] = [[Math.floor(left / 86400), "วัน"], [Math.floor(left / 3600) % 24, "ชม."], [Math.floor(left / 60) % 60, "นาที"], [left % 60, "วินาที"]];
  return (
    <div className="flex gap-2" role="timer" aria-label="เวลาที่เหลือก่อนงบเข้า">
      {parts.map(([n, unit]) => (
        <span key={unit} className="min-w-0 flex-1 rounded-2xl bg-black/30 px-1 py-2 text-center sm:max-w-20">
          <span className="block font-display text-2xl font-bold tabular-nums sm:text-3xl">{String(n).padStart(2, "0")}</span>
          <span className="text-xs text-ink/70">{unit}</span>
        </span>
      ))}
    </div>
  );
}

function Overview({ data, skew, reload, go }: { data: Fund; skew: number; reload: () => Promise<void>; go: (t: Tab) => void }) {
  const t = data.treasury;
  const mine = t.payeeId === data.myId;
  const weeks = Math.floor(t.balance / t.weekly);
  return (
    <>
      <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
        <section className="bank-card self-start rounded-3xl border border-gold/35 p-5 sm:p-7">
          <h2 className="flex items-center gap-2 text-sm font-semibold"><Clock className="size-4 text-gold" aria-hidden />{mine ? "งบจะเข้าบัญชีกองทุนของคุณ" : `งบจะเข้าบัญชีของ ${t.payee ?? "ผู้รับงบ"}`}</h2>
          <p className="mb-4 mt-1 font-display text-4xl font-bold tabular-nums text-gold sm:text-5xl">{money(t.weekly)}</p>
          {t.blocked ? <Notice tone="danger">งวดนี้ยังไม่ออก: {t.blocked} เงินยังอยู่ในกองทุนหลัก และจะออกเองเมื่อแก้แล้ว</Notice> : <Countdown at={t.nextAt} skew={skew} onZero={reload} />}
          <p className="mt-3 text-sm text-ink/80">เข้า {time(t.nextAt)} จากนั้นทุกวันพฤหัส 00:00 น.</p>
        </section>
        <div className="grid gap-4">
          <Card className="p-5">
            <p className="flex items-center gap-2 text-sm text-mute"><HandCoins className="size-4" aria-hidden />บัญชีกองทุนของคุณ</p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums">฿<CountUp value={data.balance} /></p>
            <p className="mt-1 text-xs text-mute">แยกจากเงินส่วนตัวในเกม ใช้จ่ายเงินเดือนและโอนงบเท่านั้น</p>
            <div className="mt-3 flex flex-wrap gap-2"><Button variant="primary" onClick={() => go("payroll")}>จ่ายเงินเดือน</Button><Button onClick={() => go("send")}>โอนเงิน</Button></div>
          </Card>
          <Card className="p-5">
            <p className="flex items-center gap-2 text-sm text-mute"><PiggyBank className="size-4" aria-hidden />กองทุนหลักของแมพ</p>
            <p className="mt-1 font-display text-3xl font-bold tabular-nums">฿<CountUp value={t.balance} /></p>
            <p className="mt-1 text-xs text-mute">พอจ่ายงบอีก {weeks} สัปดาห์</p>
            {data.isOwner && <Button className="mt-3" onClick={() => go("settings")}>เติมกองทุน</Button>}
          </Card>
        </div>
      </div>
      <Card className="p-5">
        <h2 className="text-sm font-semibold">เงินเดินทางอย่างไร</h2>
        <ol className="mt-3 grid gap-2 sm:grid-cols-4">
          {["เจ้าของเติมกองทุนหลัก", `ระบบส่งงบให้ ${t.payee ?? "ผู้รับงบ"}`, "โอนต่อให้ลำดับ 800 ขึ้นไป", "จ่ายเข้ากระเป๋าในเกมของกำลังพล"].map((s, i) => (
            <li key={s} className="flex items-center gap-2 rounded-2xl bg-white/[0.04] p-3 text-sm"><span className="grid size-7 shrink-0 place-items-center rounded-lg bg-gold/15 text-xs font-bold text-gold">{i + 1}</span>{s}</li>
          ))}
        </ol>
      </Card>
      <Card className="p-5">
        <h2 className="text-sm font-semibold">บัญชีกองทุนของผู้บังคับบัญชา</h2>
        <ul className="mt-2">{data.staff.map((s) => (
          <li key={s.id} className="flex items-center gap-3 border-t border-white/[0.06] py-2.5 text-sm first:border-0"><span className="min-w-0 flex-1 truncate">{s.name}</span>{s.frozen && <Badge tone="danger">ถูกอายัด</Badge>}<span className="font-mono tabular-nums">{money(s.balance)}</span></li>
        ))}</ul>
      </Card>
    </>
  );
}

/** ขั้นสุดท้ายของทุกการโอน: ทวนข้อมูลแล้วใส่รหัส */
function Confirm({ title, rows, warn, onClose, onDone, submit }: { title: string; rows: [string, string][]; warn?: string; onClose: () => void; onDone: () => void; submit: (pin: string) => Promise<unknown> }) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function go(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await submit(pin);
      onDone();
    } catch (err) {
      setError((err as Error).message);
      setPin("");
    }
    setBusy(false);
  }
  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={go} className="space-y-4">
        <dl className="space-y-2 rounded-2xl bg-white/[0.04] p-4 text-sm">{rows.map(([k, v]) => <div key={k} className="flex gap-3"><dt className="w-24 shrink-0 text-mute">{k}</dt><dd className="min-w-0 break-words font-medium">{v}</dd></div>)}</dl>
        {warn && <Notice>{warn}</Notice>}
        {error && <Notice tone="danger">{error}</Notice>}
        <PinInput label="รหัส 6 หลักของบัตรประจำตัว" value={pin} onChange={setPin} autoFocus />
        <div className="flex justify-end gap-2"><Button variant="ghost" onClick={onClose}>กลับไปแก้</Button><Button type="submit" variant="gold" loading={busy} disabled={pin.length !== 6}>ยืนยัน</Button></div>
      </form>
    </Modal>
  );
}

function Payroll({ data, reload, onReceipts }: Props) {
  const [typed, setTyped] = useState("");
  const [rows, setRows] = useState<SalaryRow[] | null>(null);
  const [error, setError] = useState("");
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [ask, setAsk] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api<{ people: SalaryRow[] }>(`/api/treasury/payroll?q=${encodeURIComponent(typed.trim())}`).then(
      (r) => { if (live) { setRows(r.people); setPicked(new Set()); setError(""); } }, (e: Error) => { if (live) setError(e.message); }), typed ? 350 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [typed, version]);
  const can = (r: SalaryRow) => !r.paid && r.amount > 0 && (r.id !== data.myId || data.isOwner);
  const chosen = rows?.filter((r) => picked.has(r.id)) ?? [];
  const total = chosen.reduce((s, r) => s + r.amount, 0);
  const all = rows?.filter(can).slice(0, MAX_PAYROLL) ?? [];
  const toggle = (id: number) => setPicked((old) => { const next = new Set(old); if (!next.delete(id) && next.size < MAX_PAYROLL) next.add(id); return next; });
  return (
    <>
      <p className="text-sm text-mute">ระบบคิดยอดให้จากยศ ตำแหน่ง และผลงาน 7 วัน แต่ละคนรับได้สัปดาห์ละครั้ง เลือกได้ครั้งละ {MAX_PAYROLL} คน</p>
      <div className="flex flex-wrap gap-2">
        <label className="relative min-w-0 flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mute" aria-hidden /><input className={cx(inputClass, "!pl-10")} aria-label="ค้นชื่อ" placeholder="ค้นชื่อ" value={typed} onChange={(e) => setTyped(e.target.value)} /></label>
        <Button disabled={!all.length} onClick={() => setPicked(picked.size ? new Set() : new Set(all.map((r) => r.id)))}>{picked.size ? "ล้างที่เลือก" : `เลือกทุกคนที่รับได้ (${all.length})`}</Button>
      </div>
      {error ? <Notice tone="danger">{error}</Notice> : !rows ? <SkeletonRows rows={5} /> : !rows.length ? <Empty>ไม่พบชื่อนี้</Empty> : (
        <ul className="space-y-2 pb-24">{rows.map((r) => (
          <li key={r.id}>
            <label className={cx("flex items-center gap-3 rounded-2xl border px-4 py-3", picked.has(r.id) ? "border-gold/60 bg-gold/[0.08]" : "border-white/[0.06] bg-panel/70", can(r) ? "cursor-pointer" : "opacity-65")}>
              <input type="checkbox" className="size-5 shrink-0 accent-[var(--color-gold)]" disabled={!can(r)} checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
              <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{r.name}</span><span className="block truncate text-xs text-mute">{r.rank ?? TIER_NAME[r.tier]}</span></span>
              <span className="shrink-0 text-right">
                <span className="block font-mono text-sm font-semibold tabular-nums">{r.amount ? money(r.amount) : "-"}</span>
                <span className="block text-xs text-mute">{r.paid ? "จ่ายแล้ว" : r.frozen ? "ถูกอายัด" : !r.card ? "ยังไม่มีบัตร" : !r.roblox ? "ยังไม่ผูก Roblox" : !r.amount ? "ความประพฤติต่ำ" : `ผลงาน ${r.percent}%`}</span>
              </span>
            </label>
          </li>
        ))}</ul>
      )}
      {chosen.length > 0 && (
        <div className="fixed inset-x-3 bottom-20 z-20 mx-auto flex max-w-3xl items-center gap-3 rounded-2xl border border-gold/50 bg-panel p-3 shadow-2xl lg:bottom-5">
          <p className="min-w-0 flex-1 text-sm">{chosen.length} คน รวม <b className="tabular-nums text-gold">{money(total)}</b>{total > data.balance && <span className="block text-xs text-danger">เงินในบัญชีกองทุนไม่พอ</span>}</p>
          <Button variant="gold" disabled={total > data.balance || !data.hasPin} onClick={() => setAsk(crypto.randomUUID())}>จ่าย</Button>
        </div>
      )}
      {ask && <Confirm title="จ่ายเงินเดือน" onClose={() => setAsk(null)}
        rows={[["ผู้รับ", chosen.length > 4 ? `${chosen.slice(0, 4).map((r) => r.name).join(", ")} และอีก ${chosen.length - 4} คน` : chosen.map((r) => r.name).join(", ")], ["ยอดรวม", money(total)], ["เหลือหลังจ่าย", money(data.balance - total)]]}
        submit={async (pin) => { const { receipts } = await api<{ receipts: Receipt[] }>("/api/treasury/pay", "POST", { requestId: ask, kind: "salary", to: chosen.map((r) => r.id), pin }); onReceipts(receipts); }}
        onDone={() => { setAsk(null); setVersion((v) => v + 1); reload(); }} />}
    </>
  );
}

const Label = ({ text, children, hint }: { text: string; children: ReactNode; hint?: string }) => <label className="block text-sm">{text}{children}{hint && <span className="mt-1 block text-xs text-mute">{hint}</span>}</label>;

function SendForm({ data, reload, onReceipts }: Props) {
  const [kind, setKind] = useState<"fund" | "bonus">("fund");
  const [people, setPeople] = useState<SalaryRow[]>([]);
  const [typed, setTyped] = useState("");
  const [f, setF] = useState({ to: 0, amount: "", category: "", reason: "", document: "" });
  const [ask, setAsk] = useState<string | null>(null);
  useEffect(() => {
    if (kind !== "bonus") return;
    let live = true;
    const t = setTimeout(() => api<{ people: SalaryRow[] }>(`/api/treasury/payroll?q=${encodeURIComponent(typed.trim())}`).then((r) => { if (live) setPeople(r.people); }, () => {}), 300);
    return () => { live = false; clearTimeout(t); };
  }, [kind, typed]);
  const amount = Number(f.amount) || 0;
  const rule = fundRules(amount);
  const max = kind === "fund" ? FUND_TRANSFER_MAX : BONUS_MAX;
  const list = kind === "fund" ? data.staff.filter((s) => s.id !== data.myId) : people.filter((p) => p.id !== data.myId && p.roblox);
  const to = list.find((p) => p.id === f.to);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const second = kind === "fund" && rule.approval && !data.isOwner;
  return (
    <Card className="mx-auto max-w-2xl p-5">
      <Segmented label="ประเภทการโอน" value={kind} onChange={(k) => { setKind(k); setF({ ...f, to: 0, category: "" }); }} items={[["fund", "ให้บัญชีกองทุน 800+", Landmark], ["bonus", "เข้ากระเป๋าผู้เล่น", HandCoins]]} />
      <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); setAsk(crypto.randomUUID()); }}>
        {kind === "bonus" && <Label text="ค้นชื่อผู้รับ"><input className={cx(inputClass, "mt-1")} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="พิมพ์ชื่อ Roblox หรือ Discord" /></Label>}
        <Label text="ผู้รับ">
          <select className={cx(inputClass, "mt-1")} required value={f.to || ""} onChange={(e) => setF({ ...f, to: Number(e.target.value) })}>
            <option value="">เลือกผู้รับ</option>
            {list.map((p) => <option key={p.id} value={p.id}>{p.name}{p.frozen ? " (ถูกอายัด รับเงินไม่ได้)" : ""}</option>)}
          </select>
        </Label>
        {to?.frozen && <Notice tone="danger">คนรับเงินไม่ได้เพราะโดนอายัด</Notice>}
        <Label text="จำนวนเงิน (บาท)" hint={`ครั้งละไม่เกิน ${max.toLocaleString("en-US")} บัญชีกองทุนของคุณมี ${data.balance.toLocaleString("en-US")}`}>
          <input className={cx(inputClass, "mt-1 tabular-nums")} type="number" inputMode="numeric" min={1} max={Math.min(max, Math.max(1, data.balance))} step={1} required value={f.amount} onChange={set("amount")} />
        </Label>
        {amount > 0 && (
          <p className="rounded-2xl bg-white/[0.04] p-3 text-sm"><b>ความเข้มงวดขั้นที่ {rule.step}</b> · เหตุผลอย่างน้อย {rule.reason} ตัวอักษร{rule.document && " · เลขหนังสืออ้างอิง"}{second && " · ผู้อนุมัติคนที่สอง"}</p>
        )}
        <Label text="หมวดรายจ่าย"><select className={cx(inputClass, "mt-1")} required value={f.category} onChange={set("category")}><option value="">เลือกหมวด</option>{(kind === "fund" ? FUND_PURPOSES : BONUS_PURPOSES).map((c) => <option key={c}>{c}</option>)}</select></Label>
        <Label text="เหตุผล" hint={`${f.reason.trim().length} จากอย่างน้อย ${rule.reason} ตัวอักษร`}><textarea className={cx(inputClass, "mt-1 min-h-24")} required minLength={rule.reason} maxLength={400} value={f.reason} onChange={set("reason")} /></Label>
        {rule.document && <Label text="เลขที่หนังสืออ้างอิง" hint="ตั้งเลขของหน่วยเองได้ เช่น กบ 12/2569"><input className={cx(inputClass, "mt-1")} required minLength={3} maxLength={80} value={f.document} onChange={set("document")} /></Label>}
        <Button type="submit" variant="primary" className="w-full" icon={ArrowRight} disabled={!data.hasPin || !!to?.frozen}>ตรวจข้อมูลก่อนโอน</Button>
      </form>
      {ask && to && <Confirm title="ยืนยันการโอน" onClose={() => setAsk(null)} warn={second ? "ยอดนี้จะถูกกันไว้ และถึงผู้รับหลังผู้บังคับบัญชาอีกคนอนุมัติ" : undefined}
        rows={[["ผู้รับ", to.name], ["จำนวน", money(amount)], ["หมวด", f.category], ["เหตุผล", f.reason.trim()], ...(rule.document ? [["หนังสือ", f.document] as [string, string]] : []), ["เหลือหลังโอน", money(data.balance - amount)]]}
        submit={async (pin) => {
          const { receipts } = await api<{ receipts: Receipt[] }>("/api/treasury/pay", "POST", { requestId: ask, kind, to: [to.id], amount, category: f.category, reason: f.reason, document: rule.document ? f.document : "", pin });
          onReceipts(receipts);
        }}
        onDone={() => { setAsk(null); setF({ to: 0, amount: "", category: "", reason: "", document: "" }); reload(); }} />}
    </Card>
  );
}

function Approve({ data, reload }: Props) {
  const { toast, confirm } = useFeedback();
  async function decide(r: Receipt, ok: boolean) {
    const note = await confirm({ title: ok ? "อนุมัติการโอนนี้" : "ไม่อนุมัติ คืนเงินให้ผู้โอน", body: `${r.from} โอนให้ ${r.to} ${money(r.amount)}`, confirmLabel: ok ? "อนุมัติ" : "ไม่อนุมัติ", danger: !ok, inputLabel: "บันทึกของผู้ตรวจ (อย่างน้อย 10 ตัวอักษร)" });
    if (note === null) return;
    try {
      await api(`/api/treasury/entries/${r.id}/decide`, "POST", { ok, note });
      toast(ok ? "อนุมัติแล้ว เงินถึงผู้รับแล้ว" : "คืนเงินให้ผู้โอนแล้ว");
      await reload();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  if (!data.waiting.length) return <Empty><Stamp className="mx-auto mb-2 size-6" aria-hidden />ไม่มีคำขอรออนุมัติ ยอดตั้งแต่ 500,000 บาทจะมารอที่นี่</Empty>;
  return (
    <ul className="space-y-3">{data.waiting.map((r) => (
      <li key={r.id}><Card className="p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="font-semibold">{r.from} → {r.to}</h2><b className="font-mono text-lg tabular-nums text-gold">{money(r.amount)}</b></div>
        <p className="mt-1 text-xs text-mute">{r.receipt} · {time(r.createdAt)} · หนังสือ {r.document}</p>
        <p className="mt-3 text-sm">{r.category}: {r.reason}</p>
        {r.canDecide ? <div className="mt-4 flex gap-2"><Button variant="primary" icon={Check} onClick={() => decide(r, true)}>อนุมัติ</Button><Button variant="danger" icon={X} onClick={() => decide(r, false)}>ไม่อนุมัติ</Button></div>
          : <p className="mt-3 text-sm text-mute">ผู้โอนและผู้รับอนุมัติเองไม่ได้ รอผู้บังคับบัญชาอีกคน</p>}
      </Card></li>
    ))}</ul>
  );
}

function Book({ data, onReceipts }: Props) {
  const [only, setOnly] = useState<"all" | "mine">("all");
  const items = data.entries.filter((e) => only === "all" || e.fromId === data.myId || e.toId === data.myId);
  return (
    <>
      <Segmented label="กรองรายการ" value={only} onChange={setOnly} items={[["all", "ทุกคน"], ["mine", "ของฉัน"]]} />
      <p className="text-xs text-mute">60 รายการล่าสุด แตะเพื่อเปิดใบเสร็จ</p>
      {items.length ? <EntryList items={items} onOpen={(r) => onReceipts([r])} /> : <Empty>ยังไม่มีรายการ</Empty>}
    </>
  );
}

function Settings({ data, reload, onReceipts }: Props) {
  const { toast } = useFeedback();
  const [top, setTop] = useState({ mode: "add" as "add" | "cut", amount: "", reason: "" });
  const [weekly, setWeekly] = useState(String(data.treasury.weekly));
  const [payee, setPayee] = useState(data.treasury.payeeId ?? 0);
  const [rates, setRates] = useState(Object.fromEntries(data.rates.map((r) => [r.tier, String(r.amount)])) as Record<SalaryTier, string>);
  const [ask, setAsk] = useState<{ id: string; what: "top" | "set" } | null>(null);
  const amount = Number(top.amount) || 0;
  const signed = top.mode === "add" ? amount : -amount;
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card className="p-5">
        <h2 className="font-semibold">เติมกองทุนหลัก</h2>
        <p className="text-sm text-mute">ตอนนี้มี {money(data.treasury.balance)}</p>
        <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); setAsk({ id: crypto.randomUUID(), what: "top" }); }}>
          <Segmented label="เพิ่มหรือลด" value={top.mode} onChange={(mode) => setTop({ ...top, mode })} items={[["add", "เพิ่มเงิน"], ["cut", "ลดเงิน"]]} />
          <Label text="จำนวนเงิน (บาท)"><input className={cx(inputClass, "mt-1 tabular-nums")} type="number" inputMode="numeric" min={1} max={top.mode === "add" ? 1_000_000_000 : data.treasury.balance} step={1} required value={top.amount} onChange={(e) => setTop({ ...top, amount: e.target.value })} /></Label>
          <Label text="เหตุผล"><input className={cx(inputClass, "mt-1")} minLength={5} maxLength={300} required value={top.reason} onChange={(e) => setTop({ ...top, reason: e.target.value })} /></Label>
          <Button type="submit" variant="gold" disabled={!data.hasPin}>{top.mode === "add" ? "เติมกองทุน" : "ลดกองทุน"}</Button>
        </form>
      </Card>
      <Card className="p-5">
        <h2 className="font-semibold">งบและอัตราเงินเดือน</h2>
        <form className="mt-4 space-y-4" onSubmit={(e) => { e.preventDefault(); setAsk({ id: "", what: "set" }); }}>
          <Label text="วงเงินที่ส่งให้ผู้รับงบทุกสัปดาห์"><input className={cx(inputClass, "mt-1 tabular-nums")} type="number" inputMode="numeric" min={1000} max={1_000_000_000} step={1} required value={weekly} onChange={(e) => setWeekly(e.target.value)} /></Label>
          <Label text="ผู้รับงบ"><select className={cx(inputClass, "mt-1")} required value={payee || ""} onChange={(e) => setPayee(Number(e.target.value))}><option value="">เลือกผู้รับงบ</option>{data.staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Label>
          <fieldset className="grid gap-3 sm:grid-cols-2"><legend className="mb-1 text-sm text-mute">เงินเดือนฐานต่อสัปดาห์</legend>
            {data.rates.map((r) => <Label key={r.tier} text={TIER_NAME[r.tier]}><input className={cx(inputClass, "mt-1 tabular-nums")} type="number" inputMode="numeric" min={0} max={1_000_000} step={1} required value={rates[r.tier]} onChange={(e) => setRates({ ...rates, [r.tier]: e.target.value })} /></Label>)}
          </fieldset>
          <Button type="submit" variant="primary" disabled={!data.hasPin}>บันทึกการตั้งค่า</Button>
        </form>
      </Card>
      {ask?.what === "top" && <Confirm title={top.mode === "add" ? "เติมกองทุนหลัก" : "ลดกองทุนหลัก"} rows={[["จำนวน", money(amount)], ["คงเหลือใหม่", money(data.treasury.balance + signed)], ["เหตุผล", top.reason]]} onClose={() => setAsk(null)}
        submit={async (pin) => { const { receipts } = await api<{ receipts: Receipt[] }>("/api/treasury/topup", "POST", { requestId: ask.id, amount: signed, reason: top.reason, pin }); onReceipts(receipts); }}
        onDone={() => { setAsk(null); setTop({ mode: "add", amount: "", reason: "" }); reload(); }} />}
      {ask?.what === "set" && <Confirm title="เปลี่ยนการตั้งค่ากองทุน" rows={[["งบต่อสัปดาห์", money(Number(weekly))], ["ผู้รับงบ", data.staff.find((s) => s.id === payee)?.name ?? "-"], ...data.rates.filter((r) => r.amount !== Number(rates[r.tier])).map((r) => [TIER_NAME[r.tier], `${money(r.amount)} → ${money(Number(rates[r.tier]))}`] as [string, string])]} onClose={() => setAsk(null)}
        submit={(pin) => api("/api/treasury/settings", "POST", { weekly: Number(weekly), payeeId: payee, rates: Object.fromEntries(Object.entries(rates).map(([k, v]) => [k, Number(v)])), pin })}
        onDone={() => { setAsk(null); toast("บันทึกแล้ว"); reload(); }} />}
    </div>
  );
}

// ---------- ตรวจการเงิน ----------
type Alert = MoneyAlert & { canDecide: boolean };
export function MoneyWatchPage() {
  const { toast, confirm } = useFeedback();
  const [items, setItems] = useState<Alert[] | null>(null);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"open" | "all">("open");
  const load = useCallback(() => api<{ alerts: Alert[] }>("/api/moneywatch").then((r) => { setItems(r.alerts); setError(""); }, (e: Error) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  async function decide(a: Alert, clear: boolean) {
    const note = await confirm({ title: clear ? (a.froze && a.frozen ? "ปิดเรื่องและถอนอายัด" : "ปิดเรื่อง") : "คงคำสั่ง", body: `${a.name}: ${a.detail}`, confirmLabel: clear ? "ปิดเรื่อง" : "คงคำสั่ง", danger: !clear, inputLabel: "เหตุผลที่ตัดสิน (อย่างน้อย 10 ตัวอักษร)" });
    if (note === null) return;
    try {
      await api(`/api/moneywatch/${a.id}/decide`, "POST", { clear, note });
      toast("บันทึกคำตัดสินแล้ว");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  if (!items) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={5} />;
  const shown = items.filter((a) => tab === "all" || a.status === "open" || a.status === "explained");
  return (
    <div className="space-y-4">
      <p className="text-sm text-mute">ระบบดูทุกการโอนในแมพและกองทุนทันทีที่เกิดรายการ เตือนครบ 3 ครั้งใน 7 วันจะอายัด อ่านคำชี้แจงแล้วตัดสินพร้อมเหตุผล</p>
      <Segmented label="สถานะ" value={tab} onChange={setTab} items={[["open", `รอตัดสิน (${items.filter((a) => a.status === "open" || a.status === "explained").length})`], ["all", "ทั้งหมด"]]} />
      {!shown.length ? <Empty>ไม่มีเรื่องรอตัดสิน</Empty> : <ul className="space-y-3">{shown.map((a) => {
        const [label, tone] = ALERT_STATUS[a.status];
        return (
          <li key={a.id}><Card className="p-5">
            <div className="flex flex-wrap items-center gap-2"><h2 className="font-semibold">{a.name}</h2>{a.froze && <Badge tone={a.frozen ? "danger" : "neutral"}>{a.frozen ? "อายัดอยู่" : "ถอนอายัดแล้ว"}</Badge>}<Badge tone={tone}>{label}</Badge></div>
            <p className="mt-2 text-sm">{a.rule}: {a.detail}</p>
            <p className="text-xs text-mute">{time(a.createdAt)}</p>
            <p className="mt-3 rounded-2xl bg-white/[0.04] p-3 text-sm">{a.explanation || <span className="text-mute">ยังไม่มีคำชี้แจง</span>}</p>
            {a.note && <p className="mt-2 text-sm text-mute">{a.decider}: {a.note}</p>}
            {a.status !== "cleared" && (a.canDecide
              ? <div className="mt-4 flex flex-wrap gap-2"><Button variant="primary" onClick={() => decide(a, true)}>{a.froze && a.frozen ? "ปิดเรื่องและถอนอายัด" : "ปิดเรื่อง"}</Button>{a.status !== "upheld" && <Button variant="danger" onClick={() => decide(a, false)}>คงคำสั่ง</Button>}</div>
              : <p className="mt-3 text-sm text-mute">ต้องให้คนที่ลำดับสูงกว่าตัดสิน</p>)}
          </Card></li>
        );
      })}</ul>}
    </div>
  );
}
