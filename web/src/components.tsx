/** ชุด Component กลาง: ปุ่ม การ์ด ป้าย โมดัล ดรอว์เออร์ โทสต์ สวิตช์ โครงโหลด */
import { CircleCheck, CircleX, Inbox, LoaderCircle, TriangleAlert, X, type LucideIcon } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { play } from "./sound";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

// ---------- Button ----------
const VARIANTS = {
  primary: "btn-solid bg-sky-tac text-obsidian font-semibold hover:brightness-110",
  gold: "btn-solid bg-gold text-obsidian font-semibold hover:brightness-110",
  secondary: "btn-solid bg-raised text-ink hover:brightness-120",
  ghost: "text-mute hover:text-ink hover:bg-white/[0.07]",
  danger: "border border-danger/40 bg-danger/10 text-danger hover:bg-danger/20",
};

export function Button({
  variant = "secondary",
  icon: Icon,
  loading,
  className,
  children,
  disabled,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof VARIANTS; icon?: LucideIcon; loading?: boolean }) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={cx(
        "inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl px-4 py-2 text-sm transition duration-150 active:scale-[0.97] disabled:opacity-45 disabled:active:scale-100",
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <LoaderCircle className="size-4 animate-spin" aria-hidden /> : Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </button>
  );
}

// ---------- Card / Section ----------
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => <div className={cx("card", className)}>{children}</div>;

export const SectionTitle = ({ icon: Icon, children, aside }: { icon: LucideIcon; children: ReactNode; aside?: ReactNode }) => (
  <div className="mb-3 mt-8 flex flex-wrap items-center gap-2.5">
    <Icon className="size-5 text-sky-tac" aria-hidden />
    <h2 className="text-xl font-semibold">{children}</h2>
    <div className="ml-auto">{aside}</div>
  </div>
);

// ---------- Badge ----------
const TONES = {
  neutral: "border-white/10 bg-white/[0.06] text-mute",
  ok: "border-emerald-tac/35 bg-emerald-tac/12 text-emerald-tac",
  warn: "border-amber-tac/40 bg-amber-tac/12 text-amber-tac",
  danger: "border-danger/40 bg-danger/12 text-danger",
};
export type Tone = keyof typeof TONES;

export const Badge = ({ tone = "neutral", icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) => (
  <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium", TONES[tone])}>
    {Icon && <Icon className="size-3.5" aria-hidden />}
    {children}
  </span>
);

export const Notice = ({ tone = "warn", children }: { tone?: "warn" | "danger"; children: ReactNode }) => (
  <div role="alert" className={cx("mt-4 flex items-start gap-3 rounded-2xl border px-4 py-3 text-sm", TONES[tone])}>
    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
    <span>{children}</span>
  </div>
);

// ---------- Form ----------
export const inputClass =
  "min-h-12 w-full rounded-xl border border-white/12 bg-obsidian/70 px-3.5 py-2 text-sm text-ink transition placeholder:text-mute/70 hover:border-white/20 focus:border-sky-tac/60 focus:shadow-[0_0_0_4px_rgb(228_187_91/0.14)] disabled:opacity-50";

export function Switch({
  checked,
  onChange,
  disabled,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        "relative h-6 w-11 shrink-0 rounded-full border transition disabled:opacity-35",
        // ขยายพื้นที่แตะโดยไม่ขยายตัวสวิตช์
        "before:absolute before:-inset-2.5 before:content-['']",
        checked ? "border-emerald-tac/60 bg-emerald-tac" : "border-white/15 bg-white/10",
      )}
    >
      <span className={cx("absolute top-0.5 size-4.5 rounded-full bg-ink shadow transition-all", checked ? "left-5.5" : "left-0.5")} />
    </button>
  );
}

// ---------- Modal / Drawer ----------
export function Dialog({ onClose, className, labelledBy, children }: { onClose: () => void; className: string; labelledBy: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    play("open");
    return () => {
      el.close();
      play("close");
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={labelledBy}
      className={className}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // คลิกพื้นหลังนอกกล่อง = ปิด
      onMouseDown={(e) => e.target === ref.current && onClose()}
    >
      {children}
    </dialog>
  );
}

const Header = ({ title, onClose }: { title: ReactNode; onClose: () => void }) => (
  <div className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
    <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{title}</h2>
    <Button variant="ghost" icon={X} aria-label="ปิด" onClick={onClose} />
  </div>
);

export const Modal = ({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) => (
  <Dialog onClose={onClose} labelledBy={title} className={cx("mx-auto mb-0 mt-auto w-full sm:my-auto sm:w-[calc(100%-2rem)]", wide ? "sm:max-w-2xl" : "sm:max-w-md")}>
    <div className="max-h-[88dvh] animate-sheet overflow-y-auto rounded-t-3xl bg-panel pb-[env(safe-area-inset-bottom)] shadow-2xl sm:animate-pop sm:rounded-3xl">
      <Header title={title} onClose={onClose} />
      <div className="p-5">{children}</div>
    </div>
  </Dialog>
);

export const Drawer = ({
  title,
  onClose,
  children,
  side = "right",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  side?: "left" | "right";
}) => (
  <Dialog
    onClose={onClose}
    labelledBy={title}
    className={cx(
      "m-0",
      side === "right" ? "mt-auto h-[92dvh] w-full sm:ml-auto sm:mt-0 sm:h-dvh sm:max-w-lg" : "mr-auto h-dvh w-72",
    )}
  >
    <div
      className={cx(
        "flex h-full flex-col bg-panel shadow-2xl",
        side === "right"
          ? "animate-sheet rounded-t-3xl border-t border-white/10 sm:animate-slide sm:rounded-none sm:border-l sm:border-t-0"
          : "animate-slide border-r border-white/10",
      )}
      style={side === "left" ? ({ "--slide-from": "-100%" } as React.CSSProperties) : undefined}
    >
      {side === "right" && (
        <>
          <span className="mx-auto mt-2 h-1.5 w-12 shrink-0 rounded-full bg-white/20 sm:hidden" aria-hidden />
          <Header title={title} onClose={onClose} />
        </>
      )}
      <div className="flex-1 overflow-y-auto overscroll-contain pb-[env(safe-area-inset-bottom)]">{children}</div>
    </div>
  </Dialog>
);

// ---------- Toast + Confirm ----------
type ToastKind = "ok" | "error";
interface Toast { id: number; kind: ToastKind; text: string }
export interface ConfirmOptions {
  title: string;
  body: string;
  confirmLabel?: string;
  danger?: boolean;
  /** มีช่องกรอกข้อความ (เว้นว่างได้) */
  inputLabel?: string;
}
interface Feedback {
  toast: (text: string, kind?: ToastKind) => void;
  /** คืน null = ยกเลิก, คืนข้อความ (อาจว่าง) = ยืนยัน */
  confirm: (options: ConfirmOptions) => Promise<string | null>;
}

const FeedbackContext = createContext<Feedback | null>(null);
export const useFeedback = () => useContext(FeedbackContext)!;

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [pending, setPending] = useState<(ConfirmOptions & { resolve: (v: string | null) => void }) | null>(null);
  const [input, setInput] = useState("");
  const nextId = useRef(0);
  const region = useRef<HTMLDivElement>(null);

  const toast = useCallback((text: string, kind: ToastKind = "ok") => {
    const id = ++nextId.current;
    play(kind === "ok" ? "success" : "error");
    setToasts((t) => [...t.slice(-3), { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : 3500);
  }, []);

  // popover อยู่ชั้นบนสุด จึงไม่ถูก Modal/Drawer บัง (เปิดใหม่ทุกครั้งให้ลอยเหนือกล่องที่เพิ่งเปิด)
  useEffect(() => {
    const el = region.current;
    if (!el?.showPopover) return;
    if (el.matches(":popover-open")) el.hidePopover();
    if (toasts.length) el.showPopover();
  }, [toasts]);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<string | null>((resolve) => {
        setInput("");
        setPending({ ...options, resolve });
      }),
    [],
  );

  const answer = (value: string | null) => {
    pending?.resolve(value);
    setPending(null);
  };

  return (
    <FeedbackContext.Provider value={{ toast, confirm }}>
      {children}
      {pending && (
        <Modal title={pending.title} onClose={() => answer(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              answer(input.trim());
            }}
          >
            <p className="text-sm text-mute">{pending.body}</p>
            {pending.inputLabel && (
              <label className="mt-4 block text-sm">
                {pending.inputLabel}
                <input className={cx(inputClass, "mt-1")} maxLength={200} value={input} onChange={(e) => setInput(e.target.value)} />
              </label>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => answer(null)}>ยกเลิก</Button>
              <Button type="submit" variant={pending.danger ? "danger" : "primary"}>{pending.confirmLabel ?? "ยืนยัน"}</Button>
            </div>
          </form>
        </Modal>
      )}
      <div ref={region} popover="manual" aria-live="polite" className="fixed bottom-auto left-auto right-4 top-[4.5rem] m-0 w-[min(22rem,calc(100vw-2rem))] space-y-2 overflow-visible border-0 bg-transparent p-0 text-ink">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              "flex animate-pop items-start gap-3 rounded-2xl bg-raised px-4 py-3.5 text-sm shadow-2xl",
            )}
          >
            {t.kind === "ok" ? (
              <CircleCheck className="size-5 shrink-0 text-emerald-tac" aria-label="สำเร็จ" />
            ) : (
              <CircleX className="size-5 shrink-0 text-danger" aria-label="ผิดพลาด" />
            )}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </FeedbackContext.Provider>
  );
}

// ---------- Loading / Empty ----------
export const Skeleton = ({ className }: { className?: string }) => <div className={cx("shimmer rounded-2xl", className)} />;

export const SkeletonRows = ({ rows = 5 }: { rows?: number }) => (
  <div className="space-y-2" role="status" aria-label="กำลังโหลด">
    {Array.from({ length: rows }, (_, i) => (
      <Skeleton key={i} className="h-16" />
    ))}
  </div>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-center gap-3 rounded-3xl bg-panel/60 px-4 py-14 text-center text-sm text-mute">
    <span className="grid size-14 place-items-center rounded-2xl bg-white/[0.05]">
      <Inbox className="size-6 text-sky-tac" aria-hidden />
    </span>
    {children}
  </div>
);

/** แถบความคืบหน้าทรงบั้งยศ 10 บั้ง */
export function Chevrons({ value, max, label }: { value: number; max: number; label: string }) {
  const ratio = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return (
    <div className="flex" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.min(value, max)}>
      {Array.from({ length: 10 }, (_, i) => (
        <span key={i} className="chevron" style={{ "--fill": `${Math.min(1, Math.max(0, ratio * 10 - i)) * 100}%`, animationDelay: `${i * 45}ms` } as React.CSSProperties} />
      ))}
    </div>
  );
}

/** แท็บเลือกในหน้า เลื่อนซ้ายขวาได้บนมือถือ */
export function Segmented<T extends string>({ label, items, value, onChange, grid }: { label: string; items: readonly (readonly [T, string, LucideIcon?])[]; value: T; onChange: (v: T) => void; /** จอเล็กเรียงเป็นตาราง เห็นครบทุกช่อง */ grid?: boolean }) {
  return (
    <div className={cx("no-bar lg:mx-0 lg:px-0", !grid && "-mx-4 overflow-x-auto px-4")}>
      <div className={cx("gap-1 rounded-2xl bg-panel p-1", grid ? "grid grid-cols-3 lg:inline-flex" : "inline-flex")} role="group" aria-label={label}>
        {items.map(([id, text, Icon]) => (
          <button key={id} type="button" data-sound="nav" aria-pressed={id === value} onClick={() => onChange(id)}
            className={cx("inline-flex min-h-11 items-center gap-2 whitespace-nowrap rounded-xl text-sm transition-colors", grid ? "flex-col justify-center gap-1 px-1 py-2 text-[13px] lg:flex-row lg:gap-2 lg:px-4" : "px-4", id === value ? "bg-sky-tac font-semibold text-obsidian" : "text-mute hover:bg-white/[0.06] hover:text-ink")}>
            {Icon && <Icon className="size-4" aria-hidden />}
            {text}
          </button>
        ))}
      </div>
    </div>
  );
}

/** ตัวเลขนับขึ้นตอนเข้าหน้า (ปิดการเคลื่อนไหวในเครื่องแล้วจะแสดงค่าจริงทันที) */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setShown(value);
    let frame = 0;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 700);
      setShown(Math.round(value * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    // กันกรณีเบราว์เซอร์พักเฟรม (เช่น แท็บอยู่เบื้องหลัง) ให้จบที่ค่าจริงเสมอ
    const done = setTimeout(() => setShown(value), 900);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(done);
    };
  }, [value]);
  return <>{shown.toLocaleString("en-US")}</>;
}
