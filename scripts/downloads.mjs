/** จดขนาดและลายนิ้วมือของไฟล์โหลด ให้หน้าติดตั้งแอปแสดง (build-windows และ build-android เรียกเอง) */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const FILE = "web/src/downloads.json";
export function record(key, name, version) {
  const all = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
  const data = readFileSync(`web/public/downloads/${name}`);
  all[key] = { url: `/downloads/${name}`, version, bytes: data.length, sha256: createHash("sha256").update(data).digest("hex") };
  writeFileSync(FILE, `${JSON.stringify(all, null, 2)}\n`);
}
