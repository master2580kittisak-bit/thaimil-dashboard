// เลขเวอร์ชัน (package.json) + commit ที่กำลัง build
import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function buildInfo() {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  let sha = process.env.VERCEL_GIT_COMMIT_SHA;
  if (!sha) {
    try {
      sha = execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString();
    } catch {
      sha = "unknown";
    }
  }
  return { version, commit: sha.trim().slice(0, 7) };
}

// รันหลัง tsc: เขียนค่าลงโค้ดเซิร์ฟเวอร์ที่ build แล้ว
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { version, commit } = buildInfo();
  writeFileSync(
    new URL("../dist/server/version.js", import.meta.url),
    `export const VERSION = ${JSON.stringify(version)};\nexport const COMMIT = ${JSON.stringify(commit)};\n`,
  );
  console.log(`version ${version} (${commit})`);
}
