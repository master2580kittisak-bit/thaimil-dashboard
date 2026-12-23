import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createBoards, renderAppBoard } from "../src/server/services/appBoard.js";
import { COURT_ROOM } from "../src/server/services/channelBoard.js";
import { voiceRooms } from "../src/server/services/court.js";
import { migrate, openDb } from "../src/server/db/index.js";
import downloads from "../web/src/downloads.json" with { type: "json" };

afterEach(() => vi.restoreAllMocks());

describe("แอป", () => {
  it("ไฟล์โหลดตรงกับลายนิ้วมือที่หน้าติดตั้งแสดง", () => {
    for (const d of Object.values(downloads)) {
      const data = readFileSync(`web/public${d.url}`);
      expect(data.length).toBe(d.bytes);
      expect(createHash("sha256").update(data).digest("hex")).toBe(d.sha256);
    }
  });

  it("ปุ่มในห้อง Discord ชี้ไปไฟล์ที่มีจริง", () => {
    const urls = renderAppBoard("https://x.test").components.flatMap((r) => r.components.map((b) => b.url));
    expect(urls).toHaveLength(5);
    for (const url of urls.filter((u) => u.includes("/downloads/"))) expect(existsSync(`web/public${new URL(url).pathname}`)).toBe(true);
  });

  it("manifest และหน้าออฟไลน์ใช้ไฟล์ที่มีจริง", () => {
    const manifest = JSON.parse(readFileSync("web/public/manifest.webmanifest", "utf8"));
    for (const icon of manifest.icons) expect(existsSync(`web/public${icon.src}`)).toBe(true);
    expect(readFileSync("web/public/offline.html", "utf8")).not.toMatch(/<script/);
    expect(JSON.parse(readFileSync("web/public/.well-known/assetlinks.json", "utf8"))[0].target.package_name).toBe("com.thaharnsiam.rta");
  });

  it("บอทสร้างห้องและโพสต์ครั้งเดียว", async () => {
    const db = await openDb("");
    await migrate(db);
    const posts: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const path = String(url).replace("https://discord.com/api/v10", "");
      if (init?.method === "POST") posts.push(`${path} ${(JSON.parse(String(init.body)) as { name?: string }).name ?? "message"}`);
      return Response.json(path.endsWith("/channels") && init?.method === "GET" ? [] : { id: String(posts.length) });
    });
    const sync = createBoards(db, "t", "g", "https://x.test");
    await sync();
    await sync();
    expect(posts.filter((p) => p.includes("โหลดแอป"))).toHaveLength(1);
    expect(posts.filter((p) => p.includes("เงินเดือนและกองทุน"))).toHaveLength(1);
    expect(posts.filter((p) => p.includes("ภารกิจและศาลทหาร"))).toHaveLength(1);
    expect(posts.filter((p) => p.endsWith("message"))).toHaveLength(4); // บัตร แอป การเงิน ศาล
    expect(posts.filter((p) => p.endsWith(COURT_ROOM))).toHaveLength(1);
  });

  it("รายชื่อห้องนัดศาลไม่มีห้องนับสมาชิก และห้องศาลอยู่บนสุด", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => Response.json([
      { id: "1", name: "👥 Member All : 327", type: 2, position: 0 },
      { id: "2", name: "เวที", type: 13, position: 1 },
      { id: "3", name: COURT_ROOM, type: 2, position: 9 },
      { id: "4", name: "แชท", type: 0, position: 2 },
    ]));
    expect((await voiceRooms("t", "g")()).map((r) => r.id)).toEqual(["3", "2"]);
  });
});
