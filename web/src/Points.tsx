/** คะแนนและยศ: ของฉัน, ตารางคะแนน, และโต๊ะครูฝึก */
import { Award, ChevronRight, ImagePlus, Medal, Minus, RefreshCw, Search, ShieldAlert, SlidersHorizontal, TrendingUp } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, ApiError, type Me } from "./api";
import { Badge, Button, Card, Chevrons, cx, Drawer, Empty, inputClass, Notice, SectionTitle, Skeleton, SkeletonRows, useFeedback } from "./components";
import { Avatar, Rank, time } from "./shared";

export interface Score {
  userId: number;
  name: string;
  discordId: string | null;
  avatar: string | null;
  rank: string | null;
  inGroup: boolean;
  points: number;
  conduct: number;
  next: { name: string; required: number } | null;
  promoteError: string | null;
}
interface Detail {
  score: Score;
  history: { id: number; amount: number; reason: string; createdAt: string; by: string | null; current: boolean }[] | null;
  conduct: { id: number; amount: number; reason: string; createdAt: string; by: string | null; revoked: boolean; thisMonth: boolean; hasImage: boolean }[] | null;
}
interface Desk {
  staff: boolean;
  editSteps: boolean;
  override: boolean;
  steps: { rankId: number; name: string; required: number; custom: boolean }[];
  zeroConduct: { userId: number; name: string; rank: string | null }[];
}
interface Promotion { promoted: string | null; error: string | null }

const conductColor = (v: number) => (v >= 80 ? "#84d27a" : v >= 50 ? "#f2a65a" : "#ff8577");

function Progress({ score, big }: { score: Score; big?: boolean }) {
  const percent = score.next ? Math.min(100, (score.points / score.next.required) * 100) : 0;
  return (
    <div className="min-w-0">
      <div className={cx("mb-1 flex justify-between gap-2", big ? "text-sm" : "text-xs")}>
        <span className="truncate text-mute">
          {score.next ? `ขั้นต่อไป: ${score.next.name}` : score.inGroup ? "ยศนี้เลื่อนโดยผู้บังคับบัญชา" : "ยังไม่พบยศในกลุ่ม Roblox"}
        </span>
        <span className="shrink-0 font-mono">{score.points}{score.next && `/${score.next.required}`}</span>
      </div>
      {big ? (
        score.next && <Chevrons value={score.points} max={score.next.required} label="คะแนนเลื่อนยศ" />
      ) : (
        <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
          <div className="bar-grow h-full rounded-full bg-sky-tac" style={{ width: `${percent}%` }} />
        </div>
      )}
    </div>
  );
}

function ScoreCard({ score }: { score: Score }) {
  return (
    <Card className="orbit overflow-hidden p-5">
      <div className="flex items-center gap-4">
        <Avatar m={score} className="size-14 text-xl" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-lg font-bold">{score.name}</div>
          <Rank name={score.rank} />
        </div>
        <div className="text-center">
          <div className="grid size-16 place-items-center rounded-full" style={{ background: `conic-gradient(${conductColor(score.conduct)} ${score.conduct * 3.6}deg, rgb(255 255 255 / 0.07) 0)` }}>
            <span className="grid size-12 place-items-center rounded-full bg-panel font-mono text-sm font-semibold" style={{ color: conductColor(score.conduct) }}>{score.conduct}</span>
          </div>
          <div className="mt-1 text-[11px] text-mute">ความประพฤติ</div>
        </div>
      </div>
      <div className="mt-4"><Progress score={score} big /></div>
      {score.conduct < 50 && <Notice tone="danger">ความประพฤติต่ำกว่า 50 ระบบหยุดเลื่อนยศอัตโนมัติจนกว่าจะรีเซ็ตต้นเดือน</Notice>}
      {score.promoteError && <Notice>เลื่อนยศอัตโนมัติยังไม่สำเร็จ: {score.promoteError}</Notice>}
    </Card>
  );
}

function History({ detail, override, onRevoke }: { detail: Detail; override?: boolean; onRevoke?: (id: number) => void }) {
  if (!detail.history || !detail.conduct) return <p className="mt-3 text-sm text-mute">รายละเอียดที่มาของคะแนนดูได้เฉพาะเจ้าตัวและครูฝึก</p>;
  return (
    <>
      <SectionTitle icon={TrendingUp}>ที่มาของคะแนน</SectionTitle>
      {!detail.history.length ? (
        <Empty>ยังไม่มีคะแนน</Empty>
      ) : (
        <Card className="divide-y divide-white/5">
          {detail.history.map((h) => (
            <div key={h.id} className={cx("flex gap-3 px-4 py-3 text-sm", !h.current && "opacity-50")}>
              <span className={cx("w-14 shrink-0 font-mono font-semibold", h.amount > 0 ? "text-emerald-tac" : "text-danger")}>{h.amount > 0 ? `+${h.amount}` : h.amount}</span>
              <span className="min-w-0 flex-1">
                <span className="block break-words">{h.reason}</span>
                <span className="text-xs text-mute">{h.by ?? "ระบบ"} · {time(h.createdAt)}{!h.current && " · ยศก่อนหน้า"}</span>
              </span>
            </div>
          ))}
        </Card>
      )}
      <SectionTitle icon={ShieldAlert}>การหักความประพฤติ</SectionTitle>
      {!detail.conduct.length ? (
        <Empty>ไม่มีประวัติถูกหักคะแนน</Empty>
      ) : (
        <Card className="divide-y divide-white/5">
          {detail.conduct.map((c) => (
            <div key={c.id} className={cx("flex gap-3 px-4 py-3 text-sm", (c.revoked || !c.thisMonth) && "opacity-50")}>
              {c.hasImage && <a href={`/api/conduct/entries/${c.id}/image`} target="_blank" rel="noreferrer" className="relative z-10 shrink-0" title="เปิดรูปหลักฐาน">
                <img src={`/api/conduct/entries/${c.id}/image`} alt="หลักฐาน" loading="lazy" className="size-14 rounded-xl object-cover" />
              </a>}
              <span className="min-w-0 flex-1">
                <span className="block"><b className="font-mono text-danger">-{c.amount}</b> <span className="break-words">{c.reason}</span></span>
                <span className="text-xs text-mute">{c.by ?? "ระบบ"} · {time(c.createdAt)}{c.revoked ? " · ยกเลิกแล้ว" : !c.thisMonth ? " · เดือนก่อน" : ""}</span>
              </span>
              {override && onRevoke && !c.revoked && c.thisMonth && <Button variant="ghost" className="relative z-10" onClick={() => onRevoke(c.id)}>ยกเลิก</Button>}
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

export function MyPoints() {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Detail>("/api/points/me").then(setDetail, (e) => setError(e.message));
  }, []);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!detail) return <Skeleton className="h-40" />;
  return (
    <>
      <ScoreCard score={detail.score} />
      <p className="mt-3 text-xs text-mute">ได้ยศใหม่แล้วเริ่มนับคะแนนใหม่ · ความประพฤติเต็ม 100 รีเซ็ตทุกต้นเดือน</p>
      <History detail={detail} />
    </>
  );
}

function useBoard() {
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState<Score[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(
    () => api<{ members: Score[] }>(`/api/points?q=${encodeURIComponent(search)}`).then((r) => setMembers(r.members), (e) => setError(e.message)),
    [search],
  );
  useEffect(() => {
    const timer = setTimeout(load, 250);
    return () => clearTimeout(timer);
  }, [load]);
  return { search, setSearch, members, error, load };
}

function MemberList({ board, onSelect }: { board: ReturnType<typeof useBoard>; onSelect: (id: number) => void }) {
  return (
    <>
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-mute" aria-hidden />
        <input type="search" className={cx(inputClass, "pl-9")} aria-label="ค้นหาชื่อ" placeholder="ค้นหาชื่อ" value={board.search} onChange={(e) => board.setSearch(e.target.value)} />
      </label>
      {board.error && <Notice tone="danger">{board.error}</Notice>}
      <div className="mt-4">
        {!board.members ? (
          !board.error && <SkeletonRows />
        ) : !board.members.length ? (
          <Empty>ไม่พบสมาชิก</Empty>
        ) : (
          <Card className="overflow-hidden">
            <ul className="divide-y divide-white/5">
              {board.members.map((m) => (
                <li key={m.userId}>
                  <button type="button" data-member onClick={() => onSelect(m.userId)} className="relative z-10 grid w-full items-center gap-x-4 gap-y-2 px-4 py-3.5 text-left transition hover:bg-sky-tac/[0.07] md:grid-cols-[1.4fr_1.6fr_auto_1rem]">
                    <span className="flex min-w-0 items-center gap-3">
                      <Avatar m={m} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{m.name}</span>
                        <Rank name={m.rank} />
                      </span>
                    </span>
                    <Progress score={m} />
                    <span className="font-mono text-xs" style={{ color: conductColor(m.conduct) }}>ประพฤติ {m.conduct}</span>
                    <ChevronRight className="hidden size-4 text-mute md:block" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}

export function Scoreboard() {
  const board = useBoard();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const open = (userId: number) => api<Detail>(`/api/points/${userId}`).then(setDetail, (e) => setError(e.message));
  return (
    <>
      {error && <Notice tone="danger">{error}</Notice>}
      <MemberList board={board} onSelect={open} />
      {detail && (
        <Drawer title="คะแนนกำลังพล" onClose={() => setDetail(null)}>
          <div className="p-5">
            <ScoreCard score={detail.score} />
            <History detail={detail} />
          </div>
        </Drawer>
      )}
    </>
  );
}

function TrainerMember({ userId, desk, me, onClose, onChanged }: { userId: number; desk: Desk; me: Me; onClose: () => void; onChanged: () => void }) {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const { toast, confirm } = useFeedback();
  const load = useCallback(() => api<Detail>(`/api/points/${userId}`).then(setDetail, (e) => setError(e.message)), [userId]);
  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<string>) {
    setBusy(true);
    try {
      toast(await action());
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load();
    onChanged();
    setBusy(false);
  }
  const promoted = (base: string, p: Promotion) => {
    if (p.error && !p.promoted) throw new Error(`${base} แต่เลื่อนยศไม่สำเร็จ: ${p.error}`);
    return p.promoted ? `${base} และเลื่อนเป็น ${p.promoted} แล้ว` : base;
  };

  async function award(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const amount = Number(data.get("amount"));
    const reason = String(data.get("reason"));
    if ((await confirm({ title: "ให้คะแนน", body: `ให้ ${amount} คะแนนแก่ ${detail!.score.name}?` })) === null) return;
    await run(async () => {
      const result = await api<Promotion>(`/api/points/${userId}`, "POST", { amount, reason });
      form.reset();
      return promoted("บันทึกคะแนนแล้ว", result);
    });
  }

  async function deduct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const amount = Number(data.get("amount"));
    const reason = String(data.get("reason"));
    if (!file) return toast("แนบรูปหลักฐานก่อน", "error");
    if ((await confirm({ title: "หักคะแนนความประพฤติ", body: `หัก ${amount} คะแนนจาก ${detail!.score.name}?`, danger: true, confirmLabel: "หักคะแนน" })) === null) return;
    await run(async () => {
      const res = await fetch(`/api/conduct/${userId}?amount=${amount}&reason=${encodeURIComponent(reason)}`, { method: "POST", headers: { "content-type": file.type }, body: file });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new ApiError(res.status, body.error ?? `ผิดพลาด (${res.status})`);
      form.reset();
      setFile(null);
      return body.notified ? "หักคะแนนและแจ้งใน Discord แล้ว" : "หักคะแนนแล้ว (ยังส่งแจ้งเตือนเข้า Discord ไม่ได้)";
    });
  }

  const self = userId === me.user.id;
  return (
    <Drawer title="จัดการคะแนน" onClose={onClose}>
      <div className="p-5">
        {error && <Notice tone="danger">{error}</Notice>}
        {!detail ? (
          !error && <Skeleton className="h-40" />
        ) : (
          <>
            <ScoreCard score={detail.score} />
            {desk.staff && !self && (
              <>
                <SectionTitle icon={Award}>ให้คะแนน</SectionTitle>
                <form onSubmit={award} className="space-y-2">
                  <input name="amount" type="number" required min={desk.override ? -500 : 1} max={500} className={inputClass} placeholder="จำนวนคะแนน (ครั้งละไม่เกิน 500)" aria-label="จำนวนคะแนน" />
                  <input name="reason" required minLength={3} maxLength={300} className={inputClass} placeholder="เหตุผลที่ให้คะแนน" aria-label="เหตุผลที่ให้คะแนน" />
                  <Button type="submit" variant="primary" icon={Award} loading={busy} className="w-full">ให้คะแนน</Button>
                </form>
                <SectionTitle icon={Minus}>หักความประพฤติ</SectionTitle>
                <form onSubmit={deduct} className="space-y-2">
                  <input name="amount" type="number" required min={1} max={100} className={inputClass} placeholder="หักกี่คะแนน" aria-label="หักกี่คะแนน" />
                  <input name="reason" required minLength={3} maxLength={300} className={inputClass} placeholder="ทำผิดเรื่องอะไร" aria-label="เหตุผลที่หัก" />
                  <label className="flex min-h-11 items-center gap-2 rounded-xl border border-dashed border-white/15 px-3.5 text-sm text-mute">
                    <ImagePlus className="size-4 shrink-0" aria-hidden />
                    <span className="min-w-0 truncate">{file?.name ?? "แนบรูปหลักฐาน (จำเป็น)"}</span>
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
                  </label>
                  <Button type="submit" variant="danger" icon={Minus} loading={busy} className="w-full">หักคะแนน</Button>
                </form>
                {detail.score.next && detail.score.points >= detail.score.next.required && (
                  <Button className="mt-3 w-full" icon={RefreshCw} loading={busy} onClick={() => run(async () => promoted("ตรวจแล้ว", await api<Promotion>(`/api/points/${userId}/retry`, "POST")))}>
                    ครบเกณฑ์แล้ว ลองเลื่อนยศอีกครั้ง
                  </Button>
                )}
              </>
            )}
            <History
              detail={detail}
              override={desk.override && !self}
              onRevoke={(entry) => run(async () => {
                await api(`/api/conduct/entries/${entry}`, "DELETE");
                return "คืนคะแนนแล้ว";
              })}
            />
          </>
        )}
      </div>
    </Drawer>
  );
}

export function TrainerDesk({ me }: { me: Me }) {
  const board = useBoard();
  const [desk, setDesk] = useState<Desk | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");
  const { toast } = useFeedback();
  const load = useCallback(() => api<Desk>("/api/points/desk").then(setDesk, (e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  async function setStep(rankId: number, required: number | null) {
    try {
      await api(`/api/points/steps/${rankId}`, "PUT", { required });
      toast("บันทึกเกณฑ์แล้ว");
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load();
    board.load();
  }

  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!desk) return <SkeletonRows />;
  return (
    <>
      {!desk.staff && <Notice>คุณดูข้อมูลได้ การให้และหักคะแนนทำได้เฉพาะลำดับ 500 ขึ้นไป</Notice>}
      {desk.zeroConduct.length > 0 && (
        <Notice tone="danger">
          ความประพฤติเหลือ 0 รอผู้บัญชาการพิจารณา: {desk.zeroConduct.map((z) => z.name).join(", ")}
        </Notice>
      )}
      <SectionTitle icon={Medal}>เลือกกำลังพล</SectionTitle>
      <MemberList board={board} onSelect={setSelected} />

      <SectionTitle icon={SlidersHorizontal}>เกณฑ์เลื่อนยศอัตโนมัติ</SectionTitle>
      {!desk.steps.length ? (
        <Empty>ยังไม่ได้ซิงก์ยศจากกลุ่ม Roblox</Empty>
      ) : (
        <Card className="divide-y divide-white/5">
          {desk.steps.slice(1).map((s) => (
            <div key={s.rankId} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <span className="min-w-0 flex-1">เลื่อนเป็น {s.name}</span>
              {desk.editSteps ? (
                <input
                  key={s.required}
                  type="number"
                  min={0}
                  max={100000}
                  defaultValue={s.required}
                  aria-label={`คะแนนเพื่อเลื่อนเป็น ${s.name}`}
                  className={cx(inputClass, "relative z-10 !w-28")}
                  onBlur={(e) => e.target.value !== "" && Number(e.target.value) !== s.required && setStep(s.rankId, Number(e.target.value))}
                />
              ) : (
                <span className="font-mono">{s.required || "-"}</span>
              )}
              {s.custom && <Badge tone="warn">แก้แล้ว</Badge>}
              {desk.editSteps && s.custom && <Button variant="ghost" className="relative z-10" onClick={() => setStep(s.rankId, null)}>ค่าตั้งต้น</Button>}
            </div>
          ))}
        </Card>
      )}
      <p className="mt-2 text-xs text-mute">ใส่ 0 = ไม่เลื่อนอัตโนมัติ · ยศนายทหารให้ผู้บังคับบัญชาเลื่อนเอง</p>

      {selected !== null && <TrainerMember userId={selected} desk={desk} me={me} onClose={() => setSelected(null)} onChanged={() => { board.load(); load(); }} />}
    </>
  );
}
