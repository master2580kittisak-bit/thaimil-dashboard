/** เสียง UI สังเคราะห์ด้วย Web Audio (ไม่มีไฟล์เสียง) ระดับเสียงจำไว้ในเบราว์เซอร์ */
export type Sound = "hover" | "click" | "nav" | "open" | "close" | "on" | "off" | "success" | "error" | "fanfare";

const KEY = "thaimil.sound"; // "off" = ปิด (ค่าเดิมยังใช้ได้)
const VOLUME_KEY = "thaimil.volume";
const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* โหมดส่วนตัว: ไม่จำค่าก็ได้ */
  }
};

let enabled = read(KEY) !== "off";
let volume = (() => {
  const v = Number(read(VOLUME_KEY) ?? 60);
  return Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : 60;
})();

let context: AudioContext | null = null;
let master: GainNode | null = null;
let noise: AudioBuffer | null = null;

const listeners = new Set<() => void>();
const changed = () => {
  if (master && context) master.gain.setTargetAtTime(gainValue(), context.currentTime, 0.02);
  for (const l of listeners) l();
};
const gainValue = () => (volume / 60) ** 1.5;

export const soundEnabled = () => enabled;
export const soundVolume = () => volume;
export const subscribeSound = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export function setSoundEnabled(on: boolean) {
  enabled = on;
  write(KEY, on ? "on" : "off");
  changed();
}
export function setSoundVolume(v: number) {
  volume = v;
  write(VOLUME_KEY, String(v));
  changed();
}

interface Note {
  f: number; // ความถี่เริ่ม
  to?: number; // ไถลไปความถี่นี้
  at?: number; // เริ่มวินาทีที่
  len: number;
  v: number; // ความดัง
  type?: OscillatorType;
  cut?: number; // กรองเสียงแหลม
  attack?: number;
}
interface Whoosh { from: number; to: number; len: number; v: number }

const SOUNDS: Record<Sound, { notes?: Note[]; whoosh?: Whoosh }> = {
  hover: { notes: [{ f: 1500, len: 0.025, v: 0.008 }] },
  // ปุ่มกด: เสียงเคาะทุ้มสั้น + ปลายใส
  click: { notes: [{ f: 260, to: 120, len: 0.06, v: 0.1 }, { f: 1250, len: 0.03, v: 0.022, type: "triangle" }] },
  nav: { notes: [{ f: 523, len: 0.09, v: 0.04 }, { f: 784, at: 0.05, len: 0.13, v: 0.04 }], whoosh: { from: 500, to: 2200, len: 0.16, v: 0.035 } },
  open: { notes: [{ f: 392, to: 660, len: 0.14, v: 0.04 }], whoosh: { from: 300, to: 1800, len: 0.2, v: 0.04 } },
  close: { notes: [{ f: 560, to: 330, len: 0.12, v: 0.035 }], whoosh: { from: 1500, to: 300, len: 0.15, v: 0.03 } },
  on: { notes: [{ f: 587, len: 0.06, v: 0.05, type: "triangle" }, { f: 880, at: 0.06, len: 0.11, v: 0.05, type: "triangle" }] },
  off: { notes: [{ f: 660, len: 0.06, v: 0.045, type: "triangle" }, { f: 440, at: 0.06, len: 0.11, v: 0.045, type: "triangle" }] },
  success: {
    notes: [
      { f: 659, len: 0.14, v: 0.055 },
      { f: 880, at: 0.08, len: 0.18, v: 0.055 },
      { f: 1319, at: 0.16, len: 0.4, v: 0.05 },
      { f: 2637, at: 0.16, len: 0.3, v: 0.01 },
    ],
  },
  error: { notes: [{ f: 233, to: 208, len: 0.15, v: 0.09, type: "triangle" }, { f: 175, to: 150, at: 0.14, len: 0.24, v: 0.09, type: "triangle" }] },
  // แตรสั้นตอนเข้าสู่ระบบ
  fanfare: {
    notes: [
      { f: 392, len: 0.14, v: 0.05, type: "sawtooth", cut: 1500, attack: 0.02 },
      { f: 523, at: 0.14, len: 0.14, v: 0.05, type: "sawtooth", cut: 1700, attack: 0.02 },
      { f: 659, at: 0.28, len: 0.14, v: 0.05, type: "sawtooth", cut: 1900, attack: 0.02 },
      { f: 784, at: 0.42, len: 0.6, v: 0.055, type: "sawtooth", cut: 2100, attack: 0.03 },
      { f: 523, at: 0.42, len: 0.6, v: 0.035, type: "sawtooth", cut: 1500, attack: 0.03 },
    ],
  },
};

function output() {
  if (!context) {
    context = new AudioContext();
    // กันเสียงแตกเมื่อหลายเสียงดังพร้อมกัน
    const limit = context.createDynamicsCompressor();
    master = context.createGain();
    master.gain.value = gainValue();
    master.connect(limit).connect(context.destination);
  }
  if (context.state === "suspended") void context.resume();
  return { ctx: context, out: master! };
}

export function play(sound: Sound) {
  if (!enabled || volume === 0 || typeof AudioContext === "undefined") return;
  // เบราว์เซอร์ยอมให้มีเสียงหลังผู้ใช้กดอะไรสักอย่างแล้วเท่านั้น
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  const { ctx, out } = output();
  const { notes = [], whoosh } = SOUNDS[sound];
  for (const { f, to, at = 0, len, v, type = "sine", cut, attack = 0.004 } of notes) {
    const start = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(f, start);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, start + len);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(v, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + len);
    if (cut) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = cut;
      osc.connect(filter).connect(gain);
    } else osc.connect(gain);
    gain.connect(out);
    osc.start(start);
    osc.stop(start + len + 0.02);
  }
  if (whoosh) {
    if (!noise) {
      noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = noise;
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(whoosh.from, now);
    filter.frequency.exponentialRampToValueAtTime(whoosh.to, now + whoosh.len);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(whoosh.v, now + whoosh.len * 0.4);
    gain.gain.linearRampToValueAtTime(0.0001, now + whoosh.len);
    source.connect(filter).connect(gain).connect(out);
    source.start(now);
    source.stop(now + whoosh.len);
  }
}

/** เสียงของทุกปุ่ม ลิงก์ สวิตช์ และช่องติ๊ก (data-sound="nav" = เสียงสลับหน้า, "none" = เงียบ) */
export function installClickSounds() {
  const target = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>("button, a, [role=switch]");
  const onClick = (e: MouseEvent) => {
    const el = target(e);
    if (!el || el.dataset.sound === "none") return;
    if (el.getAttribute("role") === "switch") play(el.getAttribute("aria-checked") === "true" ? "off" : "on");
    else play((el.dataset.sound as Sound | undefined) ?? "click");
  };
  const onChange = (e: Event) => {
    const el = e.target;
    if (el instanceof HTMLInputElement && el.type === "checkbox") play(el.checked ? "on" : "off");
    else if (el instanceof HTMLSelectElement) play("click");
  };
  let last: Element | null = null;
  const onHover = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    const el = target(e) ?? null;
    if (el && el !== last && !(el as HTMLButtonElement).disabled) play("hover");
    last = el;
  };
  document.addEventListener("click", onClick, true);
  document.addEventListener("change", onChange, true);
  document.addEventListener("pointerover", onHover, true);
  return () => {
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("change", onChange, true);
    document.removeEventListener("pointerover", onHover, true);
  };
}
