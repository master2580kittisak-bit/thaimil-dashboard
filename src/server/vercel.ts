/** จุดเข้าสำหรับ Vercel Functions (ไฟล์ api/index.js เรียกตัวนี้หลัง build) */
import type { IncomingMessage, ServerResponse } from "node:http";
import { waitUntil } from "@vercel/functions";
import { createServer } from "./bootstrap.js";

type App = Awaited<ReturnType<typeof createServer>>["app"];
let ready: Promise<App> | null = null;

async function start(): Promise<App> {
  process.env.NODE_ENV = "production";
  const { app } = await createServer({ background: (task) => waitUntil(task), autoJobs: true });
  await app.ready();
  return app;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  // สร้างครั้งเดียวต่ออินสแตนซ์ ถ้าล้มเหลวให้คำขอถัดไปลองใหม่
  ready ??= start().catch((err) => {
    ready = null;
    throw err;
  });
  let app: App;
  try {
    app = await ready;
  } catch (err) {
    console.error("startup failed:", (err as Error).message);
    res.writeHead(500, { "content-type": "application/json" }).end(JSON.stringify({ error: "ระบบเริ่มทำงานไม่สำเร็จ" }));
    return;
  }
  const finished = new Promise<void>((resolve) => res.once("close", () => resolve()));
  app.server.emit("request", req, res);
  await finished;
}
