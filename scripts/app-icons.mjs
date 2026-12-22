/** ทำไอคอนแอปทุกแพลตฟอร์มจากไอคอนแมพ (apps/icon.webp): node scripts/app-icons.mjs */
import { writeFileSync } from "node:fs";
import sharp from "sharp";

const S = 1024;
const crop = (left, top, size) => sharp("apps/icon.webp").extract({ left, top, width: size, height: size }).resize(S, S);
const round = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><rect width="${S}" height="${S}" rx="210"/></svg>`);
const save = (img, size, file) => img.clone().resize(size, size).png({ compressionLevel: 9, palette: true, quality: 95 }).toFile(file);

const square = sharp(await crop(126, 132, 780).png().toBuffer());
const rounded = sharp(await square.clone().ensureAlpha().composite([{ input: round, blend: "dest-in" }]).png().toBuffer());
const full = sharp(await crop(30, 40, 960).png().toBuffer()); // maskable: ระบบตัดเป็นวงกลมเอง
await save(rounded, 192, "web/public/icons/icon-192.png");
await save(rounded, 512, "web/public/icons/icon-512.png");
await save(square, 180, "web/public/icons/apple-touch-icon.png");
await save(full, 512, "web/public/icons/maskable-512.png");
// Android โชว์แค่ตรงกลาง 72 จาก 108 ส่วน จึงต่อขอบออกไปอีกข้างละครึ่ง
const layer = sharp(await full.clone().extend({ top: 256, bottom: 256, left: 256, right: 256, extendWith: "mirror" }).png().toBuffer());
await layer.resize(432, 432).png({ palette: true }).toFile("apps/android/res/drawable-nodpi/icon_back.png");
await save(rounded, 192, "apps/android/res/mipmap-xxxhdpi/ic_launcher.png");
await save(rounded, 384, "apps/android/res/drawable-nodpi/splash.png");

// .ico ของ Windows: หลายขนาดในไฟล์เดียว เก็บเป็น PNG
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngs = await Promise.all(sizes.map((n) => rounded.clone().resize(n, n).png().toBuffer()));
const head = Buffer.alloc(6 + 16 * sizes.length);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(sizes.length, 4);
let at = head.length;
pngs.forEach((png, i) => {
  const p = 6 + 16 * i;
  head.writeUInt8(sizes[i] % 256, p);
  head.writeUInt8(sizes[i] % 256, p + 1);
  head.writeUInt16LE(1, p + 4);
  head.writeUInt16LE(32, p + 6);
  head.writeUInt32LE(png.length, p + 8);
  head.writeUInt32LE(at, p + 12);
  at += png.length;
});
writeFileSync("apps/windows/app.ico", Buffer.concat([head, ...pngs]));
