/** หน้าตาบัตรประจำตัว ใช้ร่วมกันทั้งหน้าทำบัตรและหน้าตรวจบัตร */
import { ShieldCheck } from "lucide-react";
import { useMemo, useState, type PointerEvent } from "react";
import { encode } from "uqr";
import logo from "./assets/logo.webp";
import "./idcard.css";
import { cx, type Tone } from "./components";

export type CardKind = "main" | "discord";
export interface CardView {
  id: number;
  kind: CardKind;
  status: "making" | "active" | "expired" | "revoked" | "suspended" | "frozen";
  firstName: string;
  lastName: string;
  birthDate: string | null;
  gender: string;
  blood: string;
  province: string;
  rank: string | null;
  team: string | null;
  roblox: string | null;
  discordName: string;
  memberSince: string | null;
  photo: number;
  requestedAt: string;
  readyAt: string;
  expiresAt: string;
  revokeNote: string;
  freezeNote: string;
  /** ลงลายมือชื่อรับเอกสารเชื่อม Discord แล้ว */
  verified: boolean;
}
export const KIND_NAME: Record<CardKind, string> = { main: "บัตรประจำตัว (หลัก)", discord: "บัตรประจำตัวดิสคอร์ด" };
export const CARD_STATUS = { making: "กำลังทำบัตร", active: "ใช้งานได้", expired: "หมดอายุ", revoked: "ถูกยกเลิก", suspended: "บัญชีถูกระงับ", frozen: "ถูกอายัด" } as const;
export const CARD_TONE: Record<CardView["status"], Tone> = { making: "warn", active: "ok", expired: "warn", revoked: "danger", suspended: "danger", frozen: "danger" };
export const photoOf = (c: CardView) => `/api/idcards/${c.id}/photo?v=${c.photo}`;

export const HIDDEN = "9 •••• ••••• •• •";
export const spaced = (n: string) => n.replace(/^(.)(.{4})(.{5})(..)(.)$/, "$1 $2 $3 $4 $5");
/** วันเกิดเป็นวันที่ล้วน ห้ามให้เขตเวลาเลื่อนวัน */
export const cardDate = (v: string | null) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString("th-TH", { day: "numeric", month: "short", year: "numeric" }) : "-");

/** ลายเส้นนิรภัย: คลื่นซ้อนเหลื่อมเฟสกัน */
export const WAVES = Array.from({ length: 22 }, (_, i) => {
  let d = "";
  for (let x = 0; x <= 400; x += 10) {
    const y = 126 + Math.sin(x / 46 + i * 0.16) * (14 + i * 4.6) + Math.sin(x / 19 - i * 0.3) * 7;
    d += `${x ? "L" : "M"}${x} ${y.toFixed(1)}`;
  }
  return d;
}).join("");
const ROSETTE = Array.from({ length: 24 }, (_, i) => i * 7.5);
const Lines = () => (
  <svg className="idc-lines" viewBox="0 0 400 252" preserveAspectRatio="none" fill="none" stroke="currentColor" strokeWidth="0.45" aria-hidden>
    <path d={WAVES} />
    <g transform="translate(338 176)">{ROSETTE.map((a) => <ellipse key={a} rx="62" ry="21" transform={`rotate(${a})`} />)}</g>
  </svg>
);

const Field = ({ label, value, wide }: { label: string; value: string | null | undefined; wide?: boolean }) => (
  <div className={wide ? "w2" : undefined}><span className="idc-label">{label}</span><b title={value ?? undefined}>{value || "-"}</b></div>
);

/** QR ตรวจบัตรหลังบัตร กดดูด้านหลังแล้วสแกนได้เลย */
function BackQr({ url }: { url: string }) {
  const [size, path] = useMemo(() => {
    const { size, data } = encode(url, { ecc: "M", border: 3 });
    return [size, data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("")] as const;
  }, [url]);
  return <svg className="idc-qr" viewBox={`0 0 ${size} ${size}`} shapeRendering="crispEdges" role="img" aria-label="QR สำหรับตรวจบัตร"><path d={path} /></svg>;
}

export function IdCard({ card, photo, number, flipped, fresh, qr }: { card: Omit<CardView, "id" | "photo">; photo: string | null; number?: string | null; flipped?: boolean; fresh?: boolean; qr?: string }) {
  const [light, setLight] = useState<Record<string, string>>({});
  const main = card.kind === "main";
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    setLight({ "--shine": `${Math.round(100 - x * 100)}%`, "--turn": `${Math.round(x * 220)}deg` });
  };
  const head = (
    <div className="idc-head">
      <img src={logo} alt="" />
      <span><b>{main ? "บัตรประจำตัวทหารสยาม" : "บัตรประจำตัวดิสคอร์ด"}</b><small>{main ? "SIAM SOLDIER ID" : "SIAM DISCORD ID"}</small></span>
      <span className="idc-holo" aria-hidden><ShieldCheck /></span>
    </div>
  );
  return (
    <div className={cx("idc", !main && "idc-discord", fresh && "is-new")} style={light} onPointerMove={move}>
      <div className={cx("idc-flip", flipped && "is-back")}>
        <article className="idc-face" aria-hidden={flipped} aria-label={KIND_NAME[card.kind]}>
          <Lines />
          {head}
          <div className="idc-photo">{photo ? <img src={photo} alt="รูปบนบัตร" /> : <span>ยังไม่มีรูป</span>}</div>
          <div className="idc-main">
            <span className="idc-id"><span className="idc-label">เลขประจำตัว</span>
            <span className="idc-number">{number ? spaced(number) : <span aria-label="เลขบัตรถูกปิดไว้">{HIDDEN}</span>}</span></span>
            <span className="idc-name">{main ? `${card.firstName} ${card.lastName}`.trim() || "ชื่อ นามสกุล" : card.discordName}</span>
            <div className="idc-fields">
              {main ? (
                <>
                  <Field label="วันเกิด" value={cardDate(card.birthDate)} />
                  <Field label="เพศ" value={card.gender} />
                  <Field label="หมู่เลือด" value={card.blood} />
                  <Field label="ยศ" value={card.rank ?? "ยังไม่มียศ"} wide />
                  <Field label="ภูมิลำเนา" value={card.province} wide />
                  <Field label="สังกัด" value={card.team ?? "ยังไม่มีสังกัด"} wide />
                  <Field label="Roblox" value={card.roblox} wide />
                </>
              ) : (
                <>
                  <Field label="ยศ" value={card.rank ?? "ยังไม่มียศ"} wide />
                  <Field label="Roblox" value={card.roblox} wide />
                  <Field label="สังกัด" value={card.team ?? "ยังไม่มีสังกัด"} wide />
                  <Field label="สถานะ" value="สมาชิก" wide />
                  <Field label="เข้าเซิร์ฟเวอร์เมื่อ" value={cardDate(card.memberSince)} wide />
                </>
              )}
            </div>
          </div>
          <div className="idc-foot">
            <span><span className="idc-label">วันออกบัตร</span><b>{cardDate(card.requestedAt)}</b></span>
            <span><span className="idc-label">วันหมดอายุ</span><b>{cardDate(card.expiresAt)}</b></span>
            <span className="idc-only">ใช้ในเกมเท่านั้น</span>
          </div>
          <span className="idc-shine" aria-hidden />
          {(card.status !== "active" && card.status !== "making") && <span className="idc-stamp">{CARD_STATUS[card.status]}</span>}
        </article>
        <article className="idc-face idc-back" aria-hidden={!flipped} aria-label="ด้านหลังบัตร">
          <Lines />
          {head}
          {qr && <BackQr url={qr} />}
          <ul className={cx("idc-rules", qr && "has-qr")}>
            <li>ใช้แสดงตัวในแมพและ Discord ของทหารสยาม | RTA เท่านั้น</li>
            <li>ไม่ใช่บัตรราชการ ใช้ยืนยันตัวตนในชีวิตจริงไม่ได้</li>
            <li>เลขบัตรเป็นความลับ เปิดได้ด้วยรหัสของเจ้าของ หรือผู้บัญชาการ 800+</li>
            <li>ห้ามบอกรหัส 6 หลักกับใคร แม้แต่ทีมงาน</li>
            <li>ผู้บังคับบัญชาอายัดหรือยกเลิกบัตรที่ไม่เหมาะสมได้</li>
          </ul>
          <div className="idc-foot">
            <span><span className="idc-label">ออกโดย</span><b>สำนักทะเบียนทหารสยาม</b></span>
            <span className="idc-only">ใช้ในเกมเท่านั้น</span>
          </div>
          <span className="idc-shine" aria-hidden />
        </article>
      </div>
    </div>
  );
}
