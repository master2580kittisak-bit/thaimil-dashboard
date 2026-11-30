/** เสียง UI สังเคราะห์ด้วย Web Audio (ไม่มีไฟล์เสียง) ค่าเปิด/ปิดจำไว้ในเบราว์เซอร์ */
export type Sound = "click" | "nav" | "success" | "error";

const KEY = "thaimil.sound";
let enabled = (() => {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
})();
let context: AudioContext | null = null;

// [ความถี่ Hz, เริ่มที่วินาที, ยาววินาที]
const TONES: Record<Sound, { type: OscillatorType; volume: number; notes: [number, number, number][] }> = {
  click: { type: "triangle", volume: 0.05, notes: [[720, 0, 0.045]] },
  nav: { type: "sine", volume: 0.06, notes: [[420, 0, 0.06], [630, 0.045, 0.07]] },
  success: { type: "sine", volume: 0.09, notes: [[660, 0, 0.09], [880, 0.08, 0.1], [1320, 0.17, 0.16]] },
  error: { type: "square", volume: 0.04, notes: [[220, 0, 0.12], [165, 0.13, 0.18]] },
};

export const soundEnabled = () => enabled;

export function setSoundEnabled(on: boolean) {
  enabled = on;
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* โหมดส่วนตัว: ไม่จำค่าก็ได้ */
  }
}

export function play(sound: Sound) {
  if (!enabled || typeof AudioContext === "undefined") return;
  // เบราว์เซอร์ยอมให้มีเสียงหลังผู้ใช้กดอะไรสักอย่างแล้วเท่านั้น
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume();
  const { type, volume, notes } = TONES[sound];
  for (const [frequency, start, length] of notes) {
    const at = context.currentTime + start;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.type = type;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    osc.connect(gain).connect(context.destination);
    osc.start(at);
    osc.stop(at + length);
  }
}

/** เสียงคลิกสำหรับทุกปุ่มและลิงก์ (ใส่ data-sound="nav" เพื่อใช้เสียงสลับหน้า) */
export function installClickSounds() {
  const onClick = (e: MouseEvent) => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>("button, a, [role=switch]");
    if (el) play((el.dataset.sound as Sound | undefined) ?? "click");
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
