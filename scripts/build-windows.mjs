/**
 * สร้างแอป Windows: node scripts/build-windows.mjs <โฟลเดอร์ที่แตก NuGet Microsoft.Web.WebView2 ไว้> <โฟลเดอร์ผลลัพธ์>
 * ใช้ csc.exe ของ .NET Framework ที่มากับ Windows และ Inno Setup 6
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { record } from "./downloads.mjs";

const [sdk, out] = process.argv.slice(2).map((p) => resolve(p));
if (!sdk || !out) throw new Error("ต้องระบุโฟลเดอร์ WebView2 SDK และโฟลเดอร์ผลลัพธ์");
const app = join(out, "app");
mkdirSync(app, { recursive: true });
const libs = ["Core", "WinForms"].map((n) => join(sdk, `lib/net462/Microsoft.Web.WebView2.${n}.dll`));
for (const file of [...libs, join(sdk, "runtimes/win-x64/native/WebView2Loader.dll")]) copyFileSync(file, join(app, file.split(/[\\/]/).pop()));
copyFileSync(join(sdk, "LICENSE.txt"), join(app, "WebView2-LICENSE.txt"));

const framework = join(process.env.WINDIR, "Microsoft.NET/Framework64/v4.0.30319");
execFileSync(join(framework, "csc.exe"), [
  "/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/utf8output", "/warnaserror",
  `/out:${join(app, "ThaharnSiam.exe")}`, "/win32icon:app.ico", "/win32manifest:app.manifest",
  "/r:System.dll", "/r:System.Drawing.dll", "/r:System.Windows.Forms.dll", ...libs.map((l) => `/r:${l}`), "App.cs",
], { cwd: "apps/windows", stdio: "inherit" });
execFileSync("C:/Program Files (x86)/Inno Setup 6/ISCC.exe", ["/Q", `/DOut=${out}`, "setup.iss"], { cwd: "apps/windows", stdio: "inherit" });
copyFileSync(join(out, "ThaharnSiam-Setup.exe"), "web/public/downloads/ThaharnSiam-Setup.exe");
record("windows", "ThaharnSiam-Setup.exe", "1.0.0");
