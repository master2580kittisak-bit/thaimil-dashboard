/** บัญชีเงินในเกม: ยอดเงิน เงินรอเข้า และรายการโอน (โอนได้จากในแมพ) */
import { ArrowDownLeft, ArrowUpRight, Banknote, Clock, Gift, Landmark, ReceiptText, RefreshCw, Smartphone, UserRound, Wallet, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { Badge, Button, Card, CountUp, cx, Empty, Notice, SectionTitle, SkeletonRows } from "./components";
import { time } from "./shared";

interface Movement { id: string; kind: "out" | "in" | "prize" | "salary"; who: string; amount: number; at: string; done: boolean }
interface Bank {
  account: { username: string; robloxId: string; unavailable: boolean; money?: number | null; rank?: string | null; team?: string | null; waiting?: number; frozen?: { reason: string; at: string } | null } | null;
  history: Movement[];
  /** แมพที่เปิดอยู่มีธนาคารแล้ว */
  live: boolean;
  limits: { min: number; max: number; daily: number };
}

const KIND: Record<Movement["kind"], { icon: LucideIcon; tone: string; text: (who: string) => string }> = {
  out: { icon: ArrowUpRight, tone: "text-danger bg-danger/12 border-danger/30", text: (w) => `โอนให้ ${w}` },
  in: { icon: ArrowDownLeft, tone: "text-emerald-tac bg-emerald-tac/12 border-emerald-tac/30", text: (w) => `รับโอนจาก ${w}` },
  salary: { icon: Banknote, tone: "text-gold bg-gold/12 border-gold/30", text: (w) => w },
  prize: { icon: Gift, tone: "text-gold bg-gold/12 border-gold/30", text: (w) => w },
};

const STEPS = [
  "เข้าแมพ แล้วกดปุ่มธนาคารบนวงล้อเข็มทิศ",
  "พิมพ์ชื่อผู้ใช้ของผู้รับ แล้วตรวจชื่อที่ระบบหาเจอ",
  "ใส่จำนวนแล้วกดยืนยัน ผู้รับอยู่คนละเซิร์ฟเวอร์หรือออฟไลน์ก็รับได้",
];

export function BankPage({ onProfile, onPrizes }: { onProfile: () => void; onPrizes: () => void }) {
  const [data, setData] = useState<Bank | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try {
      setData(await api<Bank>("/api/bank"));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    return () => clearInterval(t);
  }, [load]);

  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={6} />;
  const { account: a, history, limits } = data;
  if (!a)
    return (
      <Card className="p-6 text-center">
        <Landmark className="mx-auto size-10 text-gold" aria-hidden />
        <h2 className="mt-3 text-lg font-semibold">ผูกบัญชี Roblox ก่อน</h2>
        <p className="mx-auto mt-1 max-w-md text-sm text-mute">ผูกครั้งเดียว แล้วยอดเงินในเกมกับรายการโอนของคุณจะขึ้นที่หน้านี้</p>
        <Button variant="primary" className="mt-4" onClick={onProfile}>ไปหน้าโปรไฟล์</Button>
      </Card>
    );

  return (
    <div className="space-y-4">
      {error && <Notice tone="danger">{error}</Notice>}
      {a.frozen && <Notice tone="danger">บัญชีถูกอายัดเมื่อ {time(a.frozen.at)}: {a.frozen.reason} โอนเงินไม่ได้ และเงินที่รอเข้าถูกพักไว้ ติดต่อผู้บัญชาการสูงสุดหรือเจ้าของแมพ</Notice>}
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <section className="bank-card relative overflow-hidden rounded-3xl border border-gold/35 p-5 sm:p-7">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-sm text-ink/80">ยอดเงินในเกม</p>
              <p className="mt-1 break-all font-display text-4xl font-bold tabular-nums text-gold sm:text-5xl">
                {a.money == null ? "-" : <>฿<CountUp value={a.money} /></>}
              </p>
            </div>
            <Button loading={busy} onClick={load} aria-label="โหลดยอดล่าสุด"><RefreshCw className="size-4" aria-hidden /></Button>
          </div>
          {!!a.waiting && (
            <p className="mt-3 flex items-center gap-2 text-sm text-ink">
              <Clock className="size-4 text-gold" aria-hidden /> รอเข้ากระเป๋า ฿{a.waiting.toLocaleString("en-US")} จะเข้าเองเมื่ออยู่ในเกม
            </p>
          )}
          <div className="mt-8 flex flex-wrap items-end justify-between gap-3 text-sm">
            <div>
              <p className="flex items-center gap-1.5 font-semibold"><UserRound className="size-4" aria-hidden />{a.username}</p>
              <p className="text-xs text-ink/70">{[a.team, a.rank].filter(Boolean).join(" · ") || "ทหารสยาม | RTA"}</p>
            </div>
            <p className="font-mono text-xs tracking-widest text-ink/70">{a.robloxId.replace(/(\d{4})(?=\d)/g, "$1 ")}</p>
          </div>
        </section>
        <Card className="p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold"><Smartphone className="size-4 text-sky-tac" aria-hidden />โอนเงินในแมพ</h2>
          {!data.live && <div className="mb-3"><Notice>ปุ่มธนาคารจะขึ้นในแมพหลังอัปเดตแมพรอบถัดไป</Notice></div>}
          <ol className="space-y-2 text-sm">
            {STEPS.map((s, i) => (
              <li key={s} className="flex gap-2.5"><span className="grid size-6 shrink-0 place-items-center rounded-lg bg-white/[0.07] text-xs font-bold text-sky-tac">{i + 1}</span>{s}</li>
            ))}
          </ol>
          <p className="mt-3 text-xs text-mute">ครั้งละ {limits.min} ถึง {limits.max.toLocaleString("en-US")} บาท ไม่เกินวันละ {limits.daily.toLocaleString("en-US")} บาท ไม่มีค่าธรรมเนียม</p>
          <Button className="mt-4 w-full" data-sound="nav" onClick={onPrizes}><Gift className="size-4" aria-hidden />จับรางวัลประจำสัปดาห์ (ฟรี)</Button>
        </Card>
      </div>
      {a.unavailable && <Notice>ตอนนี้อ่านยอดจาก Roblox ไม่ได้ ลองกดโหลดใหม่อีกครั้ง รายการด้านล่างยังถูกต้อง</Notice>}
      {!a.unavailable && a.money === null && <Notice>ยังไม่มีข้อมูลในแมพ เข้าเล่นสักครั้งแล้วยอดจะขึ้นที่นี่</Notice>}

      <SectionTitle icon={ReceiptText} aside={<span className="text-xs text-mute">ยอดช้ากว่าในเกมได้ประมาณ 1 นาที</span>}>รายการล่าสุด</SectionTitle>
      {!history.length ? (
        <Empty><Wallet className="mx-auto mb-2 size-6" aria-hidden />ยังไม่มีรายการโอนหรือรางวัล</Empty>
      ) : (
        <ul className="space-y-2">
          {history.map((m) => {
            const k = KIND[m.kind];
            return (
              <li key={m.id} className="flex items-center gap-3 rounded-2xl border border-white/[0.06] bg-panel/70 px-4 py-3">
                <span className={cx("grid size-10 shrink-0 place-items-center rounded-xl border", k.tone)}><k.icon className="size-5" aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{k.text(m.who)}</span>
                  <span className="block text-xs text-mute">{time(m.at)}</span>
                </span>
                {!m.done && <Badge tone="warn">รอเข้า</Badge>}
                <span className={cx("shrink-0 font-mono text-sm font-semibold tabular-nums", m.kind === "out" ? "text-danger" : "text-emerald-tac")}>
                  {m.kind === "out" ? "-" : "+"}{m.amount.toLocaleString("en-US")}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
