import { mkdirSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

export interface Queryable {
  query<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
}
export interface Db extends Queryable {
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/** มี DATABASE_URL = PostgreSQL จริง, ไม่มี = PGlite (ไม่ใส่ dataDir = อยู่ในหน่วยความจำ) */
export async function openDb(url: string, dataDir?: string): Promise<Db> {
  if (url) {
    const { default: pg } = await import("pg");
    // บน serverless แต่ละอินสแตนซ์ใช้การเชื่อมต่อน้อยและคืนเร็ว (ใช้ URL แบบ pooled ของ Neon)
    const serverless = !!process.env.VERCEL;
    const pool = new pg.Pool({
      // sslmode=require ของ Neon: ตรวจใบรับรองเต็มรูปแบบ
      connectionString: url.replace("sslmode=require", "sslmode=verify-full"),
      max: serverless ? 3 : 10,
      idleTimeoutMillis: serverless ? 5_000 : 30_000,
      connectionTimeoutMillis: 15_000,
    });
    pool.on("error", (err) => console.error("pg pool:", err.message));
    const wrap = (c: { query(sql: string, params?: any[]): Promise<{ rows: any[] }> }): Queryable => ({
      query: async (sql, params) => (await c.query(sql, params as any[])).rows,
      exec: async (sql) => void (await c.query(sql)),
    });
    return {
      ...wrap(pool),
      async tx(fn) {
        const client = await pool.connect();
        try {
          await client.query("BEGIN");
          const out = await fn(wrap(client));
          await client.query("COMMIT");
          return out;
        } catch (err) {
          await client.query("ROLLBACK").catch(() => {});
          throw err;
        } finally {
          client.release();
        }
      },
      close: () => pool.end(),
    };
  }

  const { PGlite } = await import("@electric-sql/pglite");
  if (dataDir) mkdirSync(dataDir, { recursive: true });
  const lite = new PGlite(dataDir);
  await lite.waitReady;
  const wrap = (c: Pick<typeof lite, "query" | "exec">): Queryable => ({
    query: async (sql, params) => (await c.query(sql, params as any[])).rows as any[],
    exec: async (sql) => void (await c.exec(sql)),
  });
  return {
    ...wrap(lite),
    tx: <T>(fn: (q: Queryable) => Promise<T>) => lite.transaction((t) => fn(wrap(t as any))) as Promise<T>,
    close: () => lite.close(),
  };
}

const MIGRATIONS = fileURLToPath(new URL("../../../migrations/", import.meta.url));

export async function migrate(db: Db): Promise<void> {
  const names = (await readdir(MIGRATIONS)).filter((f) => f.endsWith(".sql")).sort();
  await db.tx(async (q) => {
    // หลายอินสแตนซ์อาจเริ่มพร้อมกัน: ให้ migrate ได้ทีละตัว
    await q.query("SELECT pg_advisory_xact_lock(727274)");
    await q.exec("CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY)");
    const done = new Set((await q.query<{ name: string }>("SELECT name FROM schema_migrations")).map((r) => r.name));
    for (const name of names) {
      if (done.has(name)) continue;
      await q.exec(await readFile(MIGRATIONS + name, "utf8"));
      await q.query("INSERT INTO schema_migrations (name) VALUES ($1)", [name]);
    }
  });
}
