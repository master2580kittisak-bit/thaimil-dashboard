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
  primary: "bg-emerald-tac text-obsidian font-semibold hover:bg-emerald-300 shadow-glow",
  gold: "bg-gold text-obsidian font-semibold hover:brightness-110",
  secondary: "border border-white/10 bg-white/5 text-ink hover:bg-white/10 hover:border-white/20",
  ghost: "text-mute hover:text-ink hover:bg-white/5",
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
        "inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm transition disabled:opacity-45",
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
export const Card = ({ className, children }: { className?: string; children: ReactNode }) => (
  <div className={cx("rounded-2xl border border-white/10 bg-panel/90 shadow-glow", className)}>{children}</div>
);

export const SectionTitle = ({ icon: Icon, children, aside }: { icon: LucideIcon; children: ReactNode; aside?: ReactNode }) => (
  <div className="mb-3 mt-7 flex flex-wrap items-center gap-2">
    <Icon className="size-5 text-olive" aria-hidden />
    <h2 className="text-lg font-semibold">{children}</h2>
    <div className="ml-auto">{aside}</div>
  </div>
);

// ---------- Badge ----------
const TONES = {
  neutral: "border-white/10 bg-white/5 text-mute",
  ok: "border-emerald-tac/30 bg-emerald-tac/10 text-emerald-tac",
  warn: "border-gold/35 bg-gold/10 text-gold",
  danger: "border-danger/35 bg-danger/10 text-danger",
};
export type Tone = keyof typeof TONES;

export const Badge = ({ tone = "neutral", icon: Icon, children }: { tone?: Tone; icon?: LucideIcon; children: ReactNode }) => (
  <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-medium", TONES[tone])}>
    {Icon && <Icon className="size-3.5" aria-hidden />}
    {children}
  </span>
);

export const Notice = ({ tone = "warn", children }: { tone?: "warn" | "danger"; children: ReactNode }) => (
  <div role="alert" className={cx("mt-4 flex items-start gap-3 rounded-xl border px-4 py-3 text-sm", TONES[tone])}>
    <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
    <span>{children}</span>
  </div>
);

// ---------- Form ----------
export const inputClass =
  "w-full rounded-lg border border-white/10 bg-obsidian/70 px-3 py-2 text-sm text-ink placeholder:text-mute/70 focus:border-emerald-tac/50 disabled:opacity-50";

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
        checked ? "border-emerald-tac/60 bg-emerald-tac/80" : "border-white/15 bg-white/10",
      )}
    >
      <span className={cx("absolute top-0.5 size-4.5 rounded-full bg-ink shadow transition-all", checked ? "left-5.5" : "left-0.5")} />
    </button>
  );
}

// ---------- Modal / Drawer ----------
function Dialog({ onClose, className, labelledBy, children }: { onClose: () => void; className: string; labelledBy: string; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    if (!el.open) el.showModal();
    return () => el.close();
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
  <Dialog onClose={onClose} labelledBy={title} className={cx("m-auto w-[calc(100%-2rem)]", wide ? "max-w-2xl" : "max-w-md")}>
    <div className="max-h-[88vh] animate-rise overflow-y-auto rounded-2xl border border-white/10 bg-panel">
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
    className={cx("m-0 h-dvh", side === "right" ? "ml-auto w-full max-w-lg" : "mr-auto w-72")}
  >
    <div
      className={cx("flex h-dvh animate-slide flex-col bg-panel", side === "right" ? "border-l border-white/10" : "border-r border-white/10")}
      style={side === "left" ? ({ "--slide-from": "-100%" } as React.CSSProperties) : undefined}
    >
      {side === "right" && <Header title={title} onClose={onClose} />}
      <div className="flex-1 overflow-y-auto">{children}</div>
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
      <div ref={region} popover="manual" aria-live="polite" className="fixed bottom-auto left-auto right-4 top-16 m-0 w-[min(22rem,calc(100vw-2rem))] space-y-2 overflow-visible border-0 bg-transparent p-0 text-ink">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={cx(
              "flex animate-rise items-start gap-3 rounded-xl border bg-raised px-4 py-3 text-sm shadow-2xl",
              t.kind === "ok" ? "border-emerald-tac/40" : "border-danger/50",
            )}
          >
            {t.kind === "ok" ? (
              <CircleCheck className="mt-0.5 size-4 shrink-0 text-emerald-tac" aria-label="สำเร็จ" />
            ) : (
              <CircleX className="mt-0.5 size-4 shrink-0 text-danger" aria-label="ผิดพลาด" />
            )}
            <span>{t.text}</span>
          </div>
        ))}
      </div>
    </FeedbackContext.Provider>
  );
}

// ---------- Loading / Empty ----------
export const Skeleton = ({ className }: { className?: string }) => <div className={cx("animate-pulse rounded-lg bg-white/5", className)} />;

export const SkeletonRows = ({ rows = 5 }: { rows?: number }) => (
  <div className="space-y-2" role="status" aria-label="กำลังโหลด">
    {Array.from({ length: rows }, (_, i) => (
      <Skeleton key={i} className="h-16" />
    ))}
  </div>
);

export const Empty = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-white/10 px-4 py-10 text-sm text-mute">
    <Inbox className="size-6" aria-hidden />
    {children}
  </div>
);
