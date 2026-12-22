/** หน้าเข้าสู่ระบบ: ชื่อ Roblox + รหัสผ่านของเว็บ หรือ Discord */
import { ArrowLeft, Copy, ExternalLink, Eye, EyeOff, LogIn, Smartphone } from "lucide-react";
import { useState, type ComponentProps, type FormEvent, type ReactNode } from "react";
import { api } from "./api";
import { inApp } from "./appShell";
import logo from "./assets/logo.webp";
import mascot from "./assets/mascot.webp";
import paradeSmall from "./assets/parade-sm.webp";
import parade from "./assets/parade.webp";
import { Button, cx, inputClass, Notice, useFeedback } from "./components";
import { PasskeyLogin } from "./Passkey";
import { VersionBadge } from "./VersionBadge";

export const DiscordMark = ({ className = "size-5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.6 1.2a18.3 18.3 0 0 0-5.6 0L8.6 3a19.7 19.7 0 0 0-4.9 1.5C.6 9.1-.3 13.6.1 18a19.9 19.9 0 0 0 6 3l1.3-2.1a12.9 12.9 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4a12.9 12.9 0 0 1-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.1-.8-9.6-3.6-13.6ZM8 15.3c-1.2 0-2.2-1.1-2.2-2.4S6.8 10.5 8 10.5s2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm8 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" />
  </svg>
);

interface Pending {
  robloxId: string;
  username: string;
  code: string;
  expiresAt: string;
}

// มือถือสลับไปแอป Roblox แล้วกลับมา หน้าเว็บอาจโหลดใหม่ จึงจำขั้นที่ค้างไว้
const PENDING_KEY = "roblox-login";
function readPending(): Pending | null {
  try {
    const p = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? "null") as Pending | null;
    return p && new Date(p.expiresAt).getTime() > Date.now() ? p : null;
  } catch {
    return null;
  }
}
function storePending(p: Pending | null) {
  try {
    if (p) sessionStorage.setItem(PENDING_KEY, JSON.stringify(p));
    else sessionStorage.removeItem(PENDING_KEY);
  } catch {
    // เก็บไม่ได้ก็ยังใช้งานต่อได้ ถ้าไม่โหลดหน้าใหม่
  }
}

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <label className="block">
    <span className="mb-1.5 block text-sm font-medium">{label}</span>
    {children}
  </label>
);

// 16px กัน iPhone ซูมหน้าเองตอนแตะช่องกรอก
const field = cx(inputClass, "min-h-12 !text-base");

const UsernameInput = (props: ComponentProps<"input">) => (
  <input
    {...props}
    name="username"
    autoComplete="username"
    autoCapitalize="none"
    autoCorrect="off"
    spellCheck={false}
    required
    pattern="\s*[A-Za-z0-9_]{3,20}\s*"
    title="Username ของ Roblox 3 ถึง 20 ตัว (อังกฤษ ตัวเลข และ _)"
    className={field}
  />
);

function PasswordInput(props: ComponentProps<"input">) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={show ? "text" : "password"} maxLength={128} required className={cx(field, "pr-12")} />
      <button
        type="button"
        onClick={() => setShow(!show)}
        aria-label={show ? "ซ่อนรหัสผ่าน" : "แสดงรหัสผ่าน"}
        className="absolute inset-y-0 right-0 grid w-12 place-items-center rounded-xl text-mute hover:text-ink"
      >
        {show ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </span>
  );
}

const Step = ({ n, title, children }: { n: number; title: string; children?: ReactNode }) => (
  <li className="flex gap-3">
    <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white/10 text-xs font-semibold">{n}</span>
    <div className="min-w-0 flex-1">
      <p className="text-sm font-medium">{title}</p>
      {children}
    </div>
  </li>
);

export function Login({ error: initialError, onDone }: { error: string; onDone: () => void }) {
  const [pending, setPending] = useState(readPending);
  const [view, setView] = useState<"login" | "name" | "code">(pending ? "code" : "login");
  const [username, setUsername] = useState(pending?.username ?? "");
  const [password, setPassword] = useState("");
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();

  function go(next: typeof view) {
    setView(next);
    setPassword("");
    setError("");
    if (next !== "code") {
      setPending(null);
      storePending(null);
    }
  }

  const submit = (work: () => Promise<void>) => async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  };

  const login = submit(async () => {
    await api("/auth/roblox/login", "POST", { username: username.trim(), password });
    onDone();
  });
  const start = submit(async () => {
    const next = await api<Pending>("/auth/roblox/start", "POST", { username: username.trim() });
    go("code");
    setPending(next);
    storePending(next);
  });
  const finish = submit(async () => {
    await api("/auth/roblox/finish", "POST", { password });
    storePending(null);
    onDone();
  });

  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(code);
      toast("คัดลอกรหัสแล้ว");
    } catch {
      toast("คัดลอกไม่ได้ กดค้างที่รหัสเพื่อคัดลอกเอง", "error");
    }
  }

  const back = (
    <button type="button" onClick={() => go("login")} className="-ml-1 mb-3 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-1 text-sm text-mute hover:text-ink">
      <ArrowLeft className="size-4" aria-hidden /> กลับไปหน้าเข้าสู่ระบบ
    </button>
  );
  const alert = error && <Notice tone="danger">{error}</Notice>;

  return (
    <main className="relative grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[30rem_1fr] lg:grid-rows-1 lg:p-6">
      <picture>
        <source media="(min-width: 640px)" srcSet={parade} />
        <img src={paradeSmall} alt="" className="absolute inset-x-0 top-0 h-72 w-full object-cover object-[50%_35%] lg:h-full lg:object-center" />
      </picture>
      <div className="absolute inset-x-0 top-0 h-72 bg-gradient-to-t from-obsidian via-transparent to-transparent lg:hidden" aria-hidden />

      <div className="relative row-start-2 mt-36 flex flex-col px-5 pb-6 lg:row-start-1 lg:mt-0 lg:animate-rise lg:rounded-3xl lg:bg-obsidian/96 lg:px-10 lg:shadow-2xl">
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col lg:justify-center">
          <img src={logo} alt="ทหารสยาม | RTA" width={720} height={276} className="mx-auto h-auto w-72 lg:mt-6 lg:w-80" />

          {view !== "code" && (
            <div className="mt-5 grid grid-cols-2 gap-1 rounded-2xl bg-panel p-1" role="group" aria-label="เลือกวิธีเข้าใช้งาน">
              {([["login", "เข้าสู่ระบบ"], ["name", "สมัครหรือลืมรหัส"]] as const).map(([id, text]) => (
                <button key={id} type="button" data-sound="nav" aria-pressed={view === id} onClick={() => go(id)}
                  className={cx("min-h-11 rounded-xl px-2 text-sm transition-colors", view === id ? "bg-raised font-semibold text-ink" : "text-mute hover:text-ink")}>
                  {text}
                </button>
              ))}
            </div>
          )}

          {view === "login" && (
            <>
              <h1 className="sr-only">เข้าสู่ระบบ</h1>
              {alert}
              <div className="mt-4">
                <PasskeyLogin onDone={onDone} onError={setError} />
              </div>
              <form onSubmit={login} className="mt-4 space-y-4">
                <Field label="ชื่อผู้ใช้ Roblox (Username)">
                  <UsernameInput value={username} onChange={(e) => setUsername(e.target.value)} />
                </Field>
                <Field label="รหัสผ่านของเว็บนี้">
                  <PasswordInput name="password" aria-label="รหัสผ่านของเว็บนี้" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
                </Field>
                <Button type="submit" variant="primary" icon={LogIn} loading={busy} className="min-h-12 w-full !text-base">เข้าสู่ระบบ</Button>
              </form>
              <div className="my-4 flex items-center gap-3 text-sm text-mute" aria-hidden>
                <span className="h-px flex-1 bg-white/10" />หรือ<span className="h-px flex-1 bg-white/10" />
              </div>
              <a href="/auth/discord" className="flex min-h-12 items-center justify-center gap-2.5 rounded-xl bg-[#5865F2] px-4 font-semibold text-white transition hover:brightness-110 active:scale-[0.98]">
                <DiscordMark /> เข้าสู่ระบบด้วย Discord
              </a>
              <p className="mt-3 text-sm text-mute">เคยใช้เว็บนี้ด้วย Discord แล้ว ให้เข้าด้วย Discord เหมือนเดิม แล้วตั้งรหัสผ่านได้ในหน้าโปรไฟล์</p>
            </>
          )}

          {view === "name" && (
            <div className="mt-5">
              <div className="flex items-end gap-3">
                <div className="min-w-0 flex-1 pb-1">
                  <h1 className="text-2xl font-bold">สมัครหรือตั้งรหัสใหม่</h1>
                  <p className="mt-1 text-sm text-mute">ยืนยันว่าเป็นเจ้าของบัญชี Roblox ใช้เวลาไม่กี่นาที</p>
                </div>
                <img src={mascot} alt="" className="h-24 w-auto shrink-0" />
              </div>
              {alert}
              <form onSubmit={start} className="mt-4 space-y-4">
                <Field label="ชื่อผู้ใช้ Roblox (Username)">
                  <UsernameInput value={username} onChange={(e) => setUsername(e.target.value)} />
                </Field>
                <Button type="submit" variant="primary" loading={busy} className="min-h-12 w-full !text-base">ขอรหัสยืนยัน</Button>
              </form>
              <p className="mt-3 text-sm text-mute">เคยใช้เว็บนี้ด้วย Discord แต่ยังไม่ได้เชื่อม Roblox ให้เข้าด้วย Discord ก่อน จะได้ไม่มีบัญชีซ้ำ</p>
            </div>
          )}

          {view === "code" && pending && (
            <div className="mt-4">
              {back}
              <h1 className="text-2xl font-bold">ยืนยันบัญชี {pending.username}</h1>
              <form onSubmit={finish} className="mt-4">
                <ol className="space-y-5">
                  <Step n={1} title="คัดลอกรหัสนี้">
                    <div className="mt-2 flex items-center gap-2 rounded-xl border border-sky-tac/40 bg-sky-tac/8 p-2 pl-3.5">
                      <code className="min-w-0 flex-1 select-all break-words font-mono text-base font-semibold">{pending.code}</code>
                      <Button icon={Copy} onClick={() => copy(pending.code)}>คัดลอก</Button>
                    </div>
                  </Step>
                  <Step n={2} title="วางในช่อง About ของโปรไฟล์ Roblox แล้วกด Save">
                    <a
                      href={`https://www.roblox.com/users/${pending.robloxId}/profile`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-sky-tac underline-offset-4 hover:underline"
                    >
                      เปิดโปรไฟล์ Roblox <ExternalLink className="size-3.5" aria-hidden />
                    </a>
                  </Step>
                  <Step n={3} title="ตั้งรหัสผ่านสำหรับเว็บนี้">
                    <input type="hidden" name="username" autoComplete="username" value={pending.username} />
                    <div className="mt-2">
                      <PasswordInput
                        name="new-password"
                        autoComplete="new-password"
                        aria-label="รหัสผ่านใหม่"
                        minLength={8}
                        placeholder="อย่างน้อย 8 ตัว"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                      />
                    </div>
                    <p className="mt-1.5 text-sm text-mute">ห้ามใช้รหัสเดียวกับ Roblox ทีมงานจะไม่ขอรหัสผ่านจากคุณ</p>
                  </Step>
                </ol>
                {alert}
                <Button type="submit" variant="primary" loading={busy} className="mt-5 min-h-12 w-full !text-base">ตรวจและเข้าสู่ระบบ</Button>
              </form>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 text-sm text-mute">
                <span>รหัสใช้ได้ถึง {new Date(pending.expiresAt).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit" })} น.</span>
                <button type="button" onClick={() => go("name")} className="min-h-10 font-medium text-sky-tac underline-offset-4 hover:underline">ขอรหัสใหม่</button>
              </div>
              <p className="mt-1 text-sm text-amber-tac">ถ้ามีคนส่งรหัสนี้มาให้คุณวาง อย่าทำ เขาจะเข้าบัญชีของคุณได้</p>
            </div>
          )}
        </div>
        <div className="mt-6 flex items-center justify-between gap-4">
          {inApp ? <span /> : <a href="/?page=install" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-gold underline-offset-4 hover:underline"><Smartphone className="size-4" aria-hidden /> ติดตั้งแอป</a>}
          <VersionBadge />
        </div>
      </div>
    </main>
  );
}
