/** หลังบ้านบัตรและธนาคาร (800+): อายัด ถอนอายัด เปิดเลขบัตร และคำร้องเรื่องรหัส 6 หลัก */
import { Check, FileText, Inbox, KeyRound, Landmark, LockKeyhole, LockKeyholeOpen, Search, ShieldCheck, Snowflake, UserRound, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { PinRequest, RequestStatus } from "../../src/server/services/cardDesk";
import { PIN_ACCESS_REASONS } from "../../src/server/services/levels";
import { api } from "./api";
import { PinInput } from "./CardPin";
import { Badge, Button, Card, cx, Drawer, Empty, inputClass, Modal, Notice, Segmented, SkeletonRows, useFeedback, type Tone } from "./components";
import { CARD_STATUS, CARD_TONE, IdCard, KIND_NAME, photoOf, type CardView } from "./IdCardFace";
import { time } from "./shared";

interface Row { id: number; name: string; roblox: string | null; rank: string | null; cards: number; cardFrozen: boolean; bankFrozen: boolean }
interface Detail {
  user: { id: number; name: string; robloxId: string | null; roblox: string | null; status: string; rank: string | null; inDiscord: boolean };
  cards: CardView[];
  hasPin: boolean;
  bank: { money?: number | null; waiting?: number; unavailable: boolean; frozen: { reason: string; at: string } | null } | null;
  history: { id: string; kind: "out" | "in" | "prize" | "salary"; who: string; amount: number; at: string; done: boolean }[];
}
interface Requests { items: PinRequest[]; isOwner: boolean; me: number }

const STATUS: Record<RequestStatus, [string, Tone]> = {
  review: ["รอผู้รับรอง", "warn"], owner: ["รอเจ้าของอนุมัติ", "warn"], approved: ["อนุมัติแล้ว รอรับ", "ok"], done: ["เสร็จแล้ว", "ok"],
  rejected: ["ไม่ผ่าน", "danger"], cancelled: ["ยกเลิก", "neutral"], expired: ["หมดเวลา", "neutral"],
};

export function CardDeskPage({ isOwner }: { isOwner: boolean }) {
  const [tab, setTab] = useState<"people" | "requests">("people");
  const [requests, setRequests] = useState<Requests | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => api<Requests>("/api/carddesk/requests").then((r) => { setRequests(r); setError(""); }, (e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);
  const todo = requests?.items.filter((r) => needsMe(r, requests)).length ?? 0;
  return (
    <>
      <Segmented label="หลังบ้านบัตร" value={tab} onChange={setTab} items={[["people", "ค้นหาคน", UserRound], ["requests", todo ? `คำร้อง (รอคุณ ${todo})` : "คำร้องเรื่องรหัส", Inbox]]} />
      <div className="mt-5">
        {tab === "people" ? <People isOwner={isOwner} onFiled={() => { load(); setTab("requests"); }} />
          : error ? <Notice tone="danger">{error}</Notice> : !requests ? <SkeletonRows rows={4} /> : <RequestList data={requests} reload={load} />}
      </div>
    </>
  );
}

const needsMe = (r: PinRequest, d: Requests) =>
  (r.status === "review" && r.requesterId !== d.me && r.targetId !== d.me) || (r.status === "owner" && d.isOwner) || (r.status === "approved" && r.kind === "access" && r.requesterId === d.me);

function People({ isOwner, onFiled }: { isOwner: boolean; onFiled: () => void }) {
  const [typed, setTyped] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let live = true;
    const t = setTimeout(() => api<Row[]>(`/api/carddesk?q=${encodeURIComponent(typed.trim())}`).then(
      (r) => { if (live) { setRows(r); setError(""); } }, (e) => { if (live) setError(e.message); }), typed ? 350 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [typed, version]);
  return (
    <>
      <label className="relative block">
        <span className="sr-only">ค้นหาคน</span>
        <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-gold" aria-hidden />
        <input className={cx(inputClass, "!pl-12 !text-base")} placeholder="ชื่อบนบัตร ชื่อ Discord ชื่อ Roblox หรือเลขบัตร 13 หลัก" maxLength={60} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
      </label>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="mt-4">
        {!rows ? !error && <SkeletonRows rows={5} /> : !rows.length ? <Empty>ไม่พบคนที่ตรงกับคำค้น</Empty> : (
          <ul className="grid gap-2 lg:grid-cols-2">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpen(r.id)} className="flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-panel px-4 py-3 text-left transition hover:border-gold/60 hover:bg-raised">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{r.roblox ?? r.name}</span>
                    <span className="block truncate text-sm text-mute">{r.name} · {r.rank ?? "ยังไม่มียศ"} · บัตร {r.cards} ใบ</span>
                  </span>
                  {r.cardFrozen && <Badge tone="danger" icon={Snowflake}>อายัดบัตร</Badge>}
                  {r.bankFrozen && <Badge tone="danger" icon={Landmark}>อายัดเงิน</Badge>}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {open !== null && <Person id={open} isOwner={isOwner} onClose={() => { setOpen(null); setVersion((v) => v + 1); }} onFiled={() => { setOpen(null); onFiled(); }} />}
    </>
  );
}

function Person({ id, isOwner, onClose, onFiled }: { id: number; isOwner: boolean; onClose: () => void; onFiled: () => void }) {
  const { toast, confirm } = useFeedback();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [numbers, setNumbers] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState("");
  const [asking, setAsking] = useState(false);
  const load = useCallback(() => api<Detail>(`/api/carddesk/members/${id}`).then((r) => { setD(r); setError(""); }, (e) => setError(e.message)), [id]);
  useEffect(() => { load(); }, [load]);
  // เลขที่เปิดไว้ปิดเองใน 30 วินาที
  useEffect(() => {
    if (!Object.keys(numbers).length) return;
    const t = setTimeout(() => setNumbers({}), 30_000);
    return () => clearTimeout(t);
  }, [numbers]);
  async function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    try {
      await action();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy("");
  }
  const freeze = async (path: string, what: string, frozen: boolean) => {
    const reason = await confirm(frozen
      ? { title: `ถอนอายัด${what}`, body: "กลับมาใช้งานได้ทันที และแจ้งเจ้าตัวให้เอง", confirmLabel: "ถอนอายัด" }
      : { title: `อายัด${what}`, body: "ใช้งานไม่ได้ทันที เจ้าตัวเห็นเหตุผลนี้บนเว็บและ Discord", confirmLabel: "อายัด", danger: true, inputLabel: "เหตุผล (อย่างน้อย 3 ตัวอักษร)" });
    if (reason === null) return;
    if (!frozen && reason.length < 3) return toast("ใส่เหตุผลอย่างน้อย 3 ตัวอักษร", "error");
    await run(path, async () => {
      await api(`${path}/${frozen ? "unfreeze" : "freeze"}`, "POST", frozen ? undefined : { reason });
      toast(frozen ? "ถอนอายัดแล้ว" : "อายัดแล้ว");
      await load();
    });
  };
  const reset = async () => {
    if ((await confirm({ title: "ออกรหัสเริ่มต้นใหม่", body: "รหัสเดิมใช้ได้จนกว่าเจ้าตัวจะเข้าเว็บไปรับรหัสเริ่มต้น แล้วต้องตั้งรหัสใหม่เอง", confirmLabel: "ออกรหัส" })) === null) return;
    await run("reset", async () => {
      await api(`/api/carddesk/members/${id}/pin/reset`, "POST");
      toast("ออกรหัสให้แล้ว ระบบแจ้งเจ้าตัวให้เอง");
    });
  };
  return (
    <Drawer title={d ? (d.user.roblox ?? d.user.name) : "กำลังโหลด"} onClose={onClose}>
      <div className="space-y-6 p-5">
        {error && <Notice tone="danger">{error}</Notice>}
        {!d ? !error && <SkeletonRows rows={5} /> : (
          <>
            <p className="text-sm text-mute">{d.user.name} · {d.user.rank ?? "ยังไม่มียศ"} · {d.user.inDiscord ? "ผูก Discord แล้ว" : "ยังไม่ผูก Discord"}</p>

            <section>
              <h3 className="mb-2 flex items-center gap-2 font-semibold"><Landmark className="size-5 text-gold" aria-hidden />บัญชีธนาคาร</h3>
              {!d.bank ? <p className="text-sm text-mute">ยังไม่ผูก Roblox จึงไม่มีบัญชี</p> : (
                <Card className="p-4">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-display text-2xl font-bold tabular-nums text-gold">{d.bank.money == null ? "ยังอ่านยอดไม่ได้" : `฿${d.bank.money.toLocaleString("en-US")}`}</p>
                      {!!d.bank.waiting && <p className="text-sm text-mute">รอเข้า ฿{d.bank.waiting.toLocaleString("en-US")}</p>}
                    </div>
                    <Button variant={d.bank.frozen ? "primary" : "danger"} icon={d.bank.frozen ? LockKeyholeOpen : Snowflake} disabled={!!busy} loading={busy.endsWith("/bank")} onClick={() => freeze(`/api/carddesk/members/${id}/bank`, "เงินธนาคาร", !!d.bank!.frozen)}>{d.bank.frozen ? "ถอนอายัดเงิน" : "อายัดเงิน"}</Button>
                  </div>
                  {d.bank.frozen && <Notice tone="danger">อายัดเมื่อ {time(d.bank.frozen.at)}: {d.bank.frozen.reason}</Notice>}
                  <p className="mt-3 text-xs text-mute">อายัดแล้วโอนออกไม่ได้ และเงินที่รอเข้าถูกพักไว้ เงินสดที่อยู่ในตัวละครแล้วยังใช้ซื้อของในแมพได้</p>
                </Card>
              )}
              {!!d.history.length && (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer py-2 text-mute hover:text-ink">รายการล่าสุด {d.history.length} รายการ</summary>
                  <ul className="divide-y divide-white/8">
                    {d.history.map((h) => (
                      <li key={h.id} className="flex items-center gap-3 py-2">
                        <span className="min-w-0 flex-1"><span className="block truncate">{h.kind === "out" ? "โอนให้" : h.kind === "in" ? "รับจาก" : ""} {h.who}</span><span className="text-xs text-mute">{time(h.at)}{!h.done && " · รอเข้า"}</span></span>
                        <span className={cx("font-mono tabular-nums", h.kind === "out" ? "text-danger" : "text-emerald-tac")}>{h.kind === "out" ? "-" : "+"}{h.amount.toLocaleString("en-US")}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </section>

            {!d.cards.length && <p className="text-sm text-mute">ยังไม่ได้ทำบัตร</p>}
            {d.cards.map((c) => (
              <section key={c.id}>
                <div className="mb-3 flex items-center justify-between gap-2"><h3 className="font-semibold">{KIND_NAME[c.kind]}</h3><Badge tone={CARD_TONE[c.status]}>{CARD_STATUS[c.status]}</Badge></div>
                <IdCard card={c} photo={photoOf(c)} number={numbers[c.id]} />
                {c.freezeNote && <Notice tone="danger">เหตุผลที่อายัด: {c.freezeNote}</Notice>}
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button icon={LockKeyhole} disabled={!!busy || !!numbers[c.id]} loading={busy === `n${c.id}`} onClick={() => run(`n${c.id}`, async () => { const r = await api<{ number: string }>(`/api/carddesk/cards/${c.id}/number`, "POST"); setNumbers((x) => ({ ...x, [c.id]: r.number })); })}>เปิดเลขบัตร</Button>
                  <Button variant={c.status === "frozen" ? "primary" : "danger"} icon={c.status === "frozen" ? LockKeyholeOpen : Snowflake} disabled={!!busy} onClick={() => freeze(`/api/carddesk/cards/${c.id}`, "บัตร", c.status === "frozen")}>{c.status === "frozen" ? "ถอนอายัดบัตร" : "อายัดบัตร"}</Button>
                </div>
              </section>
            ))}

            {d.hasPin && (
              <section>
                <h3 className="mb-1 flex items-center gap-2 font-semibold"><KeyRound className="size-5 text-gold" aria-hidden />รหัส 6 หลัก</h3>
                <p className="text-sm text-mute">ไม่มีใครเปิดดูรหัสเดิมได้ คำร้องที่อนุมัติแล้วจะได้รหัสชั่วคราว 30 นาทีแทน</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button icon={FileText} disabled={!!busy} onClick={() => setAsking(true)}>{isOwner ? "ขอรหัสชั่วคราว" : "ยื่นคำร้องขอรหัส"}</Button>
                  {isOwner && <Button icon={KeyRound} loading={busy === "reset"} disabled={!!busy} onClick={reset}>ออกรหัสเริ่มต้นใหม่</Button>}
                </div>
              </section>
            )}
          </>
        )}
      </div>
      {asking && <AskPin id={id} isOwner={isOwner} onClose={() => setAsking(false)} onDone={onFiled} />}
    </Drawer>
  );
}

function AskPin({ id, isOwner, onClose, onDone }: { id: number; isOwner: boolean; onClose: () => void; onDone: () => void }) {
  const { toast } = useFeedback();
  const [f, setF] = useState({ category: PIN_ACCESS_REASONS[0] as string, reason: "" });
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="คำร้องขอรหัสเปิดบัตร" onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        try {
          await api(`/api/carddesk/members/${id}/pin/request`, "POST", f);
          toast(isOwner ? "อนุมัติให้ทันที กดรับรหัสได้เลย" : "ส่งคำร้องแล้ว รอผู้รับรอง");
          onDone();
        } catch (err) {
          toast((err as Error).message, "error");
          setBusy(false);
        }
      }}>
        {!isOwner && <p className="text-sm text-mute">ผ่าน 4 ขั้น: คุณยื่น, 800+ อีกคนรับรอง, เจ้าของอนุมัติ, คุณยืนยันด้วยรหัสของตัวเองตอนรับ</p>}
        <label className="block text-sm">เรื่อง<select className={cx(inputClass, "mt-1")} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{PIN_ACCESS_REASONS.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="block text-sm">เหตุผลโดยละเอียด (อย่างน้อย 20 ตัวอักษร)<textarea required minLength={20} maxLength={500} rows={4} className={cx(inputClass, "mt-1")} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></label>
        <Button type="submit" variant="primary" className="w-full" loading={busy}>ส่งคำร้อง</Button>
      </form>
    </Modal>
  );
}

function RequestList({ data, reload }: { data: Requests; reload: () => Promise<void> }) {
  const { toast, confirm } = useFeedback();
  const [busy, setBusy] = useState(0);
  const [opening, setOpening] = useState<PinRequest | null>(null);
  const act = async (r: PinRequest, path: string, body?: unknown, done = "บันทึกแล้ว") => {
    setBusy(r.id);
    try {
      await api(`/api/carddesk/requests/${r.id}/${path}`, "POST", body);
      toast(done);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await reload();
    setBusy(0);
  };
  const decide = async (r: PinRequest, ok: boolean) => {
    const note = await confirm({
      title: ok ? "อนุมัติคำร้อง" : "ไม่อนุมัติคำร้อง",
      body: r.kind === "reset" ? (ok ? `${r.target} จะเข้าเว็บไปรับรหัสเริ่มต้นเอง` : `${r.target} จะเห็นเหตุผลนี้`) : ok ? `${r.requester} จะได้รหัสชั่วคราวเปิดเลขบัตรของ ${r.target}` : `${r.requester} จะเห็นเหตุผลนี้`,
      confirmLabel: ok ? "อนุมัติ" : "ไม่อนุมัติ", danger: !ok, inputLabel: ok ? "ข้อความถึงผู้ยื่น (ไม่ใส่ก็ได้)" : "เหตุผล",
    });
    if (note !== null) await act(r, "decide", { ok, note }, ok ? "อนุมัติแล้ว" : "ไม่อนุมัติแล้ว");
  };
  if (!data.items.length) return <Empty>ยังไม่มีคำร้อง</Empty>;
  return (
    <>
      <ul className="space-y-3">
        {data.items.map((r) => {
          const mine = r.requesterId === data.me, waiting = r.status === "review" || r.status === "owner";
          return (
            <li key={r.id}>
              <Card className={cx("p-4 sm:p-5", needsMe(r, data) && "!border-gold/50")}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-semibold">{r.kind === "reset" ? `${r.target} ลืมรหัส` : `${r.requester} ขอรหัสเปิดบัตรของ ${r.target}`}</h3>
                    <p className="text-sm text-mute">{r.category} · {time(r.createdAt)}</p>
                  </div>
                  <Badge tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge>
                </div>
                <p className="mt-3 whitespace-pre-wrap break-words text-sm">{r.reason}</p>
                {r.matched !== null && <p className={cx("mt-2 text-sm font-semibold", r.matched ? "text-emerald-tac" : "text-danger")}>วันเกิดบนบัตรที่กรอกมา{r.matched ? "ตรง" : "ไม่ตรง ถามให้แน่ใจก่อนอนุมัติ"}</p>}
                {(r.endorser || r.decider || r.note) && <p className="mt-2 text-sm text-mute">{[r.endorser && `รับรองโดย ${r.endorser}`, r.decider && `ตัดสินโดย ${r.decider}`, r.note && `หมายเหตุ: ${r.note}`].filter(Boolean).join(" · ")}</p>}
                <div className="mt-3 flex flex-wrap gap-2 empty:hidden">
                  {r.status === "review" && !mine && r.targetId !== data.me && !data.isOwner && <Button variant="primary" icon={ShieldCheck} loading={busy === r.id} onClick={() => act(r, "endorse", undefined, "รับรองแล้ว ส่งต่อให้เจ้าของ")}>รับรองคำร้อง</Button>}
                  {waiting && data.isOwner && <Button variant="primary" icon={Check} loading={busy === r.id} onClick={() => decide(r, true)}>อนุมัติ</Button>}
                  {waiting && (data.isOwner || (r.status === "review" && !mine)) && <Button variant="danger" icon={X} disabled={busy === r.id} onClick={() => decide(r, false)}>ไม่อนุมัติ</Button>}
                  {r.status === "approved" && r.kind === "access" && mine && <Button variant="primary" icon={KeyRound} onClick={() => setOpening(r)}>รับรหัสชั่วคราว</Button>}
                  {mine && r.kind === "access" && (waiting || r.status === "approved") && <Button variant="ghost" disabled={busy === r.id} onClick={() => act(r, "cancel", undefined, "ยกเลิกคำร้องแล้ว")}>ยกเลิกคำร้อง</Button>}
                </div>
              </Card>
            </li>
          );
        })}
      </ul>
      {opening && <OpenCode r={opening} isOwner={data.isOwner} onClose={() => { setOpening(null); reload(); }} />}
    </>
  );
}

function OpenCode({ r, isOwner, onClose }: { r: PinRequest; isOwner: boolean; onClose: () => void }) {
  const { toast } = useFeedback();
  const [pin, setPin] = useState("");
  const [got, setGot] = useState<{ code: string; expiresAt: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function open(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      setGot(await api(`/api/carddesk/requests/${r.id}/open`, "POST", { pin }));
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setPin("");
    setBusy(false);
  }
  return (
    <Modal title={`รหัสชั่วคราวของ ${r.target}`} onClose={onClose}>
      {got ? (
        <div className="text-center">
          <p className="font-mono text-5xl font-bold tracking-[0.2em] text-gold">{got.code}</p>
          <p className="mt-3 text-sm text-mute">ใช้ได้ถึง {time(got.expiresAt)} เฉพาะบัญชีของคุณ แสดงครั้งเดียว ใช้ที่หน้าตรวจบัตรประจำตัว</p>
          <Button className="mt-5 w-full" onClick={onClose}>จดแล้ว ปิด</Button>
        </div>
      ) : (
        <form className="space-y-5" onSubmit={open}>
          <p className="text-sm text-mute">รับได้ครั้งเดียว ระบบบันทึกชื่อคุณและแจ้งเจ้าของบัตร</p>
          {!isOwner && <PinInput autoFocus label="รหัส 6 หลักของคุณเอง" value={pin} onChange={setPin} />}
          <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!isOwner && pin.length < 6}>รับรหัส</Button>
        </form>
      )}
    </Modal>
  );
}
