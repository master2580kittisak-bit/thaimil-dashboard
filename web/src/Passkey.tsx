/** สแกนหน้า / ลายนิ้วมือ (Passkey) : ปุ่มเข้าสู่ระบบ และหน้าจัดการอุปกรณ์ในโปรไฟล์ */
import { browserSupportsWebAuthn, startAuthentication, startRegistration, WebAuthnAbortService } from "@simplewebauthn/browser";
import { Fingerprint, ScanFace, ShieldCheck, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { Badge, Button, Card, cx, useFeedback } from "./components";
import { fromNow } from "./shared";
import { play } from "./sound";

type Phase = "idle" | "scan" | "ok" | "fail";

/** กรอบสแกนหน้า: เส้นสแกนวิ่ง มุมกรอบ และจุดตาข่ายบนใบหน้า (ภาพประกอบ ไม่ได้ใช้กล้อง) */
export function FaceScan({ phase, className }: { phase: Phase; className?: string }) {
  return (
    <div className={cx("face-scan", `is-${phase}`, className)} aria-hidden>
      <svg viewBox="0 0 120 120" className="size-full">
        <g className="face-corners" fill="none" strokeWidth="4" strokeLinecap="round">
          <path d="M8 30V14a6 6 0 0 1 6-6h16M90 8h16a6 6 0 0 1 6 6v16M112 90v16a6 6 0 0 1-6 6H90M30 112H14a6 6 0 0 1-6-6V90" />
        </g>
        <g className="face-mesh" fill="none" strokeWidth="2" strokeLinecap="round">
          <path d="M60 24c-17 0-28 13-28 32 0 22 13 40 28 40s28-18 28-40c0-19-11-32-28-32Z" />
          <path d="M46 52h6M68 52h6M60 56v14l-4 3M50 82c6 5 14 5 20 0" />
        </g>
        <path className="face-check" d="M40 62l14 14 28-30" fill="none" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="face-line" />
    </div>
  );
}

const supported = () => typeof window !== "undefined" && browserSupportsWebAuthn();

// ข้อความจากเบราว์เซอร์เป็นภาษาอังกฤษ แปลงเป็นคำที่เข้าใจง่าย
function reason(e: unknown) {
  const err = e as { name?: string; message?: string };
  if (err?.name === "NotAllowedError" || err?.name === "AbortError") return "ยกเลิกการสแกน หรือหมดเวลา";
  if (err?.name === "InvalidStateError") return "อุปกรณ์นี้ลงทะเบียนไว้แล้ว";
  if (err?.name === "SecurityError") return "เบราว์เซอร์ไม่อนุญาตบนหน้านี้";
  return err?.message || "สแกนไม่สำเร็จ กรุณาลองใหม่";
}

/** ปุ่มเข้าสู่ระบบด้วยการสแกนหน้า (หน้า Login) */
export function PasskeyLogin({ onDone, onError }: { onDone: () => void; onError: (text: string) => void }) {
  const [phase, setPhase] = useState<Phase>("idle");
  useEffect(() => () => WebAuthnAbortService.cancelCeremony(), []);
  if (!supported()) return null;

  const go = async () => {
    setPhase("scan");
    play("open");
    try {
      const optionsJSON = await api<Parameters<typeof startAuthentication>[0]["optionsJSON"]>("/auth/passkey/options", "POST");
      const response = await startAuthentication({ optionsJSON });
      await api("/auth/passkey/verify", "POST", { response });
      setPhase("ok");
      setTimeout(onDone, 650);
    } catch (e) {
      setPhase("fail");
      play("error");
      onError(reason(e));
      setTimeout(() => setPhase("idle"), 1400);
    }
  };

  return (
    <button
      type="button"
      onClick={go}
      disabled={phase === "scan" || phase === "ok"}
      className="group relative flex min-h-16 w-full items-center gap-4 overflow-hidden rounded-2xl border border-sky-tac/35 bg-gradient-to-r from-sky-tac/12 to-transparent px-4 py-2.5 text-left transition hover:border-sky-tac/70 active:scale-[0.99] disabled:cursor-wait"
    >
      <FaceScan phase={phase} className="size-12 shrink-0" />
      <span className="min-w-0">
        <span className="block font-semibold text-ink">{phase === "scan" ? "กำลังสแกน..." : phase === "ok" ? "ยืนยันตัวตนแล้ว" : "สแกนหน้าเข้าสู่ระบบ"}</span>
        <span className="block text-xs text-mute">Face ID, Windows Hello หรือลายนิ้วมือ</span>
      </span>
    </button>
  );
}

interface Item {
  id: string;
  name: string;
  backedUp: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

function guessDevice() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/Android/.test(ua)) return "มือถือ Android";
  if (/Mac/.test(ua)) return "Mac";
  if (/Windows/.test(ua)) return "คอม Windows";
  return "อุปกรณ์ของฉัน";
}

/** จัดการอุปกรณ์สแกนหน้าในโปรไฟล์ */
export function PasskeyManager() {
  const { toast, confirm } = useFeedback();
  const [items, setItems] = useState<Item[] | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const load = useCallback(() => api<{ items: Item[] }>("/api/passkeys").then((r) => setItems(r.items), () => setItems([])), []);
  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    const name = await confirm({ title: "เพิ่มการสแกนหน้า", body: "ตั้งชื่ออุปกรณ์นี้ไว้จำ แล้วเครื่องจะให้สแกนหน้าหรือลายนิ้วมือ เว็บไม่ได้รับรูปหน้าของคุณ", confirmLabel: "เริ่มสแกน", inputLabel: "ชื่ออุปกรณ์" });
    if (name === null) return;
    setPhase("scan");
    try {
      const optionsJSON = await api<Parameters<typeof startRegistration>[0]["optionsJSON"]>("/api/passkeys/options", "POST");
      const response = await startRegistration({ optionsJSON });
      await api("/api/passkeys", "POST", { response, name: name.trim().slice(0, 40) || guessDevice() });
      setPhase("ok");
      play("fanfare");
      toast("เพิ่มแล้ว ครั้งหน้ากด สแกนหน้าเข้าสู่ระบบ ได้เลย");
      load();
    } catch (e) {
      setPhase("fail");
      toast(reason(e), "error");
    } finally {
      setTimeout(() => setPhase("idle"), 1500);
    }
  };

  const remove = async (item: Item) => {
    const ok = await confirm({ title: "ลบอุปกรณ์", body: `"${item.name}" จะใช้สแกนหน้าเข้าเว็บไม่ได้อีก`, confirmLabel: "ลบ", danger: true });
    if (ok === null) return;
    try {
      await api(`/api/passkeys/${encodeURIComponent(item.id)}`, "DELETE");
      toast("ลบแล้ว");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  return (
    <Card className="mt-3 p-5">
      <div className="flex flex-wrap items-center gap-4">
        <FaceScan phase={phase} className="size-14 shrink-0" />
        <div className="mr-auto min-w-48 flex-1 text-sm">
          <div className="flex items-center gap-2 font-semibold">
            สแกนหน้าเข้าสู่ระบบ {items && items.length > 0 && <Badge tone="ok" icon={ShieldCheck}>เปิดแล้ว {items.length}</Badge>}
          </div>
          <div className="text-mute">เข้าเว็บด้วย Face ID, Windows Hello หรือลายนิ้วมือ ไม่ต้องพิมพ์รหัส สแกนในเครื่องคุณเท่านั้น</div>
        </div>
        {supported() ? (
          <Button variant="primary" icon={ScanFace} loading={phase === "scan"} onClick={add}>เพิ่มอุปกรณ์นี้</Button>
        ) : (
          <span className="text-sm text-mute">เบราว์เซอร์นี้ยังไม่รองรับ</span>
        )}
      </div>
      {items && items.length > 0 && (
        <ul className="mt-4 divide-y divide-white/[0.06] rounded-xl bg-white/[0.03]">
          {items.map((i) => (
            <li key={i.id} className="flex items-center gap-3 px-3 py-2.5 text-sm">
              <Fingerprint className="size-4 text-sky-tac" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="truncate font-medium">{i.name}</div>
                <div className="text-xs text-mute">
                  เพิ่ม {fromNow(i.createdAt)} · {i.lastUsedAt ? `ใช้ล่าสุด ${fromNow(i.lastUsedAt)}` : "ยังไม่เคยใช้"}
                  {i.backedUp && " · ซิงก์ข้ามเครื่องได้"}
                </div>
              </div>
              <Button variant="ghost" icon={Trash2} aria-label={`ลบ ${i.name}`} onClick={() => remove(i)} />
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
