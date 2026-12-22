/** วาดรูปบัตรและเอกสารสำหรับดาวน์โหลด (วาดในเครื่องของผู้ใช้ ไม่ส่งข้อมูลออกไปไหน) */
import { encode } from "uqr";
import type { LinkDoc } from "../../src/server/services/cardLink";
import logo from "./assets/logo.webp";
import { cardDate, CARD_STATUS, HIDDEN, KIND_NAME, photoOf, WAVES, type CardView } from "./IdCardFace";

type Ctx = CanvasRenderingContext2D;
const DISPLAY = '"Chakra Petch"';
const SANS = '"IBM Plex Sans Thai"';

export const cardLink = (token: string) => `${location.origin}/?card=${token}`;

/** รอฟอนต์ก่อนวาด ไม่งั้นได้ฟอนต์สำรองของเครื่อง */
const fonts = () => Promise.all([`700 40px ${DISPLAY}`, `600 40px ${DISPLAY}`, `400 40px ${SANS}`, `600 40px ${SANS}`, `700 40px ${SANS}`].map((f) => document.fonts.load(f, "กขAB12")));
const picture = async (src: string) => {
  const img = new Image();
  img.src = src;
  await img.decode();
  return img;
};
function sheet(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  return [canvas, canvas.getContext("2d")!];
}
/** วาดข้อความ ย่อลงเองถ้ายาวเกินช่อง */
function text(c: Ctx, value: string, x: number, y: number, size: number, o: { font?: string; weight?: number; color?: string; max?: number; align?: CanvasTextAlign } = {}) {
  const font = (s: number) => `${o.weight ?? 400} ${s}px ${o.font ?? SANS}`;
  c.font = font(size);
  if (o.max) {
    const wide = c.measureText(value).width;
    if (wide > o.max) c.font = font((size * o.max) / wide);
  }
  c.fillStyle = o.color ?? "#1c241e";
  c.textAlign = o.align ?? "left";
  c.fillText(value, x, y);
}
/** ตัดบรรทัดตามคำไทย */
function paragraph(c: Ctx, value: string, x: number, y: number, size: number, max: number, indent = 0) {
  c.font = `400 ${size}px ${SANS}`;
  const words = "Segmenter" in Intl ? [...new Intl.Segmenter("th", { granularity: "word" }).segment(value)].map((s) => s.segment) : value.split(/(?<= )/);
  let line = "", left = x + indent;
  for (const w of words) {
    if (line && c.measureText(line + w).width > max - (left - x)) {
      text(c, line.trimEnd(), left, y, size);
      y += size * 1.75;
      line = w.trimStart();
      left = x;
    } else line += w;
  }
  text(c, line, left, y, size);
  return y + size * 1.75;
}
/** QR พร้อมขอบขาวรอบด้านตามมาตรฐาน ให้กล้องอ่านติดง่าย */
function qr(c: Ctx, value: string, x: number, y: number, size: number) {
  const { size: n, data } = encode(value, { ecc: "M", border: 0 });
  const cell = Math.floor(size / (n + 8));
  const off = Math.floor((size - cell * n) / 2);
  c.fillStyle = "#fff";
  c.fillRect(x, y, size, size);
  c.fillStyle = "#0b120d";
  data.forEach((row, r) => row.forEach((on, k) => on && c.fillRect(x + off + k * cell, y + off + r * cell, cell, cell)));
}
function cover(c: Ctx, img: HTMLImageElement, x: number, y: number, w: number, h: number) {
  const s = Math.max(w / img.naturalWidth, h / img.naturalHeight);
  const sw = w / s, sh = h / s;
  c.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, x, y, w, h);
}

const LOOK = {
  main: { foil: "#ecc868", hi: "#fff0bd", paper: "#0f2a1f", paper2: "#1d4632", end: "#0a1c15", soft: "#b9d0bd", text: "#fdf8e6" },
  discord: { foil: "#b9c0ff", hi: "#f1f2ff", paper: "#171a3c", paper2: "#3b429c", end: "#0e1026", soft: "#b6bbe6", text: "#f7f7ff" },
};

/** รูปบัตร 2020 x 1009: ด้านหน้า + แถบ QR ขวา เลขบัตรถูกปิดไว้เสมอ เพราะรูปนี้ถูกส่งต่อได้ */
export async function cardImage(card: CardView, token: string): Promise<HTMLCanvasElement> {
  const [face, mark] = await Promise.all([picture(photoOf(card)), picture(logo), fonts()]);
  const W = 1600, H = 1009, u = W / 100, k = LOOK[card.kind];
  const [canvas, c] = sheet(W + 420, H);
  const bg = c.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0.2, k.paper);
  bg.addColorStop(1, k.end);
  c.fillStyle = bg;
  c.fillRect(0, 0, W + 420, H);
  const glow = c.createRadialGradient(W * 0.82, -120, 0, W * 0.82, -120, 1100);
  glow.addColorStop(0, k.paper2);
  glow.addColorStop(0.75, `${k.paper2}00`);
  c.fillStyle = glow;
  c.fillRect(0, 0, W, H);
  c.save();
  c.globalAlpha = 0.2;
  c.strokeStyle = k.foil;
  c.scale(4, H / 252);
  c.lineWidth = 0.45;
  c.stroke(new Path2D(WAVES));
  c.translate(338, 176);
  for (let i = 0; i < 24; i++) {
    c.beginPath();
    c.ellipse(0, 0, 62, 21, (i * 7.5 * Math.PI) / 180, 0, 7);
    c.stroke();
  }
  c.restore();

  c.fillStyle = "rgb(0 0 0 / .3)";
  c.fillRect(0, 0, W, 13.4 * u);
  c.fillStyle = k.foil;
  c.fillRect(0, 13.4 * u, W, 5);
  const lw = (9 * u * mark.naturalWidth) / mark.naturalHeight;
  c.drawImage(mark, 4 * u, 2.2 * u, lw, 9 * u);
  text(c, card.kind === "main" ? "บัตรประจำตัวทหารสยาม" : "บัตรประจำตัวดิสคอร์ด", 6 * u + lw, 7 * u, 3.9 * u, { font: DISPLAY, weight: 700, color: k.hi });
  text(c, card.kind === "main" ? "SIAM SOLDIER ID" : "SIAM DISCORD ID", 6 * u + lw, 10.6 * u, 2.1 * u, { font: DISPLAY, weight: 600, color: k.soft });

  c.save();
  c.beginPath();
  c.roundRect(4 * u, 16.6 * u, 25 * u, 31.25 * u, 1.6 * u);
  c.strokeStyle = k.foil;
  c.lineWidth = 13;
  c.stroke();
  c.clip();
  cover(c, face, 4 * u, 16.6 * u, 25 * u, 31.25 * u);
  c.restore();

  const x = 32.5 * u, wide = 63.5 * u;
  text(c, "เลขประจำตัว", x, 19.6 * u, 2.35 * u, { color: k.soft });
  text(c, HIDDEN, x + 14 * u, 19.8 * u, 5 * u, { font: DISPLAY, weight: 700, color: k.hi });
  text(c, card.kind === "main" ? `${card.firstName} ${card.lastName}` : card.discordName, x, 26.4 * u, 5 * u, { weight: 700, color: k.text, max: wide });
  const rows: [string, string, number, number][] =
    card.kind === "main"
      ? [
          ["วันเกิด", cardDate(card.birthDate), 0, 0], ["เพศ", card.gender, 0, 2], ["หมู่เลือด", card.blood, 0, 4],
          ["ยศ", card.rank ?? "ยังไม่มียศ", 1, 0], ["ภูมิลำเนา", card.province, 1, 3],
          ["สังกัด", card.team ?? "ยังไม่มีสังกัด", 2, 0], ["Roblox", card.roblox ?? "-", 2, 3],
        ]
      : [
          ["ยศ", card.rank ?? "ยังไม่มียศ", 0, 0], ["Roblox", card.roblox ?? "-", 0, 3],
          ["สังกัด", card.team ?? "ยังไม่มีสังกัด", 1, 0], ["สถานะ", "สมาชิก", 1, 3],
          ["เข้าเซิร์ฟเวอร์เมื่อ", cardDate(card.memberSince), 2, 0],
        ];
  for (const [label, value, row, col] of rows) {
    const left = x + (wide / 6) * col, top = (31 + row * 8) * u;
    text(c, label, left, top, 2.35 * u, { color: k.soft });
    text(c, value, left, top + 3.8 * u, 2.95 * u, { weight: 600, color: k.text, max: wide / (card.kind === "main" && row === 0 ? 3 : 2) - 1.6 * u });
  }
  text(c, "วันออกบัตร", 4 * u, 57 * u, 2.35 * u, { color: k.soft });
  text(c, cardDate(card.requestedAt), 4 * u, 60.4 * u, 2.8 * u, { weight: 600, color: k.text });
  text(c, "วันหมดอายุ", 40 * u, 57 * u, 2.35 * u, { color: k.soft });
  text(c, cardDate(card.expiresAt), 40 * u, 60.4 * u, 2.8 * u, { weight: 600, color: k.text });
  c.fillStyle = k.foil;
  c.beginPath();
  c.roundRect(76 * u, 56.6 * u, 20 * u, 4.4 * u, 2.2 * u);
  c.fill();
  text(c, "ใช้ในเกมเท่านั้น", 86 * u, 59.6 * u, 2.35 * u, { weight: 600, color: "#14251b", align: "center" });

  // แถบ QR
  c.fillStyle = k.foil;
  c.fillRect(W, 0, 420, H);
  qr(c, cardLink(token), W + 15, 170, 390);
  text(c, "สแกนตรวจบัตร", W + 210, 90, 46, { font: DISPLAY, weight: 700, color: "#14251b", align: "center" });
  text(c, "ทหารสยาม | RTA", W + 210, 136, 27, { weight: 600, color: "#14251b", align: "center" });
  text(c, KIND_NAME[card.kind], W + 210, 625, 31, { weight: 700, color: "#14251b", align: "center", max: 380 });
  text(c, "แนบรูปนี้ใน Discord", W + 210, 690, 28, { color: "#14251b", align: "center" });
  text(c, "เพื่อยืนยันตัวตน", W + 210, 728, 28, { color: "#14251b", align: "center" });
  text(c, "ห้ามครอปหรือย่อรูป", W + 210, 766, 28, { color: "#14251b", align: "center" });
  text(c, "ไม่ใช่บัตรราชการ", W + 210, 960, 27, { weight: 600, color: "#14251b", align: "center" });
  if (card.status !== "active") text(c, CARD_STATUS[card.status], W + 210, 870, 44, { font: DISPLAY, weight: 700, color: "#a3180c", align: "center" });
  return canvas;
}

// ---------- เอกสาร ----------
const PW = 1240, PH = 1754, EDGE = 130;
interface Office { office: string; en: string; color: string; title: string; code: string }
export const PAGES: Office[] = [
  { office: "สำนักทะเบียนทหารสยาม", en: "SIAM REGISTRY OFFICE", color: "#17402c", title: "หนังสือรับรองการขึ้นทะเบียนบัตร", code: "สท.1" },
  { office: "สำนักงานสื่อสารและดิจิทัล", en: "SIAM DIGITAL OFFICE", color: "#2b3180", title: "หนังสือยืนยันการเชื่อมบัญชีดิสคอร์ด", code: "ดท.2" },
  { office: "กองกำลังพลทหารสยาม", en: "SIAM PERSONNEL DIVISION", color: "#7a2222", title: "หนังสือรับรองสถานะกำลังพล", code: "กพ.3" },
  { office: "ศูนย์บริการเอกสาร", en: "SIAM DOCUMENT CENTER", color: "#6a4a10", title: "ใบยื่นรับเอกสารประจำตัว", code: "ศอ.4" },
];

function page(o: Office, n: number, doc: LinkDoc, mark: HTMLImageElement): [HTMLCanvasElement, Ctx] {
  const [canvas, c] = sheet(PW, PH);
  c.fillStyle = "#fbf8ee";
  c.fillRect(0, 0, PW, PH);
  // ลายน้ำ
  c.save();
  c.globalAlpha = 0.07;
  c.strokeStyle = o.color;
  c.translate(PW / 2, 960);
  for (let i = 0; i < 36; i++) {
    c.beginPath();
    c.ellipse(0, 0, 450, 160, (i * 5 * Math.PI) / 180, 0, 7);
    c.stroke();
  }
  c.restore();
  c.strokeStyle = o.color;
  c.lineWidth = 6;
  c.strokeRect(38, 38, PW - 76, PH - 76);
  c.lineWidth = 1.5;
  c.strokeRect(52, 52, PW - 104, PH - 104);
  // หัวกระดาษ
  c.fillStyle = o.color;
  c.fillRect(52, 52, PW - 104, 178);
  c.fillStyle = "#e3bd62";
  c.fillRect(52, 230, PW - 104, 7);
  const lw = (120 * mark.naturalWidth) / mark.naturalHeight;
  c.drawImage(mark, 90, 81, lw, 120);
  text(c, o.office, 120 + lw, 142, 46, { font: DISPLAY, weight: 700, color: "#fff4d2", max: PW - 230 - lw });
  text(c, o.en, 120 + lw, 186, 24, { font: DISPLAY, weight: 600, color: "#e9dcb4" });
  text(c, `แบบ ${o.code}`, EDGE, 306, 25, { weight: 600 });
  text(c, `เลขที่ ${doc.no}/${n}`, PW - EDGE, 306, 25, { weight: 600, align: "right" });
  text(c, `ออกเมื่อ ${cardDate(doc.scannedAt)}`, PW - EDGE, 346, 25, { align: "right" });
  text(c, o.title, PW / 2, 440, 50, { font: DISPLAY, weight: 700, color: o.color, align: "center", max: PW - 200 });
  c.fillStyle = "#d3a94a";
  c.fillRect(PW / 2 - 90, 464, 180, 5);
  // ท้ายกระดาษ
  text(c, "เอกสารในเกม ไม่ใช่เอกสารราชการ ใช้ยืนยันตัวตนในชีวิตจริงไม่ได้", PW / 2, PH - 82, 23, { weight: 600, color: "#7b2a1c", align: "center" });
  return [canvas, c];
}
function table(c: Ctx, y: number, rows: [string, string][], color: string) {
  rows.forEach(([label, value], i) => {
    c.fillStyle = i % 2 ? "#ffffff" : `${color}14`;
    c.fillRect(EDGE, y, PW - EDGE * 2, 58);
    text(c, label, EDGE + 22, y + 38, 26, { color: "#4d584f" });
    text(c, value, EDGE + 330, y + 38, 27, { weight: 600, max: PW - EDGE * 2 - 352 });
    y += 58;
  });
  c.strokeStyle = `${color}66`;
  c.lineWidth = 1.5;
  c.strokeRect(EDGE, y - rows.length * 58, PW - EDGE * 2, rows.length * 58);
  return y;
}
/** ตราประทับของหน่วยงานในเกม */
function stamp(c: Ctx, o: Office, x: number, y: number) {
  c.save();
  c.translate(x, y);
  c.rotate(-0.14);
  c.globalAlpha = 0.82;
  c.strokeStyle = o.color;
  c.lineWidth = 7;
  c.beginPath();
  c.arc(0, 0, 118, 0, 7);
  c.stroke();
  c.lineWidth = 2;
  c.beginPath();
  c.arc(0, 0, 104, 0, 7);
  c.stroke();
  for (let i = 0; i < 48; i++) {
    c.rotate(Math.PI / 24);
    c.fillStyle = o.color;
    c.fillRect(-1.5, -101, 3, 9);
  }
  text(c, "ทหารสยาม", 0, -28, 34, { font: DISPLAY, weight: 700, color: o.color, align: "center" });
  text(c, o.office, 0, 10, 20, { weight: 600, color: o.color, align: "center", max: 170 });
  text(c, "ตรวจแล้ว", 0, 54, 32, { font: DISPLAY, weight: 700, color: o.color, align: "center" });
  c.restore();
}

export async function documents(doc: LinkDoc, o: { photo: string; qr?: string; signature: string | null; signedAt: string | null }): Promise<HTMLCanvasElement[]> {
  const [mark, face, sign] = await Promise.all([picture(logo), picture(o.photo), o.signature ? picture(o.signature) : null, fonts()]);
  const name = `${doc.firstName} ${doc.lastName}`;
  const wide = PW - EDGE * 2;
  const foot = (c: Ctx, at: Office) => {
    if (o.qr) {
      qr(c, cardLink(o.qr), EDGE, 1370, 236);
      text(c, "สแกนตรวจบัตรหลัก", EDGE + 118, 1636, 22, { align: "center" });
    }
    stamp(c, at, PW - EDGE - 190, 1470);
    text(c, `ออกโดยระบบของ${at.office}`, PW - EDGE - 190, 1636, 22, { align: "center", max: 420 });
  };
  const made = PAGES.map((p, i) => ({ p, sheet: page(p, i + 1, doc, mark) }));

  // 1 ทะเบียนบัตร
  {
    const { p, sheet: [, c] } = made[0]!;
    c.strokeStyle = p.color;
    c.lineWidth = 8;
    c.strokeRect(PW - EDGE - 200, 520, 200, 250);
    cover(c, face, PW - EDGE - 200, 520, 200, 250);
    let y = paragraph(c, `หนังสือฉบับนี้รับรองว่า ${name} ได้ขึ้นทะเบียนบัตรประจำตัวไว้กับสำนักทะเบียนทหารสยาม ครบทั้งบัตรหลักและบัตรดิสคอร์ด ระบบตรวจรหัสบนบัตรแล้วพบว่าถูกต้องตรงกับทะเบียน`, EDGE, 560, 29, wide - 250, 70);
    y = table(c, Math.max(y + 10, 820), [
      ["ชื่อ นามสกุล", name], ["วันเกิด", cardDate(doc.birthDate)], ["เพศ / หมู่เลือด", `${doc.gender} / ${doc.blood}`], ["ภูมิลำเนา", doc.province],
      ["เลขประจำตัว", `${HIDDEN}  (ปิดไว้เพื่อความปลอดภัย)`], ["บัตรหลัก", `ออก ${cardDate(doc.mainIssued)} หมดอายุ ${cardDate(doc.mainExpires)}`], ["บัตรดิสคอร์ด", `ออก ${cardDate(doc.discordIssued)} หมดอายุ ${cardDate(doc.discordExpires)}`],
    ], p.color);
    foot(c, p);
  }
  // 2 เชื่อมดิสคอร์ด
  {
    const { p, sheet: [, c] } = made[1]!;
    const y = paragraph(c, `สำนักงานสื่อสารและดิจิทัลยืนยันว่า บัญชีดิสคอร์ด ${doc.discordName} และบัญชี Roblox ${doc.roblox ?? "-"} เป็นของสมาชิกคนเดียวกัน โดยผู้ถือบัตรส่งรูปบัตรทั้งสองใบด้วยบัญชีดิสคอร์ดของตนเอง และระบบอ่านรหัสบนบัตรได้ครบถ้วน`, EDGE, 560, 29, wide, 70);
    table(c, y + 20, [
      ["ผู้ถือบัตร", name], ["บัญชีดิสคอร์ด", doc.discordName], ["บัญชี Roblox", doc.roblox ?? "-"], ["เข้าเซิร์ฟเวอร์เมื่อ", cardDate(doc.memberSince)],
      ["วันที่สแกนบัตร", new Date(doc.scannedAt).toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" })],
      ["ขั้นที่ 1", "ออกรหัสเชื่อมบนเว็บ: ผ่าน"], ["ขั้นที่ 2", "สแกนบัตรหลักและบัตรดิสคอร์ด: ผ่าน"], ["ขั้นที่ 3", "เจ้าของบัตรกดยืนยันข้อมูล: ผ่าน"],
    ], p.color);
    foot(c, p);
  }
  // 3 กำลังพล
  {
    const { p, sheet: [, c] } = made[2]!;
    const y = paragraph(c, `กองกำลังพลขอรับรองว่า ${name} เป็นกำลังพลของแมพทหารสยาม | RTA มียศและสังกัดตามที่ระบุไว้ด้านล่าง ณ วันที่ออกหนังสือฉบับนี้`, EDGE, 560, 29, wide, 70);
    table(c, y + 20, [["ชื่อ นามสกุล", name], ["ยศ", doc.rank ?? "ยังไม่มียศ"], ["สังกัด", doc.team ?? "ยังไม่มีสังกัด"], ["ชื่อในเกม", doc.roblox ?? "-"], ["ภูมิลำเนา", doc.province], ["สถานะ", "กำลังพลในทะเบียน"]], p.color);
    foot(c, p);
  }
  // 4 ใบยื่นรับ
  {
    const { p, sheet: [, c] } = made[3]!;
    let y = paragraph(c, `ข้าพเจ้า ${name} ขอยื่นรับเอกสารประจำตัวตามรายการต่อไปนี้ และยืนยันว่าข้อมูลทั้งหมดเป็นข้อมูลตัวละครที่ใช้ในเกมเท่านั้น`, EDGE, 560, 29, wide, 70) + 20;
    for (const [i, x] of PAGES.slice(0, 3).entries()) {
      c.fillStyle = i % 2 ? "#ffffff" : `${p.color}14`;
      c.fillRect(EDGE, y, wide, 78);
      c.strokeStyle = p.color;
      c.lineWidth = 4;
      c.strokeRect(EDGE + 24, y + 22, 34, 34);
      c.beginPath();
      c.moveTo(EDGE + 31, y + 39);
      c.lineTo(EDGE + 39, y + 48);
      c.lineTo(EDGE + 53, y + 28);
      c.stroke();
      text(c, `${x.title}`, EDGE + 86, y + 48, 27, { weight: 600, max: 560 });
      text(c, x.office, PW - EDGE - 22, y + 48, 24, { align: "right", color: "#4d584f", max: 300 });
      y += 78;
    }
    text(c, "ลงชื่อผู้รับเอกสาร", PW / 2, y + 90, 28, { weight: 600, align: "center" });
    if (sign) {
      const s = Math.min(560 / sign.naturalWidth, 190 / sign.naturalHeight);
      c.drawImage(sign, PW / 2 - (sign.naturalWidth * s) / 2, y + 300 - sign.naturalHeight * s, sign.naturalWidth * s, sign.naturalHeight * s);
    }
    c.fillStyle = "#1c241e";
    c.fillRect(PW / 2 - 300, y + 310, 600, 2);
    text(c, `( ${name} )`, PW / 2, y + 356, 28, { align: "center", max: 620 });
    text(c, o.signedAt ? `ยื่นรับเมื่อ ${new Date(o.signedAt).toLocaleString("th-TH", { dateStyle: "long", timeStyle: "short" })}` : "ยังไม่ได้ยื่นรับ", PW / 2, y + 402, 25, { align: "center", color: o.signedAt ? "#1c6b3c" : "#a3180c", weight: 600 });
    if (o.signedAt) foot(c, p);
  }
  return made.map((m) => m.sheet[0]);
}

// ---------- บันทึกไฟล์ ----------
export function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
export const toBlob = (canvas: HTMLCanvasElement, type = "image/png", quality?: number) =>
  new Promise<Blob>((ok, no) => canvas.toBlob((b) => (b ? ok(b) : no(new Error("เครื่องนี้สร้างรูปไม่ได้ ลองเบราว์เซอร์อื่น"))), type, quality));

/** รวมทุกหน้าเป็น PDF เดียว ขนาด A4: หนึ่งหน้าคือรูป JPEG หนึ่งรูป */
export async function pdf(pages: HTMLCanvasElement[]): Promise<Blob> {
  const images = await Promise.all(pages.map(async (p) => new Uint8Array(await (await toBlob(p, "image/jpeg", 0.92)).arrayBuffer())));
  const parts: (string | Uint8Array<ArrayBuffer>)[] = [];
  const offsets: number[] = [];
  let size = 0;
  const add = (part: string | Uint8Array<ArrayBuffer>) => { parts.push(part); size += part.length; };
  const object = (id: number, head: string, data?: Uint8Array<ArrayBuffer>) => {
    offsets[id] = size;
    add(`${id} 0 obj\n${head}\n`);
    if (data) { add("stream\n"); add(data); add("\nendstream\n"); }
    add("endobj\n");
  };
  add("%PDF-1.4\n");
  object(1, "<</Type/Catalog/Pages 2 0 R>>");
  object(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}]>>`);
  pages.forEach((p, i) => {
    const id = 3 + i * 3, draw = new TextEncoder().encode("q 595 0 0 842 0 0 cm /I Do Q");
    object(id, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</XObject<</I ${id + 2} 0 R>>>>/Contents ${id + 1} 0 R>>`);
    object(id + 1, `<</Length ${draw.length}>>`, draw);
    object(id + 2, `<</Type/XObject/Subtype/Image/Width ${p.width}/Height ${p.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${images[i]!.length}>>`, images[i]);
  });
  const start = size, count = 3 + pages.length * 3;
  add(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}
