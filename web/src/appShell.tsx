/** ส่วนที่ทำให้เว็บเป็นแอป: ติดตั้งจากเบราว์เซอร์ และได้รุ่นใหม่เองเมื่อเว็บอัปเดต */
import { Download, RefreshCw, X } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { Button } from "./components";
import { APP_COMMIT } from "./VersionBadge";

interface InstallPrompt extends Event { prompt: () => Promise<{ outcome: "accepted" | "dismissed" }> }

let prompt: InstallPrompt | null = null;
const listeners = new Set<() => void>();
const changed = (next: InstallPrompt | null) => { prompt = next; listeners.forEach((l) => l()); };

// เบราว์เซอร์ส่งมาครั้งเดียวตอนเปิดเว็บ ต้องรับไว้ก่อนหน้าไหนแสดง
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); changed(e as InstallPrompt); });
addEventListener("appinstalled", () => changed(null));
if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

/** เปิดจากแอปที่ติดตั้งแล้ว (ไม่ใช่แท็บในเบราว์เซอร์) */
export const inApp =
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true || navigator.userAgent.includes("ThaharnSiamApp");

/** ปุ่มติดตั้งของเบราว์เซอร์: null = เครื่องนี้ไม่มี ให้ทำตามขั้นตอนแทน */
export function useBrowserInstall() {
  const ready = useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => prompt);
  return ready && (async () => {
    const { outcome } = await ready.prompt();
    changed(null); // ใช้ได้ครั้งเดียว
    return outcome === "accepted";
  });
}

export type Os = "android" | "ios" | "windows" | "mac" | "linux";
export function currentOs(): Os {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return "android";
  // iPad รุ่นใหม่บอกว่าตัวเองเป็น Mac แต่มีจอสัมผัส
  if (/iPhone|iPad|iPod/i.test(ua) || (/Mac/i.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Mac/i.test(ua)) return "mac";
  return /Linux|CrOS/i.test(ua) ? "linux" : "windows";
}

/** กำลังพิมพ์หรือเปิดหน้าต่างค้างไว้: ห้ามโหลดหน้าใหม่ทับ */
const busy = () =>
  !!document.querySelector("dialog[open], [role=dialog]") ||
  [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=checkbox]):not([type=radio]), textarea")].some((el) => el.value !== el.defaultValue);

/** เว็บมีรุ่นใหม่: กลับมาเปิดแอปแล้วโหลดให้เอง ถ้ากำลังใช้อยู่จะขึ้นปุ่มให้กด */
export function AppUpdate() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!import.meta.env.PROD || APP_COMMIT === "unknown") return;
    let last = Date.now();
    const check = async (returning: boolean) => {
      if (document.hidden || Date.now() - last < 60_000) return;
      last = Date.now();
      const live = await fetch("/healthz", { cache: "no-store" }).then((r) => r.json() as Promise<{ commit?: string }>).catch(() => null);
      if (!live?.commit || live.commit === "unknown" || live.commit === APP_COMMIT) return;
      // หน้าเว็บกับเซิร์ฟเวอร์ขึ้นไม่พร้อมกันได้: โหลดเองแค่ครั้งเดียวต่อรุ่น
      const tried = sessionStorage.getItem("app-update") === live.commit;
      if (returning && !tried && !busy()) {
        sessionStorage.setItem("app-update", live.commit);
        location.reload();
      } else if (!tried) setReady(true);
    };
    const onShow = () => void check(true);
    document.addEventListener("visibilitychange", onShow);
    const timer = setInterval(() => void check(false), 10 * 60_000);
    return () => { document.removeEventListener("visibilitychange", onShow); clearInterval(timer); };
  }, []);
  if (!ready) return null;
  return (
    <div role="status" className="fixed inset-x-0 top-3 z-50 flex justify-center px-3">
      <button type="button" onClick={() => location.reload()} className="btn-solid inline-flex min-h-11 items-center gap-2 rounded-xl bg-gold px-5 text-sm font-semibold text-obsidian shadow-2xl">
        <RefreshCw className="size-4" aria-hidden /> มีเวอร์ชันใหม่ กดเพื่ออัปเดต
      </button>
    </div>
  );
}

const HINT_KEY = "install-hint";
/** แถบชวนติดตั้งบนหน้าหลัก ปิดแล้วไม่ขึ้นอีกในเครื่องนี้ */
export function InstallHint({ onOpen }: { onOpen: () => void }) {
  const [show, setShow] = useState(() => {
    try { return !inApp && !localStorage.getItem(HINT_KEY); } catch { return false; }
  });
  if (!show) return null;
  const hide = () => {
    try { localStorage.setItem(HINT_KEY, "1"); } catch { /* ปิดได้ตามปกติ */ }
    setShow(false);
  };
  return (
    <aside className="card mt-4 flex items-center gap-3 p-3 sm:gap-4 sm:p-4" aria-label="ติดตั้งแอป">
      <img src="/icons/icon-192.png" alt="" width={192} height={192} className="size-12 shrink-0" />
      <p className="min-w-0 flex-1 text-sm"><b className="block text-base">มีแอปแล้ว</b><span className="text-mute">เปิดจากหน้าจอได้เลย ทั้งมือถือและคอม</span></p>
      <Button variant="gold" icon={Download} data-sound="nav" onClick={onOpen}>ติดตั้ง</Button>
      <button type="button" aria-label="ปิดแถบติดตั้งแอป" onClick={hide} className="-ml-1 grid size-11 shrink-0 place-items-center rounded-xl text-mute hover:text-ink"><X className="size-5" aria-hidden /></button>
    </aside>
  );
}
