/** หน้าแรกของเว็บ (ไม่ต้องเข้าสู่ระบบ): ภาพที่ระลึกศาลกรมหลวงชุมพรเขตอุดมศักดิ์ ดูและดาวน์โหลดได้ */
import { ArrowRight, ChevronLeft, ChevronRight, Download, LogIn, MapPin, Smartphone } from "lucide-react";
import { inApp } from "./appShell";
import { useEffect, useRef, useState } from "react";
import logo from "./assets/logo.webp";
import { cx } from "./components";
import { play } from "./sound";
import photos from "./shrinePhotos.json";
import "./shrineFrame.css";
import "./shrine.css";

export const PLACE_URL = "https://www.roblox.com/games/114135794069192";
const file = (id: string, kind: string) => `/shrine/${id}${kind}`;

/** ลายมุมกรอบ (scripts/souvenir.py อ่านเส้นนี้ไปใช้ด้วย) */
const CORNER = "M4 96V22L22 4H96M12 74V28L28 12H74M20 52V32L32 20H52M34 27l7 7-7 7-7-7z";

const FLAGS = ["#d8343a", "#f2c230", "#f4efe0", "#2f8f4e", "#3f63c4"];
/** ธงราวแบบบนเรือในแมพ */
function Bunting() {
  const n = 26;
  const y = (t: number) => 6 + 4 * 46 * t * (1 - t);
  return (
    <svg className="shrine-flags" viewBox="0 0 1200 96" preserveAspectRatio="xMidYMin slice" aria-hidden>
      <path d="M0 6Q600 98 1200 6" fill="none" stroke="#e9c879" strokeOpacity=".5" strokeWidth="1.5" />
      {Array.from({ length: n }, (_, i) => {
        const t = (i + 0.5) / n;
        const x = t * 1200;
        return (
          <g key={i} transform={`translate(${x} ${y(t)}) rotate(${(0.5 - t) * 17})`}>
            <path d={i % 2 ? "M-9 0H9L0 24z" : "M-9 0H9V19H-9z"} fill={FLAGS[i % 5]} style={{ animationDelay: `${(i % 7) * -0.45}s` }} />
          </g>
        );
      })}
    </svg>
  );
}

export function Shrine({ signedIn, onEnter }: { signedIn: boolean; onEnter: () => void }) {
  const [index, setIndex] = useState(0);
  const photo = photos[index]!;
  const thumbs = useRef<HTMLDivElement>(null);
  const touch = useRef<[number, number] | null>(null);
  const move = (step: number) => {
    play("nav");
    setIndex((i) => (i + step + photos.length) % photos.length);
  };

  useEffect(() => {
    document.title = "ศาลกรมหลวงชุมพรเขตอุดมศักดิ์ · ทหารสยาม | RTA";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") move(-1);
      if (e.key === "ArrowRight") move(1);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => {
    // เลื่อนเฉพาะแถบรูปเล็ก ไม่ขยับทั้งหน้า
    const bar = thumbs.current!;
    const el = bar.children[index] as HTMLElement;
    bar.scrollTo({ left: el.offsetLeft - (bar.clientWidth - el.clientWidth) / 2, behavior: "smooth" });
    // โหลดรูปถัดไปรอไว้ กดแล้วขึ้นทันที
    const next = new Image();
    next.srcset = srcSet(photos[(index + 1) % photos.length]!.id);
    next.sizes = SIZES;
  }, [index]);

  return (
    <div className="shrine">
      <Bunting />
      <header className="shrine-top">
        <img src={logo} alt="ทหารสยาม | RTA" width={720} height={276} />
        {!inApp && <a className="shrine-btn ml-auto" href="/?page=install" data-sound="nav" aria-label="ติดตั้งแอป"><Smartphone aria-hidden /> <span className="max-sm:hidden">ติดตั้งแอป</span></a>}
        <button type="button" data-sound="nav" className="shrine-btn" onClick={onEnter}>
          {signedIn ? <>ไปหน้าหลัก <ArrowRight aria-hidden /></> : <><LogIn aria-hidden /> เข้าสู่ระบบ</>}
        </button>
      </header>

      <main>
        <div className="shrine-head">
          <h1>ศาลกรมหลวงชุมพร<wbr />เขตอุดมศักดิ์</h1>
          <p>สถานที่ใหม่ในแมพ ทหารสยาม | RTA เก็บภาพวันแรกไว้เป็นที่ระลึก เลือกภาพที่ชอบแล้วดาวน์โหลดพร้อมกรอบได้เลย</p>
        </div>

        <section className="shrine-stage" aria-label="ภาพที่ระลึก" aria-roledescription="สไลด์"
          onTouchStart={(e) => { touch.current = e.touches.length === 1 ? [e.touches[0]!.clientX, e.touches[0]!.clientY] : null; }}
          onTouchEnd={(e) => {
            if (!touch.current) return;
            const dx = e.changedTouches[0]!.clientX - touch.current[0];
            const dy = e.changedTouches[0]!.clientY - touch.current[1];
            touch.current = null;
            if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx > 0 ? -1 : 1);
          }}>
          <figure className="keep">
            <div className="keep-frame">
              <div className="keep-line" />
              {[0, 1, 2, 3].map((i) => <svg key={i} className="keep-corner" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden><path d={CORNER} /></svg>)}
              <img key={photo.id} className="keep-photo shrine-in" srcSet={srcSet(photo.id)} sizes={SIZES} src={file(photo.id, "-1600.webp")} width={1920} height={1009} alt={photo.title} fetchPriority="high" />
              <figcaption className="keep-plate" aria-live="polite">
                <b>ศาลกรมหลวงชุมพรเขตอุดมศักดิ์</b>
                <span>{photo.title}</span>
                <small>ที่ระลึก 22 ธันวาคม 2569 · ทหารสยาม | RTA</small>
              </figcaption>
            </div>
          </figure>
        </section>

        <div className="shrine-actions">
          <button type="button" data-sound="none" className="shrine-btn shrine-step" aria-label="ภาพก่อนหน้า" onClick={() => move(-1)}><ChevronLeft aria-hidden /></button>
          <a className="shrine-btn shrine-main" href={file(photo.id, ".jpg")} download={`ศาลกรมหลวงชุมพร-${photo.id}.jpg`} onClick={() => play("success")}><Download aria-hidden /> ดาวน์โหลดภาพนี้</a>
          <button type="button" data-sound="none" className="shrine-btn shrine-step" aria-label="ภาพถัดไป" onClick={() => move(1)}><ChevronRight aria-hidden /></button>
        </div>

        <div ref={thumbs} className="shrine-thumbs no-bar" role="group" aria-label="เลือกภาพ">
          {photos.map((p, i) => (
            <button key={p.id} type="button" data-sound="nav" aria-label={`ภาพที่ ${i + 1} ${p.title}`} aria-pressed={i === index} onClick={() => setIndex(i)} className={cx(i === index && "is-on")}>
              <img src={file(p.id, "-320.webp")} alt="" width={320} height={168} />
            </button>
          ))}
        </div>

        <a className="shrine-map" href={PLACE_URL} target="_blank" rel="noreferrer"><MapPin aria-hidden /> เข้าแมพไปเยี่ยมชมศาล</a>
      </main>
    </div>
  );
}

const SIZES = "(min-width: 1100px) 940px, 90vw";
const srcSet = (id: string) => `${file(id, "-800.webp")} 800w, ${file(id, "-1600.webp")} 1600w`;
