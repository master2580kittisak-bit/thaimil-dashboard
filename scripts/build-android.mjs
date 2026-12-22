/**
 * สร้างและเซ็น APK โดยไม่ใช้ Gradle: node scripts/build-android.mjs <โฟลเดอร์เครื่องมือ> <โฟลเดอร์ผลลัพธ์>
 * เครื่องมือ: jre/ build-tools/ android.jar ecj.jar และ libs/*.jar (androidx.browser กับที่มันใช้)
 * กุญแจเซ็นอยู่ที่ .keys/android.p12 รหัสอยู่ใน .env (ANDROID_KEY_PASSWORD) ห้ามหาย: กุญแจใหม่อัปเดตแอปเดิมไม่ได้
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { record } from "./downloads.mjs";

const VERSION = ["1", "1.0.0"]; // [versionCode, versionName] เพิ่มเลขทุกครั้งที่ออกไฟล์ใหม่
const PACKAGE = "com.thaharnsiam.rta";
const [tools, out] = process.argv.slice(2).map((p) => resolve(p));
if (!tools || !out) throw new Error("ต้องระบุโฟลเดอร์เครื่องมือและโฟลเดอร์ผลลัพธ์");
if (existsSync(".env")) process.loadEnvFile(".env");

const run = (file, args, options = {}) => execFileSync(file, args, { stdio: ["ignore", "pipe", "inherit"], ...options });
const java = (...args) => run(join(tools, "jre/bin/java.exe"), args);
const bt = join(tools, "build-tools");
const sdk = join(tools, "android.jar");
const libs = readdirSync(join(tools, "libs")).map((f) => join(tools, "libs", f));
const src = resolve("apps/android");
const work = join(out, "build");
rmSync(work, { recursive: true, force: true });
for (const dir of ["gen", "classes", "dex"]) mkdirSync(join(work, dir), { recursive: true });

run(join(bt, "aapt2.exe"), ["compile", "--dir", join(src, "res"), "-o", join(work, "res.zip")]);
run(join(bt, "aapt2.exe"), [
  "link", "-I", sdk, "--manifest", join(src, "AndroidManifest.xml"), "--java", join(work, "gen"), "-o", join(work, "base.apk"),
  "--min-sdk-version", "23", "--target-sdk-version", "35", "--version-code", VERSION[0], "--version-name", VERSION[1], join(work, "res.zip"),
]);
java("-jar", join(tools, "ecj.jar"), "-8", "-encoding", "UTF-8", "-nowarn", "-cp", [sdk, ...libs].join(";"), "-d", join(work, "classes"), join(src, "src"), join(work, "gen"));
run(join(tools, "jre/bin/java.exe"), ["-cp", join(bt, "lib/d8.jar"), "com.android.tools.r8.R8", "--release", "--min-api", "23", "--lib", sdk, "--pg-conf", join(src, "rules.pro"), "--output", join(work, "dex"),
  ...readdirSync(join(work, "classes"), { recursive: true }).filter((f) => f.endsWith(".class")).map((f) => join(work, "classes", f)), ...libs]);
run(join(bt, "aapt.exe"), ["add", join(work, "base.apk"), "classes.dex"], { cwd: join(work, "dex") });
run(join(bt, "zipalign.exe"), ["-f", "-p", "4", join(work, "base.apk"), join(work, "aligned.apk")]);

const key = resolve(".keys/android.p12");
if (!existsSync(key)) {
  if (process.env.ANDROID_KEY_PASSWORD) throw new Error("มีรหัสใน .env แต่ไม่พบ .keys/android.p12 ให้กู้ไฟล์กุญแจเดิมก่อน");
  process.env.ANDROID_KEY_PASSWORD = randomBytes(24).toString("base64url");
  mkdirSync(".keys", { recursive: true });
  run(join(tools, "jre/bin/keytool.exe"), ["-genkeypair", "-keystore", key, "-storetype", "PKCS12", "-alias", "rta", "-keyalg", "RSA", "-keysize", "3072", "-validity", "18250", "-dname", "CN=Thaharn Siam RTA", "-storepass:env", "ANDROID_KEY_PASSWORD"]);
  appendFileSync(".env", `\n# รหัสกุญแจเซ็นแอป Android (.keys/android.p12)\nANDROID_KEY_PASSWORD=${process.env.ANDROID_KEY_PASSWORD}\n`);
}
const apk = join(out, "ThaharnSiam.apk");
java("-jar", join(bt, "lib/apksigner.jar"), "sign", "--ks", key, "--ks-key-alias", "rta", "--ks-pass", "env:ANDROID_KEY_PASSWORD", "--out", apk, join(work, "aligned.apk"));
const certs = java("-jar", join(bt, "lib/apksigner.jar"), "verify", "--verbose", "--print-certs", apk).toString();
console.log(certs);
const print = certs.match(/certificate SHA-256 digest: ([0-9a-f]{64})/)[1].toUpperCase().match(/../g).join(":");
mkdirSync("web/public/.well-known", { recursive: true });
writeFileSync("web/public/.well-known/assetlinks.json", `${JSON.stringify([{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: PACKAGE, sha256_cert_fingerprints: [print] } }], null, 2)}\n`);
copyFileSync(apk, "web/public/downloads/ThaharnSiam.apk");
record("android", "ThaharnSiam.apk", VERSION[1]);
