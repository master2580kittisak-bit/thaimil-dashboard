/**
 * งานเบื้องหลัง: ซิงก์สังกัดที่ถึงกำหนด, อัปตราหน่วย, ส่ง Log เข้า Discord
 * ไม่ผูกกับตัวจับเวลา: บน Vercel เรียกตอนมีคนใช้เว็บและจาก /api/cron, ในเครื่องเรียกจาก setInterval
 * แต่ละงานจองแถวในฐานข้อมูลก่อนทำ จึงรันพร้อมกันหลายอินสแตนซ์ได้
 */
import type { Db } from "../db/index.js";
import { pruneActivity } from "./activity.js";
import { pruneFeed } from "./gameFeed.js";
import { pruneGameEvents } from "./gameLink.js";
import type { TeamSyncer } from "./teamSync.js";

const EVERY_MS = 30_000;

export function createJobs(db: Db, syncer: TeamSyncer, processUnits: () => Promise<void>, notify: () => Promise<void>, trainingBoard: () => Promise<void> = async () => {}, gameStage: () => Promise<unknown> = async () => {}, prizes: () => Promise<unknown> = async () => {}, cards: () => Promise<unknown> = async () => {}) {
  let last = 0;

  async function step(name: string, job: () => Promise<unknown>) {
    try {
      await job();
    } catch (err) {
      console.error(`job ${name}:`, (err as Error).message);
    }
  }

  async function runAll() {
    last = Date.now();
    await step("sync", () => syncer.runDue());
    await step("units", processUnits);
    await step("training", trainingBoard);
    await step("stage", gameStage);
    await step("prizes", prizes);
    await step("cards", cards);
    await step("discord", notify);
  }

  return {
    runAll,
    async daily() {
      await runAll();
      await step("prune", () => pruneActivity(db));
      await step("prune game events", () => pruneGameEvents(db));
      await step("prune game feed", () => pruneFeed(db));
    },
    /** เรียกหลังคำขอของผู้ใช้: ส่ง Log ทันที ส่วนงานค้างทำไม่ถี่กว่าทุก 30 วินาทีต่ออินสแตนซ์ */
    async kick() {
      if (Date.now() - last >= EVERY_MS) await runAll();
      else await step("discord", notify);
    },
  };
}
export type Jobs = ReturnType<typeof createJobs>;
