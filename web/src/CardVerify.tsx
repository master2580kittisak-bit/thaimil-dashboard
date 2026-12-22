/** ผลสแกน QR บนบัตร (ไม่ต้องเข้าสู่ระบบ): บัตรจริงไหม ของใคร ยังใช้ได้ไหม */
import { BadgeCheck, CircleAlert, CircleX, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import logo from "./assets/logo.webp";
import { api, ApiError } from "./api";
import { Badge, Button } from "./components";
import { cardDate, CARD_STATUS, KIND_NAME, type CardKind, type CardView } from "./IdCardFace";

interface Scan { kind: CardKind; status: CardView["status"]; name: string; rank: string | null; roblox: string | null; expiresAt: string; verified: boolean }

export function CardVerify({ token, onEnter }: { token: string; onEnter: () => void }) {
  const [card, setCard] = useState<Scan | null>(null);
  const [error, setError] = useState<{ text: string; missing: boolean } | null>(null);
  useEffect(() => {
    document.title = "ตรวจบัตร · ทหารสยาม | RTA";
    api<Scan>(`/api/idcards/scan/${encodeURIComponent(token)}`).then(setCard, (e) => setError({ text: e.message, missing: e instanceof ApiError && (e.status === 404 || e.status === 400) }));
  }, [token]);
  const ok = card?.status === "active";
  return (
    <main className="grid min-h-dvh place-items-center p-4">
      <div className="card w-full max-w-md p-6 text-center">
        <img src={logo} alt="ทหารสยาม | RTA" width={720} height={276} className="mx-auto h-auto w-40" />
        {!card && !error && <LoaderCircle className="mx-auto my-14 size-10 animate-spin text-gold" aria-label="กำลังตรวจบัตร" />}
        {error && (
          <div role="alert">
            <CircleX className="mx-auto mt-6 size-16 text-danger" aria-hidden />
            <h1 className="mt-3 text-2xl font-bold">{error.missing ? "ไม่พบบัตรนี้ในทะเบียน" : "ตรวจบัตรไม่สำเร็จ"}</h1>
            <p className="mt-1 text-sm text-mute">{error.missing ? "อาจเป็นบัตรปลอม หรือบัตรใบเก่าที่ทำใหม่ไปแล้ว" : error.text}</p>
          </div>
        )}
        {card && (
          <div role="status">
            <div className={`mt-5 flex items-center justify-center gap-2 text-2xl font-bold ${ok ? "text-emerald-tac" : "text-amber-tac"}`}>
              {ok ? <BadgeCheck className="size-8" aria-hidden /> : <CircleAlert className="size-8" aria-hidden />}
              <h1>{ok ? "บัตรจริง ใช้งานได้" : `บัตรจริง แต่${CARD_STATUS[card.status]}`}</h1>
            </div>
            <img src={`/api/idcards/scan/${token}/photo`} alt="รูปบนบัตร" className={`mx-auto mt-5 aspect-[4/5] w-36 rounded-2xl object-cover ring-2 ${card.kind === "main" ? "ring-gold" : "ring-[#9aa3ff]"}`} />
            <p className="mt-4 break-words text-xl font-semibold">{card.name}</p>
            <p className="text-sm text-mute">{KIND_NAME[card.kind]}</p>
            {card.verified && <div className="mt-2"><Badge tone="ok" icon={BadgeCheck}>เชื่อม Discord แล้ว</Badge></div>}
            <dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-white/10 pt-4 text-left text-sm">
              <dt className="text-mute">ยศ</dt><dd className="text-right font-medium">{card.rank ?? "ยังไม่มียศ"}</dd>
              <dt className="text-mute">Roblox</dt><dd className="text-right font-medium">{card.roblox ?? "-"}</dd>
              <dt className="text-mute">หมดอายุ</dt><dd className="text-right font-medium">{cardDate(card.expiresAt)}</dd>
            </dl>
          </div>
        )}
        <p className="mt-5 text-xs text-mute">บัตรในเกม ไม่ใช่บัตรราชการ</p>
        <Button className="mt-4 w-full" onClick={onEnter}>ไปหน้าหลักของเว็บ</Button>
      </div>
    </main>
  );
}
