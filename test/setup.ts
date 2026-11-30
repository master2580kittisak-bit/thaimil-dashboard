/**
 * ปกติเทสต์ใช้ PGlite ในหน่วยความจำ
 * ถ้าตั้ง TEST_PG_URL (เช่นใน CI) จะรันกับ PostgreSQL จริง โดยสร้างฐานข้อมูลใหม่ให้แต่ละครั้งที่เปิด
 */
import { randomUUID } from "node:crypto";
import { vi } from "vitest";

vi.mock("../src/server/db/index.js", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/server/db/index.js")>();
  const admin = process.env.TEST_PG_URL;
  if (!admin) return real;
  return {
    ...real,
    openDb: async (url: string, dataDir?: string) => {
      if (url) return real.openDb(url, dataDir);
      const name = `t_${randomUUID().replaceAll("-", "")}`;
      const root = await real.openDb(admin);
      await root.exec(`CREATE DATABASE ${name}`);
      await root.close();
      const target = new URL(admin);
      target.pathname = `/${name}`;
      return real.openDb(target.toString());
    },
  };
});
