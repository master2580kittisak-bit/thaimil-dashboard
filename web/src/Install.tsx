/** หน้าติดตั้งแอป (ไม่ต้องเข้าสู่ระบบ): เลือกเครื่องให้เอง มีปุ่มโหลดและวิธีทีละขั้น */
import { Apple, ArrowLeft, Check, Download, Laptop, MonitorDown, ShieldCheck, Smartphone, SquarePlus, Terminal, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { encode } from "uqr";
import { currentOs, inApp, useBrowserInstall, type Os } from "./appShell";
import logo from "./assets/logo.webp";
import { Badge, Button, Segmented, useFeedback } from "./components";
import downloads from "./downloads.json";

const TABS: [Os, string, LucideIcon][] = [
  ["android", "Android", Smartphone],
  ["ios", "iPhone / iPad", Apple],
  ["windows", "Windows", MonitorDown],
  ["mac", "Mac", Laptop],
  ["linux", "Linux", Terminal],
];

const GUIDE: Record<Os, { title: string; steps: ReactNode[]; note?: string }> = {
  android: {
    title: "ติดตั้งบน Android",
    steps: [
      <>กดปุ่ม <b>โหลดแอป Android</b> แล้วเปิดไฟล์ที่โหลดเสร็จ</>,
      <>ถ้าเครื่องถามเรื่องแอปที่ไม่รู้จัก กด <b>การตั้งค่า</b> แล้วเปิด <b>อนุญาตจากแหล่งที่มานี้</b></>,
      <>กลับมากด <b>ติดตั้ง</b> แล้วเปิดแอป ทหารสยาม RTA</>,
    ],
    note: "ต้องมี Chrome ในเครื่อง Play Protect อาจเตือนเพราะแอปนี้ยังไม่ได้อยู่ใน Play Store ให้เช็กก่อนว่าโหลดจากหน้านี้ แล้วค่อยเลือกติดตั้งต่อ",
  },
  ios: {
    title: "ติดตั้งบน iPhone และ iPad",
    steps: [
      <>เปิดหน้านี้ด้วย <b>Safari</b> (เปิดจากใน Discord ให้กดรูปเข็มทิศก่อน)</>,
      <>กดปุ่มแชร์ รูปสี่เหลี่ยมมีลูกศรชี้ขึ้น</>,
      <>เลื่อนลงแล้วกด <b>เพิ่มไปยังหน้าจอโฮม</b> <SquarePlus className="inline size-4 align-text-bottom" aria-hidden /></>,
      <>กด <b>เพิ่ม</b> แล้วเปิดแอปจากหน้าจอโฮม</>,
    ],
    note: "iPhone ไม่ให้โหลดไฟล์แอปจากเว็บ วิธีนี้ได้ไอคอนและหน้าจอเต็มเหมือนแอป",
  },
  windows: {
    title: "ติดตั้งบน Windows",
    steps: [
      <>กดปุ่ม <b>โหลดแอป Windows</b> แล้วเปิดไฟล์ ThaharnSiam-Setup.exe</>,
      <>ถ้าขึ้นหน้าจอสีฟ้าว่า Windows ปกป้องพีซีของคุณ กด <b>ข้อมูลเพิ่มเติม</b> แล้วกด <b>เรียกใช้ต่อไป</b></>,
      <>กด <b>ติดตั้ง</b> เสร็จแล้วเปิดจากเดสก์ท็อปหรือเมนู Start</>,
    ],
    note: "ใช้ได้กับ Windows 10 และ 11 แบบ 64 บิต คำเตือนขึ้นเพราะไฟล์ยังไม่มีใบรับรองผู้พัฒนาแบบเสียเงิน ให้เช็กก่อนว่าโหลดจากหน้านี้",
  },
  mac: {
    title: "ติดตั้งบน Mac",
    steps: [
      <>เปิดหน้านี้ด้วย <b>Safari</b></>,
      <>เมนูด้านบน กด <b>ไฟล์</b> แล้วกด <b>เพิ่มไปยัง Dock</b></>,
      <>กด <b>เพิ่ม</b> แล้วเปิดแอปจาก Dock</>,
    ],
    note: "ต้องเป็น macOS Sonoma ขึ้นไป เครื่องเก่ากว่านั้นใช้ Chrome แล้วกดรูปติดตั้งที่ท้ายช่องที่อยู่เว็บ",
  },
  linux: {
    title: "ติดตั้งบน Linux และ Chromebook",
    steps: [
      <>เปิดหน้านี้ด้วย <b>Chrome</b> หรือ <b>Edge</b></>,
      <>กดรูปติดตั้งที่ท้ายช่องที่อยู่เว็บ</>,
      <>กด <b>ติดตั้ง</b> แล้วเปิดแอปจากรายการโปรแกรม</>,
    ],
  },
};

const megabytes = (bytes: number) => `${(bytes / 1048576).toFixed(1)} MB`;

function PhoneQr({ os }: { os: Os }) {
  const [size, path] = useMemo(() => {
    const code = encode(`${location.origin}/?page=install&os=${os}`, { ecc: "M", border: 2 });
    return [code.size, code.data.map((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")).join("")).join("")] as const;
  }, [os]);
  return (
    <div className="flex items-center gap-4 rounded-2xl bg-obsidian/60 p-4">
      <svg viewBox={`0 0 ${size} ${size}`} className="size-28 shrink-0 rounded-lg bg-white" shapeRendering="crispEdges" role="img" aria-label="QR เปิดหน้านี้ในมือถือ"><path d={path} fill="#000" /></svg>
      <p className="text-sm text-mute"><b className="block text-base text-ink">เปิดในมือถือ</b>สแกน QR นี้ด้วยกล้องมือถือ แล้วติดตั้งต่อในเครื่องนั้น</p>
    </div>
  );
}

export function Install({ onEnter }: { onEnter: () => void }) {
  const { toast } = useFeedback();
  const mine = currentOs();
  const [os, setOs] = useState<Os>(() => {
    const asked = new URLSearchParams(location.search).get("os") as Os | null;
    return asked && asked in GUIDE ? asked : mine;
  });
  const browserInstall = useBrowserInstall();
  useEffect(() => { document.title = "ติดตั้งแอป · ทหารสยาม | RTA"; }, []);

  const guide = GUIDE[os];
  const file = os === "android" ? downloads.android : os === "windows" ? downloads.windows : null;
  const phone = os === "android" || os === "ios";
  const onPhone = mine === "android" || mine === "ios";

  return (
    <main className="mx-auto min-h-dvh w-full max-w-4xl px-4 pb-12 pt-4 sm:pt-8">
      <Button variant="ghost" icon={ArrowLeft} data-sound="nav" className="-ml-3" onClick={onEnter}>เข้าเว็บ</Button>

      <header className="mt-2 flex flex-col items-center text-center sm:mt-4">
        <img src={logo} alt="ทหารสยาม | RTA" width={720} height={276} className="h-auto w-56 sm:w-72" />
        <h1 className="mt-3 text-3xl font-bold sm:text-4xl">ติดตั้งแอป</h1>
        <p className="mt-2 max-w-md text-balance text-mute">บัญชีเดียวกับเว็บ และได้ของใหม่พร้อมเว็บทุกครั้ง โดยไม่ต้องโหลดแอปใหม่</p>
        {inApp && <div className="mt-3"><Badge tone="ok" icon={Check}>คุณเปิดจากแอปอยู่แล้ว</Badge></div>}
      </header>

      <div className="mt-7 sm:text-center">
        <Segmented label="เลือกเครื่องที่จะติดตั้ง" items={TABS} value={os} onChange={setOs} />
      </div>

      <section className="card mt-4 grid gap-6 p-5 sm:p-8 md:grid-cols-[1fr_17rem]" aria-live="polite">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">{guide.title}</h2>
          <ol className="mt-5 space-y-4">
            {guide.steps.map((step, i) => (
              <li key={i} className="flex gap-3.5">
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-gold font-mono text-sm font-bold text-obsidian">{i + 1}</span>
                <p className="min-w-0 pt-1 leading-relaxed">{step}</p>
              </li>
            ))}
          </ol>
          {guide.note && <p className="mt-6 border-t border-white/10 pt-4 text-sm text-mute">{guide.note}</p>}
        </div>

        <div className="flex flex-col gap-3 max-md:order-first">
          <img src="/icons/icon-192.png" alt="" width={192} height={192} className="mx-auto mb-1 size-28 md:size-36" />
          {file && (
            <>
              <a href={file.url} download className="btn-solid inline-flex min-h-13 items-center justify-center gap-2 rounded-xl bg-gold px-4 font-semibold text-obsidian transition hover:brightness-110 active:scale-[0.98]">
                <Download className="size-5" aria-hidden /> โหลดแอป {os === "android" ? "Android" : "Windows"}
              </a>
              <p className="text-center text-xs text-mute">รุ่น {file.version} ขนาด {megabytes(file.bytes)}</p>
            </>
          )}
          {os === mine && !inApp && browserInstall && (
            <Button variant={file ? "secondary" : "gold"} icon={SquarePlus} className="w-full"
              onClick={async () => { if (await browserInstall()) toast("ติดตั้งแล้ว เปิดแอปจากหน้าจอหลักได้เลย"); }}>
              {file ? "หรือติดตั้งจากเบราว์เซอร์" : "ติดตั้งเลย"}
            </Button>
          )}
          {phone && !onPhone && <PhoneQr os={os} />}
        </div>
      </section>

      <details className="card mt-4 p-5 text-sm">
        <summary className="flex cursor-pointer items-center gap-2 font-medium"><ShieldCheck className="size-4.5 text-emerald-tac" aria-hidden /> เช็กว่าไฟล์เป็นของแท้</summary>
        <p className="mt-3 text-mute">โหลดจากหน้านี้หรือห้องโหลดแอปใน Discord ของเราเท่านั้น ถ้ามีคนส่งไฟล์ให้ทางอื่น ห้ามติดตั้ง ใครอยากเทียบไฟล์เอง ใช้ค่า SHA-256 นี้</p>
        <dl className="mt-3 space-y-2">
          {([["Android", downloads.android], ["Windows", downloads.windows]] as const).map(([name, d]) => (
            <div key={name}><dt className="text-mute">{name}</dt><dd className="break-all font-mono text-xs">{d.sha256}</dd></div>
          ))}
        </dl>
      </details>
    </main>
  );
}
