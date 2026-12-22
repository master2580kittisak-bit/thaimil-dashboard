/** ทำบัตรประจำตัว ดูบัตรของตัวเอง และหน้าตรวจบัตรสำหรับลำดับ 400 ขึ้นไป */
import {
  ArrowLeft, ArrowRight, BadgeCheck, Ban, BellRing, Camera, Check, Clock, Download, ExternalLink, EyeOff, FlipHorizontal2, Gamepad2, IdCard as IdIcon, KeyRound,
  LoaderCircle, LockKeyhole, MessageCircle, RefreshCw, Search, UserRound,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { PinRequest } from "../../src/server/services/cardDesk";
import type { PlayerNotice } from "../../src/server/services/idCards";
import { BLOODS, CARD_MINUTES, CARD_STAGES, GENDERS } from "../../src/server/services/levels";
import { api, ApiError, type Me } from "./api";
import { cardLink } from "./cardImage";
import { CardLinkPanel, downloadCard, type LinkState } from "./CardLinkPanel";
import { PinInput, PinModal } from "./CardPin";
import { Badge, Button, Card, cx, Empty, inputClass, Modal, Notice, Segmented, SkeletonRows, useFeedback } from "./components";
import { CARD_STATUS, CARD_TONE, IdCard, KIND_NAME, photoOf, type CardKind, type CardView } from "./IdCardFace";
import { time } from "./shared";
import { PLACE_URL } from "./Shrine";
import { shrink } from "./upload";

interface Step { key: "active" | "roblox" | "map" | "discord" | "main"; label: string; ok: boolean; hint: string }
interface Mine { steps: Record<CardKind, Step[]>; checking: boolean; photo: number | null; hasPin: boolean; starterPin: boolean; qr: Partial<Record<CardKind, string>>; notices: PlayerNotice[]; reset: PinRequest | null; link: LinkState; main: CardView | null; discord: CardView | null; now: number }

const MONTHS = ["มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน", "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม"];
const PROVINCES = "กรุงเทพมหานคร กระบี่ กาญจนบุรี กาฬสินธุ์ กำแพงเพชร ขอนแก่น จันทบุรี ฉะเชิงเทรา ชลบุรี ชัยนาท ชัยภูมิ ชุมพร เชียงราย เชียงใหม่ ตรัง ตราด ตาก นครนายก นครปฐม นครพนม นครราชสีมา นครศรีธรรมราช นครสวรรค์ นนทบุรี นราธิวาส น่าน บึงกาฬ บุรีรัมย์ ปทุมธานี ประจวบคีรีขันธ์ ปราจีนบุรี ปัตตานี พระนครศรีอยุธยา พะเยา พังงา พัทลุง พิจิตร พิษณุโลก เพชรบุรี เพชรบูรณ์ แพร่ ภูเก็ต มหาสารคาม มุกดาหาร แม่ฮ่องสอน ยโสธร ยะลา ร้อยเอ็ด ระนอง ระยอง ราชบุรี ลพบุรี ลำปาง ลำพูน เลย ศรีสะเกษ สกลนคร สงขลา สตูล สมุทรปราการ สมุทรสงคราม สมุทรสาคร สระแก้ว สระบุรี สิงห์บุรี สุโขทัย สุพรรณบุรี สุราษฎร์ธานี สุรินทร์ หนองคาย หนองบัวลำภู อ่างทอง อำนาจเจริญ อุดรธานี อุตรดิตถ์ อุทัยธานี อุบลราชธานี".split(" ");

// ---------- ขั้นตอนที่ระบบตรวจเอง ----------
function Checks({ steps, checking, busy, onMap, onNavigate }: { steps: Step[]; checking: boolean; busy: boolean; onMap: () => void; onNavigate: (p: "profile") => void }) {
  const next = steps.find((s) => !s.ok);
  return (
    <ol className="divide-y divide-white/8">
      {steps.map((s, i) => (
        <li key={s.key} className="flex flex-wrap items-center gap-3 py-3.5">
          <span className={cx("grid size-9 shrink-0 place-items-center rounded-full font-mono text-sm font-semibold", s.ok ? "bg-emerald-tac text-obsidian" : s === next ? "bg-gold text-obsidian" : "bg-raised text-mute")}>
            {s.ok ? <Check className="size-5" aria-label="ผ่านแล้ว" /> : i + 1}
          </span>
          <div className="min-w-0 flex-1 basis-44">
            <div className={cx("font-medium", !s.ok && s !== next && "text-mute")}>{s.label}</div>
            {!s.ok && <div className="text-sm text-mute">{s.key === "map" && checking ? "กำลังรอพบคุณในแมพ เปิดหน้านี้ทิ้งไว้ได้ ระบบผ่านให้เองภายใน 1 ถึง 2 นาที" : s.hint}</div>}
          </div>
          {s === next && s.key === "map" && (
            checking ? (
              <a href={PLACE_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-raised px-4 text-sm max-sm:w-full max-sm:justify-center">
                <LoaderCircle className="size-4 animate-spin text-gold" aria-hidden />เปิดแมพ<ExternalLink className="size-4" aria-hidden />
              </a>
            ) : <Button variant="primary" icon={Gamepad2} loading={busy} className="max-sm:w-full" onClick={onMap}>เริ่มตรวจ</Button>
          )}
          {s === next && (s.key === "active" || s.key === "roblox" || s.key === "discord") && <Button className="max-sm:w-full" onClick={() => onNavigate("profile")}>ไปหน้าโปรไฟล์</Button>}
        </li>
      ))}
    </ol>
  );
}

// ---------- กำลังทำบัตร ----------
function Making({ card, offset, onDone }: { card: CardView; offset: number; onDone: () => void }) {
  const [now, setNow] = useState(() => Date.now() + offset);
  const start = new Date(card.requestedAt).getTime();
  const end = new Date(card.readyAt).getTime();
  const fired = useRef(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(t);
  }, [offset]);
  useEffect(() => {
    if (now < end + 1000 || fired.current) return;
    fired.current = true;
    onDone();
  }, [now, end, onDone]);
  const part = Math.min(1, Math.max(0, (now - start) / (end - start)));
  const at = Math.min(CARD_STAGES.length - 1, Math.floor(part * CARD_STAGES.length));
  const left = Math.max(0, Math.ceil((end - now) / 1000));
  return (
    <Card className="p-5 sm:p-7">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold">กำลังสร้าง{KIND_NAME[card.kind]}</h2>
          <p className="text-sm text-mute">ปิดหน้านี้ได้ ระบบทำต่อให้เองจนเสร็จ</p>
        </div>
        <div className="font-mono text-4xl font-bold text-gold" role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</div>
      </div>
      <div className="idc-press">
        <div className="idc-beam" aria-hidden />
        <div className="idc-out" style={{ transform: `translateY(${-(1 - part) * 88}%)` }}><IdCard card={card} photo={photoOf(card)} /></div>
      </div>
      <ol className="mt-6 grid gap-x-6 sm:grid-cols-2">
        {CARD_STAGES.map((s, i) => (
          <li key={s} className={cx("flex items-center gap-3 py-2 text-sm", i > at && "text-mute", i === at && "font-semibold text-gold")}>
            {i < at ? <Check className="size-5 text-emerald-tac" aria-label="เสร็จแล้ว" /> : i === at ? <LoaderCircle className="size-5 animate-spin" aria-label="กำลังทำ" /> : <Clock className="size-5" aria-hidden />}
            {s}
          </li>
        ))}
      </ol>
    </Card>
  );
}

// ---------- บัตรที่ทำแล้ว ----------
function Ready({ card, qr, fresh, onRenew, onPin }: { card: CardView; qr?: string; fresh: boolean; onRenew: () => void; onPin: () => void }) {
  const { toast } = useFeedback();
  const [flipped, setFlipped] = useState(false);
  const [asking, setAsking] = useState(false);
  const [pin, setPin] = useState("");
  const [number, setNumber] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // เปิดเลขแล้วปิดเองใน 30 วินาที เผื่อลืมหน้าจอทิ้งไว้
  useEffect(() => {
    if (!number) return;
    const t = setTimeout(() => setNumber(null), 30_000);
    return () => clearTimeout(t);
  }, [number]);
  async function reveal(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      setNumber((await api<{ number: string }>("/api/idcards/reveal", "POST", { kind: card.kind, pin })).number);
      setFlipped(false);
      setAsking(false);
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setPin("");
    setBusy(false);
  }
  const over = card.status === "revoked" || card.status === "expired";
  const canRenew = over || Date.now() - new Date(card.readyAt).getTime() > 86_400_000;
  const frozen = card.status === "frozen";
  async function download() {
    setBusy(true);
    try {
      await downloadCard(card, qr!);
    } catch (err) {
      toast((err as Error).message || "สร้างรูปบัตรไม่สำเร็จ", "error");
    }
    setBusy(false);
  }
  return (
    <div>
      {frozen && <Notice tone="danger">บัตรนี้ถูกอายัด{card.freezeNote && `: ${card.freezeNote}`} ติดต่อผู้บัญชาการสูงสุดหรือเจ้าของแมพ</Notice>}
      {card.status === "revoked" && <Notice tone="danger">บัตรนี้ถูกยกเลิก{card.revokeNote && `: ${card.revokeNote}`} แก้ไขแล้วขอทำใหม่ได้ ใช้เลขเดิม</Notice>}
      {card.status === "expired" && <Notice>บัตรหมดอายุแล้ว ทำใหม่ได้ ใช้เลขเดิม</Notice>}
      <div className="my-5"><IdCard card={card} photo={photoOf(card)} number={number} flipped={flipped} fresh={fresh} qr={qr && cardLink(qr)} /></div>
      {card.verified && <p className="mb-3 flex items-center justify-center gap-2 text-sm font-semibold text-emerald-tac"><BadgeCheck className="size-5" aria-hidden />เชื่อม Discord แล้ว</p>}
      <div className="flex flex-wrap justify-center gap-2">
        {number ? <Button variant="primary" icon={EyeOff} onClick={() => setNumber(null)}>ปิดเลขบัตร</Button> : !over && !frozen && <Button variant="primary" icon={LockKeyhole} onClick={() => setAsking(true)}>ดูเลขบัตร</Button>}
        <Button icon={FlipHorizontal2} aria-pressed={flipped} onClick={() => setFlipped(!flipped)}>{flipped ? "ดูด้านหน้า" : "ดู QR ด้านหลัง"}</Button>
        {qr && !over && !frozen && <Button icon={Download} loading={busy && !asking} onClick={download}>โหลดรูปบัตร</Button>}
        <Button variant="ghost" icon={KeyRound} onClick={onPin}>เปลี่ยนหรือลืมรหัส</Button>
        <Button variant={over ? "primary" : "ghost"} icon={RefreshCw} disabled={!canRenew || frozen} title={canRenew ? undefined : "ทำใหม่ได้หลังครบ 24 ชั่วโมง"} onClick={onRenew}>{over ? "ทำบัตรใหม่" : "แก้ข้อมูล ทำใหม่"}</Button>
      </div>
      <p className="mt-3 text-center text-sm text-mute" role="status">{number ? "เลขจะปิดเองใน 30 วินาที" : "คนอื่นเห็นบัตรในแมพได้ แต่ไม่เห็นเลขบัตร"}</p>
      {asking && (
        <Modal title="ดูเลขบัตร" onClose={() => setAsking(false)}>
          <form className="space-y-5" onSubmit={reveal}>
            <PinInput autoFocus label="รหัสล็อกบัตร 6 หลัก" hint="ใส่ผิด 5 ครั้ง บัตรล็อก 15 นาที" value={pin} onChange={setPin} />
            <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={pin.length < 6}>เปิดเลขบัตร</Button>
          </form>
        </Modal>
      )}
    </div>
  );
}

// ---------- ทำบัตรหลัก ----------
const STEPS = ["ตรวจสิทธิ์", "รูปถ่าย", "ข้อมูล", "รหัสล็อก", "ยืนยัน"] as const;
const Select = ({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) => (
  <label className="block text-sm">{label}<select className={cx(inputClass, "mt-1")} required value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></label>
);

function Wizard({ me, mine, onMap, onNavigate, onSent, reload, busyMap }: { me: Me; mine: Mine; onMap: () => void; onNavigate: (p: "profile") => void; onSent: () => void; reload: () => Promise<void>; busyMap: boolean }) {
  const { toast } = useFeedback();
  const old = mine.main;
  const [y, m, d] = old?.birthDate?.split("-") ?? ["", "", ""];
  const [at, setAt] = useState(0);
  const [busy, setBusy] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [f, setF] = useState({ first: old?.firstName ?? "", last: old?.lastName ?? "", d: d ? String(Number(d)) : "", m: m ? String(Number(m)) : "", y: y ?? "", gender: old?.gender || "", blood: old?.blood || "", province: old?.province ?? "", pin: "", again: "" });
  const set = (key: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [key]: v }));
  const passed = mine.steps.main.every((s) => s.ok);
  const photo = mine.photo ? `/api/idcards/photo?v=${mine.photo}` : null;
  const step = passed ? at : 0;
  const thisYear = new Date().getFullYear();
  const birthDate = f.y && f.m && f.d ? `${f.y}-${f.m.padStart(2, "0")}-${f.d.padStart(2, "0")}` : null;

  async function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    try {
      await action();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy("");
  }
  const upload = (file: File | undefined) =>
    file && run("upload", async () => {
      const body = await shrink(file);
      const res = await fetch("/api/idcards/photo", { method: "PUT", headers: { "content-type": body.type }, body });
      if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? `อัปรูปไม่สำเร็จ (${res.status})`);
      await reload();
    });
  function next(e: FormEvent) {
    e.preventDefault();
    if (step === 2) {
      const real = new Date(Number(f.y), Number(f.m) - 1, Number(f.d));
      if (real.getDate() !== Number(f.d)) return toast("วันเกิดนี้ไม่มีในปฏิทิน", "error");
    }
    if (step === 3 && !mine.hasPin && f.pin !== f.again) return toast("รหัสสองช่องไม่ตรงกัน", "error");
    if (step < 4) return setAt(step + 1);
    run("send", async () => {
      await api("/api/idcards/main", "POST", { firstName: f.first, lastName: f.last, birthDate, gender: f.gender, blood: f.blood, province: f.province, pin: f.pin });
      onSent();
    });
  }
  const preview: Omit<CardView, "id" | "photo"> = {
    kind: "main", status: "active", firstName: f.first, lastName: f.last, birthDate, gender: f.gender, blood: f.blood, province: f.province, rank: me.user.rank, team: me.user.primaryTeam ?? null,
    roblox: me.roblox?.username ?? null, discordName: "", memberSince: null, requestedAt: new Date().toISOString(), readyAt: "", expiresAt: new Date(new Date().setFullYear(new Date().getFullYear() + 1)).toISOString(), revokeNote: "", freezeNote: "", verified: false,
  };
  return (
    <div className="grid items-start gap-5 xl:grid-cols-[1fr_1fr]">
      <form className="card p-5 sm:p-6" onSubmit={next}>
        <ol className="mb-6 grid grid-cols-5 gap-1.5" aria-label="ขั้นตอน">
          {STEPS.map((s, i) => (
            <li key={s} aria-current={i === step ? "step" : undefined}>
              <span className={cx("block h-1.5 rounded-full", i < step ? "bg-emerald-tac" : i === step ? "bg-gold" : "bg-raised")} />
              <span className={cx("mt-1.5 block text-xs", i === step ? "font-semibold text-gold" : "text-mute")}>{s}</span>
            </li>
          ))}
        </ol>

        {step === 0 && (
          <>
            <h2 className="text-lg font-semibold">ระบบตรวจสิทธิ์ของคุณ</h2>
            <Checks steps={mine.steps.main} checking={mine.checking} busy={busyMap} onMap={onMap} onNavigate={onNavigate} />
          </>
        )}
        {step === 1 && (
          <>
            <h2 className="text-lg font-semibold">รูปตัวละครในเกม</h2>
            <p className="mt-1 text-sm text-mute">ถ่ายหน้าจอตัวละครในแมพให้เห็นหน้าตรงครึ่งตัว ห้ามใช้รูปคนจริง</p>
            <div className="mt-4 flex flex-wrap items-center gap-5">
              <div className="grid aspect-[4/5] w-36 shrink-0 place-items-center overflow-hidden rounded-2xl bg-raised ring-2 ring-gold/60">
                {busy === "upload" || busy === "avatar" ? <LoaderCircle className="size-8 animate-spin text-gold" aria-label="กำลังใส่รูป" /> : photo ? <img src={photo} alt="รูปที่เลือก" className="size-full object-cover" /> : <UserRound className="size-14 text-mute" aria-hidden />}
              </div>
              <div className="flex min-w-0 flex-1 basis-48 flex-col gap-2">
                <label className="inline-flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-xl bg-gold px-4 text-sm font-semibold text-obsidian focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-gold">
                  <Camera className="size-4" aria-hidden />แนบรูปที่ถ่ายในเกม
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={!!busy} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; upload(file); }} />
                </label>
                <Button icon={UserRound} disabled={!!busy} onClick={() => run("avatar", async () => { await api("/api/idcards/photo/avatar", "POST"); await reload(); })}>ใช้รูปตัวละคร Roblox</Button>
              </div>
            </div>
          </>
        )}
        {step === 2 && (
          <>
            <h2 className="text-lg font-semibold">ข้อมูลตัวละคร</h2>
            <Notice>ตั้งขึ้นใหม่สำหรับเล่นในเกม ห้ามใส่ชื่อจริง วันเกิดจริง หรือเลขบัตรจริง</Notice>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block text-sm">ชื่อ<input className={cx(inputClass, "mt-1")} required maxLength={30} autoComplete="off" value={f.first} onChange={(e) => set("first")(e.target.value)} /></label>
              <label className="block text-sm">นามสกุล<input className={cx(inputClass, "mt-1")} required maxLength={30} autoComplete="off" value={f.last} onChange={(e) => set("last")(e.target.value)} /></label>
              <div className="grid grid-cols-[1fr_1.7fr_1.2fr] gap-2 sm:col-span-2">
                <Select label="วันเกิด" value={f.d} onChange={set("d")}><option value="" disabled>วัน</option>{Array.from({ length: 31 }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}</Select>
                <Select label="เดือน" value={f.m} onChange={set("m")}><option value="" disabled>เดือน</option>{MONTHS.map((x, i) => <option key={x} value={i + 1}>{x}</option>)}</Select>
                <Select label="ปี พ.ศ." value={f.y} onChange={set("y")}><option value="" disabled>ปี</option>{Array.from({ length: 90 }, (_, i) => thisYear - 8 - i).map((x) => <option key={x} value={x}>{x + 543}</option>)}</Select>
              </div>
              <Select label="เพศ" value={f.gender} onChange={set("gender")}><option value="" disabled>เลือก</option>{GENDERS.map((x) => <option key={x}>{x}</option>)}</Select>
              <Select label="หมู่เลือด" value={f.blood} onChange={set("blood")}><option value="" disabled>เลือก</option>{BLOODS.map((x) => <option key={x}>{x}</option>)}</Select>
              <div className="sm:col-span-2"><Select label="ภูมิลำเนา" value={f.province} onChange={set("province")}><option value="" disabled>เลือกจังหวัด</option>{[...(f.province && !PROVINCES.includes(f.province) ? [f.province] : []), ...PROVINCES].map((x) => <option key={x}>{x}</option>)}</Select></div>
            </div>
          </>
        )}
        {step === 3 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">{mine.hasPin ? "ใส่รหัสล็อกบัตรของคุณ" : "ตั้งรหัสล็อกบัตร"}</h2>
            <p className="text-sm text-mute">ใช้เปิดดูเลขบัตร ทั้งบนเว็บ ในแมพ และใน Discord ไม่มีใครเปิดดูรหัสนี้ได้</p>
            <PinInput autoFocus label="รหัส 6 หลัก" hint={mine.hasPin ? "รหัสที่ตั้งไว้ตอนทำบัตรครั้งก่อน" : "ห้ามใช้เลขเรียงหรือเลขซ้ำ"} value={f.pin} onChange={set("pin")} />
            {!mine.hasPin && <PinInput label="ใส่อีกครั้ง" value={f.again} onChange={set("again")} />}
          </div>
        )}
        {step === 4 && (
          <>
            <h2 className="text-lg font-semibold">ตรวจให้แน่ใจก่อนส่ง</h2>
            <p className="mt-1 text-sm text-mute">ดูตัวอย่างบัตรให้ถูกต้อง ส่งแล้วแก้ได้อีกครั้งหลัง 24 ชั่วโมง ทำบัตรใช้เวลา {CARD_MINUTES} นาที</p>
            <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-xl border border-white/15 p-4 text-sm">
              <input type="checkbox" required className="mt-0.5 size-5 shrink-0 accent-[#f7cf6b]" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              ข้อมูลและรูปเป็นของตัวละครในเกม ไม่ใช่ของคนจริง และเข้าใจว่าคนในแมพเห็นบัตรนี้ได้ (ยกเว้นเลขบัตร)
            </label>
          </>
        )}

        <div className="mt-6 flex justify-between gap-2">
          {step > 0 ? <Button variant="ghost" icon={ArrowLeft} disabled={!!busy} onClick={() => setAt(step - 1)}>ย้อนกลับ</Button> : <span />}
          <Button type="submit" variant="primary" loading={busy === "send"} disabled={!passed || (step === 1 && !photo) || (step === 3 && f.pin.length < 6) || (!!busy && busy !== "send")}>
            {step === 4 ? "ส่งคำขอทำบัตร" : "ถัดไป"}<ArrowRight className="size-4" aria-hidden />
          </Button>
        </div>
      </form>
      <div className={cx(step === 0 && "max-xl:hidden")}>
        <p className="mb-2 text-sm text-mute">ตัวอย่างบัตรของคุณ</p>
        <IdCard card={preview} photo={photo} />
      </div>
    </div>
  );
}

function DiscordForm({ mine, onSent, onNavigate }: { mine: Mine; onSent: () => void; onNavigate: (p: "profile") => void }) {
  const { toast } = useFeedback();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const passed = mine.steps.discord.every((s) => s.ok);
  return (
    <form className="card mx-auto max-w-2xl p-5 sm:p-6" onSubmit={async (e) => {
      e.preventDefault();
      setBusy(true);
      try {
        await api("/api/idcards/discord", "POST", { pin });
        onSent();
      } catch (err) {
        toast((err as Error).message, "error");
      }
      setPin("");
      setBusy(false);
    }}>
      <h2 className="text-lg font-semibold">ทำบัตรประจำตัวดิสคอร์ด</h2>
      <p className="text-sm text-mute">ชื่อ รูป และวันที่เข้าเซิร์ฟเวอร์ ระบบดึงจาก Discord ให้เอง</p>
      <Checks steps={mine.steps.discord} checking={false} busy={false} onMap={() => {}} onNavigate={onNavigate} />
      {passed && (
        <div className="mt-3 space-y-4">
          <PinInput label="รหัสล็อกบัตร 6 หลัก" hint="รหัสเดียวกับบัตรหลัก" value={pin} onChange={setPin} />
          <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={pin.length < 6}>ส่งคำขอทำบัตร</Button>
        </div>
      )}
    </form>
  );
}

export function IdCardPage({ me, onNavigate }: { me: Me; onNavigate: (p: "profile") => void }) {
  const { toast } = useFeedback();
  const [mine, setMine] = useState<Mine | null>(null);
  const [error, setError] = useState("");
  const [kind, setKind] = useState<CardKind>("main");
  const [renew, setRenew] = useState(false);
  const [fresh, setFresh] = useState<CardKind | null>(null);
  const [pinOpen, setPinOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const offset = useRef(0);
  const load = useCallback(
    () => api<Mine>("/api/idcards/me").then((r) => { offset.current = r.now - Date.now(); setMine(r); setError(""); }, (e) => setError(e.message)),
    [],
  );
  useEffect(() => { load(); }, [load]);
  // กำลังรอพบตัวในแมพ: ถามซ้ำเอง ไม่ต้องกดรีเฟรช
  const waiting = !!mine?.checking;
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, [waiting, load]);

  if (!mine) return error ? <><Notice tone="danger">{error}</Notice><Button className="mt-3" icon={RefreshCw} onClick={load}>ลองใหม่</Button></> : <SkeletonRows rows={3} />;
  const card = mine[kind];
  const sent = () => { setRenew(false); toast("รับคำขอแล้ว กำลังสร้างบัตร"); load(); };
  const map = async () => {
    setBusy(true);
    try {
      await api("/api/idcards/map-check", "POST");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  };
  const readAll = () => {
    const upTo = Math.max(...mine.notices.map((n) => n.id));
    setMine({ ...mine, notices: [] });
    api("/api/idcards/notices/read", "POST", { upTo }).catch((e) => toast(e.message, "error"));
  };
  const both = mine.main?.status === "active" && mine.discord?.status === "active" && !renew;
  return (
    <>
      {!!mine.notices.length && (
        <Card className="mb-5 !border-gold/40 p-4">
          <div className="flex items-center gap-2"><BellRing className="size-5 text-gold" aria-hidden /><h2 className="flex-1 font-semibold">แจ้งเตือนถึงคุณ</h2><Button variant="ghost" onClick={readAll}>อ่านแล้ว</Button></div>
          <ul className="mt-1 divide-y divide-white/8">
            {mine.notices.map((n) => <li key={n.id} className="py-2 text-sm">{n.text}{n.detail && <span className="block text-mute">{n.detail}</span>}<span className="block text-xs text-mute">{time(n.at)}</span></li>)}
          </ul>
        </Card>
      )}
      {(mine.starterPin || mine.reset?.status === "approved" || mine.reset?.status === "owner") && (
        <Card className="mb-5 flex flex-wrap items-center gap-3 !border-gold/40 p-4">
          <KeyRound className="size-6 text-gold" aria-hidden />
          <p className="min-w-0 flex-1 basis-48 text-sm">{mine.starterPin ? "คุณยังใช้รหัสเริ่มต้น ตั้งรหัสใหม่ของตัวเองก่อนจึงเปิดเลขบัตรได้" : mine.reset!.status === "approved" ? "คำร้องลืมรหัสอนุมัติแล้ว รับรหัสเริ่มต้นได้เลย" : "คำร้องลืมรหัสกำลังรอเจ้าของแมพอนุมัติ"}</p>
          <Button variant={mine.reset?.status === "owner" && !mine.starterPin ? "secondary" : "primary"} onClick={() => setPinOpen(true)}>{mine.starterPin ? "ตั้งรหัสใหม่" : mine.reset!.status === "approved" ? "รับรหัส" : "ดูคำร้อง"}</Button>
        </Card>
      )}
      <Segmented label="ชนิดบัตร" value={kind} onChange={(k) => { setKind(k); setRenew(false); }} items={[["main", mine.main ? "บัตรหลัก" : "บัตรหลัก (ยังไม่ทำ)", IdIcon], ["discord", mine.discord ? "บัตรดิสคอร์ด" : "บัตรดิสคอร์ด (ยังไม่ทำ)", MessageCircle]]} />
      <div className="mt-5" key={kind}>
        {card?.status === "making" ? <Making card={card} offset={offset.current} onDone={() => { setFresh(kind); load(); }} />
          : card && !renew ? <Ready key={card.readyAt} card={card} qr={mine.qr[kind]} onPin={() => setPinOpen(true)} fresh={fresh === kind} onRenew={() => setRenew(true)} />
          : kind === "main" ? <Wizard me={me} mine={mine} busyMap={busy} onMap={map} onNavigate={onNavigate} onSent={sent} reload={load} />
          : <DiscordForm mine={mine} onSent={sent} onNavigate={onNavigate} />}
      </div>
      {both && <div className="mt-8"><CardLinkPanel main={mine.main!} discord={mine.discord!} qr={mine.qr} link={mine.link} reload={load} /></div>}
      {pinOpen && <PinModal reset={mine.reset} starter={mine.starterPin} hasBirth={!!mine.main} onClose={() => setPinOpen(false)} reload={load} />}
    </>
  );
}

// ---------- ตรวจบัตร (400+) ----------
interface Found { items: CardView[]; more: boolean; byNumber: boolean; stats: { main: number; discord: number; making: number }; canRevoke: boolean }
export function CardCheckPage() {
  const { toast, confirm } = useFeedback();
  const [q, setQ] = useState("");
  const [typed, setTyped] = useState("");
  const [kind, setKind] = useState<CardKind | "all">("all");
  const [page, setPage] = useState(0);
  const [data, setData] = useState<Found | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<CardView | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [pin, setPin] = useState("");
  const [number, setNumber] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!number) return;
    const t = setTimeout(() => setNumber(null), 30_000);
    return () => clearTimeout(t);
  }, [number]);
  const load = useCallback(() => {
    let live = true;
    api<Found>(`/api/idcards?q=${encodeURIComponent(q)}&page=${page}${kind === "all" ? "" : `&kind=${kind}`}`).then((r) => { if (live) { setData(r); setError(""); } }, (e) => { if (live) { setData(null); setError(e.message); } });
    return () => { live = false; };
  }, [q, kind, page]);
  useEffect(load, [load]);
  // พิมพ์แล้วค้นเอง
  useEffect(() => {
    const t = setTimeout(() => { setQ(typed.trim()); setPage(0); }, 400);
    return () => clearTimeout(t);
  }, [typed]);
  const show = async (c: CardView) => {
    setFlipped(false);
    setPin("");
    setNumber(null);
    try {
      setOpen(await api<CardView>(`/api/idcards/${c.id}`));
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const reveal = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      setNumber((await api<{ number: string }>(`/api/idcards/${open!.id}/number`, "POST", { pin })).number);
      setFlipped(false);
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setPin("");
    setBusy(false);
  };
  const revoke = async (c: CardView) => {
    const note = await confirm({ title: "ยกเลิกบัตร", body: "เจ้าของต้องทำบัตรใหม่ และจะเห็นเหตุผลนี้", danger: true, confirmLabel: "ยกเลิกบัตร", inputLabel: "เหตุผล (อย่างน้อย 3 ตัวอักษร)" });
    if (note === null) return;
    try {
      await api(`/api/idcards/${c.id}/revoke`, "POST", { note });
      toast("ยกเลิกบัตรแล้ว");
      setOpen(null);
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const nameOf = (c: CardView) => (c.kind === "main" ? `${c.firstName} ${c.lastName}` : c.discordName);
  return (
    <>
      <Card className="p-4 sm:p-5">
        <label className="relative block">
          <span className="sr-only">ค้นหาบัตร</span>
          <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-gold" aria-hidden />
          <input className={cx(inputClass, "!pl-12 !text-base")} placeholder="เลขบัตร 13 หลัก หรือชื่อ" maxLength={60} autoComplete="off" value={typed} onChange={(e) => setTyped(e.target.value)} />
        </label>
        <p className="mt-2 text-sm text-mute">เลขบัตรของทุกคนถูกปิดไว้ ขอเลขจากเจ้าของแล้วกรอกตรงนี้ เพื่อยืนยันว่าเป็นบัตรของเขาจริง</p>
      </Card>
      <div className="my-4 flex flex-wrap items-center justify-between gap-3">
        <Segmented label="ชนิดบัตร" value={kind} onChange={(k) => { setKind(k); setPage(0); }} items={[["all", "ทั้งหมด"], ["main", "บัตรหลัก"], ["discord", "บัตรดิสคอร์ด"]]} />
        {data && <p className="text-sm text-mute">หลัก {data.stats.main} ใบ · ดิสคอร์ด {data.stats.discord} ใบ · กำลังทำ {data.stats.making} ใบ</p>}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      {!data ? !error && <SkeletonRows rows={4} /> : !data.items.length ? <Empty>{data.byNumber ? "ไม่มีบัตรเลขนี้ในทะเบียน" : q ? "ไม่พบบัตรที่ตรงกับคำค้น" : "ยังไม่มีใครทำบัตร"}</Empty> : (
        <>
          {data.byNumber && <p className="mb-3 flex items-center gap-2 font-semibold text-emerald-tac"><BadgeCheck className="size-5" aria-hidden />เลขนี้มีจริงในทะเบียน เจ้าของคือ</p>}
          <ul className="grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((c) => (
              <li key={c.id}>
                <button type="button" onClick={() => show(c)} className="flex w-full items-center gap-3.5 rounded-2xl border border-white/10 bg-panel p-3 text-left transition hover:border-gold/60 hover:bg-raised">
                  <img src={photoOf(c)} alt="" loading="lazy" className={cx("h-20 w-16 shrink-0 rounded-xl bg-raised object-cover ring-2", c.kind === "main" ? "ring-gold/60" : "ring-[#9aa3ff]/70")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold">{nameOf(c)}</span>
                    <span className="block truncate text-sm text-mute">{c.roblox ?? "ไม่ได้ผูก Roblox"} · {c.rank ?? "ยังไม่มียศ"}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-2"><Badge tone={CARD_TONE[c.status]}>{CARD_STATUS[c.status]}</Badge><span className="text-xs text-mute">{c.kind === "main" ? "บัตรหลัก" : "ดิสคอร์ด"}</span></span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {(page > 0 || data.more) && (
            <div className="mt-4 flex items-center justify-center gap-3">
              <Button icon={ArrowLeft} disabled={!page} onClick={() => setPage(page - 1)}>ก่อนหน้า</Button>
              <span className="text-sm text-mute">หน้า {page + 1}</span>
              <Button disabled={!data.more} onClick={() => setPage(page + 1)}>ถัดไป<ArrowRight className="size-4" aria-hidden /></Button>
            </div>
          )}
        </>
      )}
      {open && (
        <Modal wide title={KIND_NAME[open.kind]} onClose={() => setOpen(null)}>
          <IdCard card={open} photo={photoOf(open)} flipped={flipped} number={number} fresh />
          {open.verified && <p className="mt-3 flex items-center justify-center gap-2 text-sm font-semibold text-emerald-tac"><BadgeCheck className="size-5" aria-hidden />เชื่อม Discord แล้ว</p>}
          <p className="mt-4 text-center text-sm text-mute">ขอทำเมื่อ {time(open.requestedAt)}{open.revokeNote && ` · เหตุผลที่ยกเลิก: ${open.revokeNote}`}</p>
          {!number && (open.status === "active" || open.status === "expired") && (
            <form className="mx-auto mt-4 flex max-w-sm items-end gap-2" onSubmit={reveal}>
              <div className="flex-1"><PinInput label="รหัสชั่วคราว หรือให้เจ้าของบัตรใส่รหัสเอง" value={pin} onChange={setPin} /></div>
              <Button type="submit" variant="primary" icon={LockKeyhole} loading={busy} disabled={pin.length < 6}>เปิดเลข</Button>
            </form>
          )}
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <Button icon={FlipHorizontal2} onClick={() => setFlipped(!flipped)}>พลิกบัตร</Button>
            {data?.canRevoke && open.status !== "revoked" && <Button variant="ghost" icon={Ban} className="hover:!text-danger" onClick={() => revoke(open)}>ยกเลิกบัตร</Button>}
          </div>
        </Modal>
      )}
    </>
  );
}
