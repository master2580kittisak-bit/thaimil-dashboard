/** จับรางวัลประจำสัปดาห์: เลือกเลข 6 หลักฟรี ลุ้นเงินในเกม */
import { Dices, ExternalLink, Gift, History, ListChecks, Shuffle, Ticket, Trophy } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Notice, SectionTitle, SkeletonRows, useFeedback } from "./components";
import { play } from "./sound";

interface Data {
  drawsAt: string;
  closed: boolean;
  prizes: { tier: number; amount: number; winners: number }[];
  maxRights: number;
  stats: { entries: number; players: number };
  past: { id: number; drawsAt: string; entries: number; players: number; winners: { tier: number; amount: number; number: string; username: string }[] }[];
  suggest: string[];
  me: { username: string; rights: number; numbers: string[] } | null;
  channelUrl: string | null;
}

const baht = (n: number) => `฿${n.toLocaleString("en-US")}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("th-TH", { weekday: "long", day: "numeric", month: "long" });

function Countdown({ to, onEnd }: { to: string; onEnd: () => void }) {
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.floor((new Date(to).getTime() - now) / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const ended = left === 0;
  useEffect(() => {
    if (!ended) return;
    const t = setTimeout(onEnd, 3000);
    return () => clearTimeout(t);
  }, [ended, onEnd]);
  const parts = [["วัน", Math.floor(left / 86400)], ["ชม.", Math.floor(left / 3600) % 24], ["นาที", Math.floor(left / 60) % 60], ["วินาที", left % 60]] as const;
  return (
    <div className="flex gap-2" role="timer" aria-label="เวลาถึงการจับรางวัล">
      {parts.map(([label, v]) => (
        <div key={label} className="min-w-14 rounded-xl border border-gold/30 bg-obsidian/80 px-2 py-2 text-center">
          <div className="font-mono text-2xl font-bold tabular-nums text-gold">{String(v).padStart(2, "0")}</div>
          <div className="text-[11px] text-ink/75">{label}</div>
        </div>
      ))}
    </div>
  );
}

const Digits = ({ n, big }: { n: string; big?: boolean }) => (
  <span className="inline-flex gap-1" aria-label={n}>
    {n.split("").map((d, i) => (
      <span key={i} aria-hidden className={cx("grid place-items-center rounded-lg border border-gold/40 bg-obsidian font-mono font-bold text-gold", big ? "h-11 w-8 text-xl" : "h-7 w-5 text-sm")}>{d}</span>
    ))}
  </span>
);

export function PrizesPage({ onProfile, onBank }: { onProfile: () => void; onBank: () => void }) {
  const { toast } = useFeedback();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(
    () => api<Data>("/api/prizes").then((d) => { setData(d); setError(""); }, (e) => setError(e.message)),
    [],
  );
  useEffect(() => { load(); }, [load]);

  const enter = async (number?: string) => {
    setBusy(number ?? "random");
    try {
      const got = await api<{ number: string }>("/api/prizes/enter", "POST", number ? { number } : {});
      play("fanfare");
      toast(`ได้เลข ${got.number} แล้ว`);
      setTyped("");
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load();
    setBusy("");
  };

  if (!data) return error ? <Notice tone="danger">{error}</Notice> : <SkeletonRows rows={6} />;
  const { me } = data;
  const left = me ? Math.max(me.rights - me.numbers.length, 0) : 0;

  return (
    <div className="space-y-4">
      {error && <Notice tone="danger">{error}</Notice>}
      <section className="bank-card relative overflow-hidden rounded-3xl border border-gold/35 p-5 sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-5">
          <div>
            <Badge tone="ok" icon={Gift}>ฟรี ไม่ต้องจ่ายอะไรเลย</Badge>
            <h2 className="mt-3 text-2xl font-bold sm:text-3xl">ลุ้นเงินในเกมสูงสุด {baht(data.prizes[0]!.amount)}</h2>
            <p className="mt-1 text-sm text-ink/80">{day(data.drawsAt)} เวลา 20:00 น. · ผู้ร่วม {data.stats.players} คน {data.stats.entries} เลข</p>
          </div>
          <Countdown to={data.drawsAt} onEnd={load} />
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 text-base font-semibold"><Ticket className="size-5 text-gold" aria-hidden />เลขของฉัน</h2>
            {me && <Badge tone={left ? "ok" : "neutral"}>เหลือ {left} จาก {me.rights} สิทธิ์</Badge>}
          </div>
          {!me ? (
            <div className="text-sm text-mute">
              <p>ผูกบัญชี Roblox ก่อน ระบบจะได้เติมเงินให้ถูกคน</p>
              <Button variant="primary" className="mt-3" onClick={onProfile}>ไปหน้าโปรไฟล์</Button>
            </div>
          ) : (
            <>
              {me.numbers.length > 0 && <div className="mb-5 flex flex-wrap gap-3">{me.numbers.map((n) => <Digits key={n} n={n} big />)}</div>}
              {data.closed ? <Notice>งวดนี้ปิดรับแล้ว รอประกาศผลเวลา 20:00 น.</Notice> : left > 0 ? (
                <>
                  <p className="mb-2 text-sm text-mute">แตะเลขที่ชอบ</p>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {data.suggest.map((n) => (
                      <button key={n} type="button" disabled={!!busy} onClick={() => enter(n)}
                        className="min-h-12 rounded-xl border border-gold/30 bg-gold/8 font-mono text-lg font-bold tracking-[0.2em] text-gold transition hover:bg-gold hover:text-obsidian active:scale-[0.97] disabled:opacity-50">
                        {n}
                      </button>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button variant="primary" loading={busy === "random"} disabled={!!busy} onClick={() => enter()}><Dices className="size-4" aria-hidden />สุ่มให้เลย</Button>
                    <Button disabled={!!busy} onClick={load}><Shuffle className="size-4" aria-hidden />เปลี่ยนชุดเลข</Button>
                  </div>
                  <form className="mt-4 flex gap-2" onSubmit={(e) => { e.preventDefault(); enter(typed); }}>
                    <input className={cx(inputClass, "min-w-0 flex-1 font-mono tracking-[0.2em]")} aria-label="พิมพ์เลข 6 หลัก" placeholder="พิมพ์เลขเอง" inputMode="numeric" maxLength={6}
                      value={typed} onChange={(e) => setTyped(e.target.value.replace(/\D/g, ""))} />
                    <Button type="submit" disabled={typed.length !== 6 || !!busy}>เลือกเลขนี้</Button>
                  </form>
                </>
              ) : (
                <p className="text-sm text-mute">{me.rights < data.maxRights ? "ใช้สิทธิ์ครบแล้ว เข้าเล่นแมพพรุ่งนี้ได้เพิ่มอีก 1 สิทธิ์" : "ใช้สิทธิ์ครบของงวดนี้แล้ว รอลุ้นผลได้เลย"}</p>
              )}
            </>
          )}
        </Card>

        <div className="space-y-4">
          <Card className="p-5">
            <h2 className="mb-3 flex items-center gap-2 text-base font-semibold"><Trophy className="size-5 text-gold" aria-hidden />รางวัลเงินในเกม</h2>
            <ul className="space-y-2 text-sm">
              {data.prizes.map((p) => (
                <li key={p.tier} className="flex items-center gap-3">
                  <span className={cx("grid size-8 place-items-center rounded-lg font-bold", p.tier === 1 ? "bg-gold text-obsidian" : "bg-white/[0.07] text-gold")}>{p.tier}</span>
                  <span className="flex-1 font-mono text-base font-semibold">{baht(p.amount)}</span>
                  <span className="text-xs text-mute">{p.winners} คน</span>
                </li>
              ))}
            </ul>
          </Card>
          <Card className="p-5 text-sm">
            <h2 className="mb-2 flex items-center gap-2 text-base font-semibold"><ListChecks className="size-5 text-sky-tac" aria-hidden />กติกา</h2>
            <ul className="list-disc space-y-1 pl-5 text-mute">
              <li>ทุกคนได้ 1 สิทธิ์ เข้าเล่นแมพวันละครั้งได้เพิ่ม 1 สูงสุด {data.maxRights}</li>
              <li>สุ่มจากเลขที่มีคนเลือก คนหนึ่งได้ไม่เกิน 1 รางวัล</li>
              <li>เงินเข้ากระเป๋าในเกมเอง ถ้าออฟไลน์จะเข้าตอนเข้าเกม</li>
              <li>ไม่มีการซื้อขายสิทธิ์ทุกรูปแบบ</li>
            </ul>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button data-sound="nav" onClick={onBank}>ดูยอดเงินของฉัน</Button>
              {data.channelUrl && <a className="inline-flex min-h-11 items-center gap-1.5 px-2 text-sm text-sky-tac hover:underline" href={data.channelUrl} target="_blank" rel="noreferrer">เล่นใน Discord <ExternalLink className="size-3.5" aria-hidden /></a>}
            </div>
          </Card>
        </div>
      </div>

      <SectionTitle icon={History}>ผลที่ผ่านมา</SectionTitle>
      {!data.past.length ? <Empty>ยังไม่มีผล งวดแรกจับ{day(data.drawsAt)}</Empty> : (
        <div className="grid gap-3 lg:grid-cols-2">
          {data.past.map((r) => (
            <Card key={r.id} className="p-4">
              <div className="mb-3 flex justify-between gap-2 text-sm"><b>{day(r.drawsAt)}</b><span className="text-xs text-mute">{r.players} คน {r.entries} เลข</span></div>
              <ul className="space-y-2 text-sm">
                {r.winners.map((w) => (
                  <li key={w.number} className="flex items-center gap-2">
                    <span className="w-4 font-bold text-gold">{w.tier}</span><Digits n={w.number} />
                    <span className="min-w-0 flex-1 truncate">{w.username}</span><span className="font-mono text-emerald-tac">{baht(w.amount)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
