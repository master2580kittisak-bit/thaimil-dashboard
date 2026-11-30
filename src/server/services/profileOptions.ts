/** ค่าคงที่การแต่งโปรไฟล์ ใช้ร่วมกันทั้งเซิร์ฟเวอร์และหน้าเว็บ (ห้าม import อะไรในไฟล์นี้) */
export const FRAMES = ["none", "gold", "emerald", "crimson", "aurora"] as const;
export const EFFECTS = ["none", "glow", "particles", "scanline"] as const;
export const BLOCKS = ["cover", "roblox", "teams", "history"] as const;
export const IMAGE_KINDS = {
  banner: { label: "ปกหลัก", width: 1600, height: 400 },
  cover: { label: "ปกรอง", width: 1200, height: 400 },
  background: { label: "รูปพื้นหลัง", width: 1600, height: 900 },
} as const;
/** Vercel Functions รับคำขอได้ไม่เกิน 4.5 MB */
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;

export type Frame = (typeof FRAMES)[number];
export type Effect = (typeof EFFECTS)[number];
export type Block = (typeof BLOCKS)[number];
export type ImageKind = keyof typeof IMAGE_KINDS;
