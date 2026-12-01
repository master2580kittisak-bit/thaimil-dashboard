import { ArrowRight, ShieldCheck } from "lucide-react";
import { Notice } from "./components";
import { VersionBadge } from "./VersionBadge";

const DiscordMark = () => (
  <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
    <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.2a18.3 18.3 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4a12.9 12.9 0 0 1-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.1-.8-9.6-3.6-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" />
  </svg>
);

export function Login({ error }: { error: string }) {
  return (
    <main className="relative grid min-h-dvh place-items-center overflow-hidden p-5">
      <div className="radar pointer-events-none absolute inset-0" aria-hidden />
      <div className="pointer-events-none absolute left-1/2 top-1/2 size-[56rem] -translate-x-1/2 -translate-y-1/2" aria-hidden>
        <div className="radar-rings absolute inset-0 rounded-full" />
        <div className="radar-beam absolute inset-24 animate-sweep rounded-full" />
      </div>

      <div className="card orbit relative w-full max-w-sm animate-pop !rounded-[2rem] p-8 text-center backdrop-blur-xl">
        <div className="float mx-auto grid size-20 place-items-center rounded-3xl border border-gold/40 bg-gradient-to-br from-gold/30 to-gold/5 shadow-[0_0_45px_-6px_rgb(242_199_92/0.65)]">
          <ShieldCheck className="size-10 text-gold" aria-hidden />
        </div>
        <h1 className="text-gradient mt-6 text-4xl font-bold tracking-tight">ชีวิตทหารไทย</h1>
        <p className="mt-1 text-sm text-mute">ศูนย์บัญชาการสมาชิก</p>
        {error && <Notice tone="danger">{error}</Notice>}
        <a
          href="/auth/discord"
          className="sheen group mt-8 flex min-h-14 items-center justify-center gap-3 rounded-2xl bg-gradient-to-r from-[#5865F2] to-[#7c6cff] px-5 py-3 font-semibold text-white shadow-xl shadow-[#5865F2]/40 transition hover:-translate-y-1 hover:brightness-110 active:scale-95"
        >
          <DiscordMark />
          เข้าสู่ระบบด้วย Discord
          <ArrowRight className="size-4 transition group-hover:translate-x-1" aria-hidden />
        </a>
        <p className="mt-5 text-xs text-mute">ใช้บัญชี Discord เดียวกับที่อยู่ในเซิร์ฟเวอร์ของแมพ</p>
      </div>
      <VersionBadge className="absolute bottom-3 right-4" />
    </main>
  );
}
