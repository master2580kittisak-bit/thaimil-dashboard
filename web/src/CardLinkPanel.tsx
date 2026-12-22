/** ยืนยันตัวตนกับ Discord ด้วยบัตรสองใบ แล้วลงลายมือชื่อรับเอกสาร */
import { Check, Copy, Download, Eraser, FileCheck2, Link2, PenLine, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import type { LinkDoc } from "../../src/server/services/cardLink";
import { api } from "./api";
import { Button, Card, cx, Modal, Notice, Skeleton, useFeedback } from "./components";
import { cardImage, documents, PAGES, pdf, save, toBlob } from "./cardImage";
import { PinInput } from "./CardPin";
import { photoOf, type CardKind, type CardView } from "./IdCardFace";

export interface LinkState { eligible: boolean; stage: "none" | "code" | "scanned" | "ready" | "signed"; minutes: number; code?: string; doc?: LinkDoc | null; signedAt?: string | null }
type Qr = Partial<Record<CardKind, string>>;

export async function downloadCard(card: CardView, token: string) {
  save(await toBlob(await cardImage(card, token)), card.kind === "main" ? "siam-id-main.png" : "siam-id-discord.png");
}

const STEPS = ["ดาวน์โหลดบัตร 2 ใบ", "รับรหัสเชื่อม", "แนบรูปใน Discord", "ลงลายมือชื่อรับเอกสาร"] as const;

export function CardLinkPanel({ main, discord, qr, link, reload }: { main: CardView; discord: CardView; qr: Qr; link: LinkState; reload: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState("");
  const [saved, setSaved] = useState<Record<string, boolean>>({});
  // รอผลสแกนจาก Discord: หน้าเปลี่ยนเองเมื่อผ่าน
  const waiting = link.stage === "code" || link.stage === "scanned";
  useEffect(() => {
    if (!waiting) return;
    const t = setInterval(() => document.visibilityState === "visible" && reload(), 6000);
    return () => clearInterval(t);
  }, [waiting, reload]);
  async function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    try {
      await action();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy("");
  }
  if (link.stage === "signed" || link.stage === "ready") return <Papers link={link} main={main} qr={qr.main} reload={reload} />;
  const at = waiting ? 2 : saved.main && saved.discord ? 1 : 0;
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><Link2 className="size-5 text-gold" aria-hidden />ยืนยันตัวตนกับ Discord</h2>
      <p className="mt-1 text-sm text-mute">ใช้บัตรทั้งสองใบ เสร็จแล้วได้เอกสารประจำตัว 4 ใบ</p>
      <ol className="my-5 grid gap-x-3 gap-y-4 sm:grid-cols-4">
        {STEPS.map((s, i) => (
          <li key={s} aria-current={i === at ? "step" : undefined} className={cx("flex items-center gap-2.5 text-sm sm:block", i === at ? "font-semibold text-gold" : i > at && "text-mute")}>
            <span className={cx("grid size-8 shrink-0 place-items-center rounded-full font-mono", i < at ? "bg-emerald-tac text-obsidian" : i === at ? "bg-gold text-obsidian" : "bg-raised")}>{i < at ? <Check className="size-4" aria-label="เสร็จแล้ว" /> : i + 1}</span>
            <span className="sm:mt-2 sm:block">{s}</span>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        {[main, discord].map((c) => (
          <Button key={c.kind} icon={saved[c.kind] ? Check : Download} variant={at === 0 && !saved[c.kind] ? "primary" : "secondary"} className="max-sm:w-full" loading={busy === c.kind} disabled={!!busy || !qr[c.kind]}
            onClick={() => run(c.kind, async () => { await downloadCard(c, qr[c.kind]!); setSaved((x) => ({ ...x, [c.kind]: true })); })}>
            {c.kind === "main" ? "รูปบัตรหลัก" : "รูปบัตรดิสคอร์ด"}
          </Button>
        ))}
        {!waiting && <Button variant={at === 1 ? "primary" : "secondary"} icon={Link2} className="max-sm:w-full" loading={busy === "start"} disabled={!!busy} onClick={() => run("start", async () => { await api("/api/idcards/link/start", "POST"); await reload(); })}>เริ่มเชื่อม Discord</Button>}
      </div>
      {waiting && (
        <div className="mt-5 rounded-2xl border border-gold/35 bg-obsidian/60 p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-3">
            <div>
              <p className="text-sm text-mute">รหัสเชื่อม ใช้ได้ {link.minutes} นาที</p>
              <p className="font-mono text-3xl font-bold tracking-[0.15em] text-gold">{link.code}</p>
            </div>
            <Button icon={Copy} className="ml-auto" onClick={() => navigator.clipboard.writeText(link.code!).then(() => toast("คัดลอกรหัสแล้ว"), () => toast("คัดลอกไม่ได้ พิมพ์รหัสตามได้เลย", "error"))}>คัดลอก</Button>
          </div>
          <ol className="mt-4 list-decimal space-y-1.5 pl-5 text-sm">
            <li>เปิด Discord ห้อง <b>บัตรประจำตัว</b> แล้วกดปุ่ม <b>ยืนยันบัตร 2 ใบ</b> (หรือพิมพ์คำสั่ง <b>/ยืนยันบัตร</b>)</li>
            <li>ใส่รหัสเชื่อม แล้วแนบรูปบัตรทั้งสองใบที่ดาวน์โหลด</li>
            <li>ตรวจข้อมูลที่ระบบอ่านได้ แล้วกดยืนยัน หน้านี้จะเปลี่ยนเอง</li>
          </ol>
          <p role="status" className="mt-3 text-sm font-semibold text-gold">{link.stage === "scanned" ? "สแกนผ่านแล้ว เหลือกดยืนยันใน Discord" : "กำลังรอรูปบัตรจาก Discord"}</p>
          <Button variant="ghost" icon={RefreshCw} className="mt-2" loading={busy === "start"} onClick={() => run("start", async () => { await api("/api/idcards/link/start", "POST"); await reload(); })}>ขอรหัสใหม่</Button>
        </div>
      )}
    </Card>
  );
}

function Papers({ link, main, qr, reload }: { link: LinkState; main: CardView; qr?: string; reload: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [pages, setPages] = useState<{ canvas: HTMLCanvasElement; src: string }[] | null>(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [signing, setSigning] = useState(false);
  const [busy, setBusy] = useState("");
  const signed = link.stage === "signed";
  const photo = photoOf(main);
  useEffect(() => {
    let live = true;
    documents(link.doc!, { photo, qr, signature: signed ? "/api/idcards/link/signature" : null, signedAt: link.signedAt ?? null }).then(
      (all) => live && setPages(all.map((canvas) => ({ canvas, src: canvas.toDataURL("image/jpeg", 0.85) }))),
      () => live && setError("สร้างเอกสารไม่สำเร็จ ลองโหลดหน้านี้ใหม่"),
    );
    return () => { live = false; };
  }, [link.doc?.no, link.signedAt, signed, photo, qr]);
  async function run(name: string, action: () => Promise<unknown>) {
    setBusy(name);
    try {
      await action();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy("");
  }
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-3">
        <FileCheck2 className="size-9 text-emerald-tac" aria-hidden />
        <div className="min-w-0 flex-1 basis-52">
          <h2 className="text-lg font-semibold">{signed ? "รับเอกสารแล้ว บัตรเชื่อมกับ Discord" : "เอกสารพร้อมแล้ว ลงลายมือชื่อเพื่อรับ"}</h2>
          <p className="text-sm text-mute">ชุดเอกสารเลขที่ {link.doc!.no}</p>
        </div>
        {!signed && <Button variant="primary" icon={PenLine} className="max-sm:w-full" onClick={() => setSigning(true)}>ลงลายมือชื่อ</Button>}
        <Button variant={signed ? "primary" : "secondary"} icon={Download} className="max-sm:w-full" disabled={!pages} loading={busy === "pdf"} onClick={() => run("pdf", async () => save(await pdf(pages!.map((p) => p.canvas)), `${link.doc!.no}.pdf`))}>ดาวน์โหลด PDF</Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}
      <ul className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {PAGES.map((p, i) => (
          <li key={p.code}>
            {pages ? (
              <button type="button" onClick={() => setOpen(i)} className="block w-full overflow-hidden rounded-lg ring-1 ring-white/15 transition hover:ring-2 hover:ring-gold"><img src={pages[i]!.src} alt={`${p.title} จาก${p.office}`} className="w-full" /></button>
            ) : <Skeleton className="aspect-[1240/1754] !rounded-lg" />}
            <p className="mt-2 text-sm font-medium leading-snug">{p.title}</p>
          </li>
        ))}
      </ul>
      {open !== null && pages && (
        <Modal wide title={PAGES[open]!.title} onClose={() => setOpen(null)}>
          <img src={pages[open]!.src} alt={PAGES[open]!.title} className="w-full rounded-lg" />
          <Button className="mt-4 w-full" icon={Download} loading={busy === "png"} onClick={() => run("png", async () => save(await toBlob(pages[open]!.canvas), `${link.doc!.no}-${open + 1}.png`))}>ดาวน์โหลดใบนี้เป็นรูป</Button>
        </Modal>
      )}
      {signing && <SignModal onClose={() => setSigning(false)} onDone={async () => { setSigning(false); toast("ยื่นรับเอกสารแล้ว"); await reload(); }} />}
    </Card>
  );
}

function SignModal({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> }) {
  const { toast } = useFeedback();
  const ref = useRef<HTMLCanvasElement>(null);
  const last = useRef<[number, number] | null>(null);
  const [drawn, setDrawn] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const spot = (e: PointerEvent<HTMLCanvasElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    return [((e.clientX - box.left) / box.width) * 900, ((e.clientY - box.top) / box.height) * 300];
  };
  const draw = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const c = ref.current!.getContext("2d")!;
    const to = spot(e);
    c.strokeStyle = "#14308a";
    c.lineWidth = 7;
    c.lineCap = c.lineJoin = "round";
    c.beginPath();
    c.moveTo(...last.current);
    c.lineTo(...to);
    c.stroke();
    last.current = to;
    setDrawn(true);
  };
  const clear = () => {
    ref.current!.getContext("2d")!.clearRect(0, 0, 900, 300);
    setDrawn(false);
  };
  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/api/idcards/link/sign", "POST", { pin, signature: ref.current!.toDataURL("image/png") });
      await onDone();
    } catch (err) {
      toast((err as Error).message, "error");
      setPin("");
      setBusy(false);
    }
  }
  return (
    <Modal title="ลงลายมือชื่อรับเอกสาร" onClose={onClose} wide>
      <form className="space-y-4" onSubmit={send}>
        <p className="text-sm text-mute">วาดด้วยนิ้วหรือเมาส์ ใช้ลายมือชื่อของตัวละคร ไม่ต้องใช้ลายเซ็นจริง</p>
        <div className="relative">
          <canvas ref={ref} width={900} height={300} aria-label="ช่องวาดลายมือชื่อ" className="w-full cursor-crosshair touch-none rounded-xl bg-[#fbf8ee]"
            onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = spot(e); draw(e); }} onPointerMove={draw} onPointerUp={() => { last.current = null; }} onPointerCancel={() => { last.current = null; }} />
          <span className="pointer-events-none absolute inset-x-8 bottom-[22%] border-b-2 border-dashed border-[#8b8568]/60" aria-hidden />
        </div>
        <Button variant="ghost" icon={Eraser} disabled={!drawn} onClick={clear}>ล้างแล้ววาดใหม่</Button>
        <PinInput label="รหัสล็อกบัตร 6 หลัก" value={pin} onChange={setPin} />
        <Button type="submit" variant="primary" className="w-full" loading={busy} disabled={!drawn || pin.length < 6}>ยื่นรับเอกสาร</Button>
      </form>
    </Modal>
  );
}
