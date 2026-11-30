/** เซิร์ฟเวอร์แบบรันค้าง สำหรับพัฒนาในเครื่อง (บน Vercel ใช้ vercel.ts) */
import { createServer } from "./bootstrap.js";

const { app, db, config, jobs } = await createServer({});
await app.listen({ port: config.PORT, host: config.NODE_ENV === "production" ? "0.0.0.0" : "127.0.0.1" });

let working = false;
const worker = setInterval(async () => {
  if (working) return;
  working = true;
  await jobs.runAll().finally(() => (working = false));
}, 10_000);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    clearInterval(worker);
    await app.close();
    await db.close();
    process.exit(0);
  });
}
