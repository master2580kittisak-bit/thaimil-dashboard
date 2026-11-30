import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { handleCommand, type BotRequest } from "../src/server/bot/commands.js";
import { COMMANDS } from "../src/server/bot/definitions.js";
import { migrate, openDb, type Db } from "../src/server/db/index.js";
import { upsertMember } from "../src/server/services/auth.js";
import { seed } from "../src/server/services/permissions.js";
import { createSyncer, type TeamSyncer } from "../src/server/services/teamSync.js";

const OWNER = "100000000000000001";
const SOLDIER = "100000000000000002";
const COMMANDER = "100000000000000003";
const game = new Set<string>();

let db: Db;
let syncer: TeamSyncer;
let soldierId: number;

const run = (actorDiscordId: string, command: BotRequest["command"], targetDiscordId?: string, team?: string) =>
  handleCommand(db, syncer, { command, actorDiscordId, targetDiscordId, team });

describe("คำสั่งบอท", () => {
  beforeAll(async () => {
    db = await openDb("");
    await migrate(db);
    await seed(db);
    syncer = createSyncer(db, {
      findUser: async () => null,
      getAbout: async () => "",
      readPlayerState: async () => ({ trainingDone: true, unlockedTeams: [...game] }),
      setTeam: async (_id, team, on) => void (on ? game.add(team) : game.delete(team)),
      publishTeam: async () => {},
    });
    await upsertMember(db, { id: OWNER, name: "owner", avatar: null }, OWNER);
    soldierId = await upsertMember(db, { id: SOLDIER, name: "@everyone", avatar: null }, OWNER);
    const commanderId = await upsertMember(db, { id: COMMANDER, name: "commander", avatar: null }, OWNER);
    await db.query("INSERT INTO roblox_accounts (user_id,roblox_id,username,display_name) VALUES ($1,'11','soldier','S')", [soldierId]);
    await db.query("UPDATE users SET status='active' WHERE id=$1", [commanderId]);
    const [role] = await db.query("INSERT INTO roles (name,level,color) VALUES ('ผบ.',100,'#000000') RETURNING id");
    for (const p of ["member.view", "team.unlock", "team.lock"])
      await db.query("INSERT INTO role_permissions VALUES ($1,$2)", [role!.id, p]);
    await db.query("INSERT INTO user_roles (user_id,role_id,team_scope) VALUES ($1,$2,'กรมทหารพราน')", [commanderId, role!.id]);
  });
  afterAll(() => db.close());

  it("คนไม่ลงทะเบียนใช้ไม่ได้ และคนไม่มีสิทธิ์ดู/สั่งคนอื่นไม่ได้", async () => {
    expect(await run("999999999999999999", "เช็ก")).toContain("ยังไม่ได้ลงทะเบียน");
    expect(await run(SOLDIER, "เช็ก")).toContain("รอเปิดใช้งาน");
    for (const command of ["เช็ก", "ประวัติ"] as const) expect(await run(SOLDIER, command, OWNER)).toContain("ไม่มีสิทธิ์");
    expect(await run(SOLDIER, "ปลดล็อก", SOLDIER, "กองทัพบก")).toContain("ไม่มีสิทธิ์");
    expect(game.size).toBe(0);
  });

  it("ชื่อผู้ใช้ในคำตอบกลายเป็น mention ไม่ได้", async () => {
    const reply = await run(OWNER, "เช็ก", SOLDIER);
    expect(reply).toContain(String.raw`\@everyone`); // ถูก escape
    expect(reply).not.toMatch(/(?<!\\)@everyone/); // ไม่มีตัวที่ไม่ได้ escape
  });

  it("เจ้าของปลดล็อก/ล็อกได้ และ Log ระบุว่ามาจากบอท", async () => {
    expect(await run(OWNER, "ปลดล็อก", SOLDIER, "กองทัพบก")).toContain("เรียบร้อย");
    expect(game.has("กองทัพบก")).toBe(true);
    expect(await run(OWNER, "เช็ก", SOLDIER)).toContain("กองทัพบก");
    expect(await run(OWNER, "ล็อก", SOLDIER, "กองทัพบก")).toContain("เรียบร้อย");
    expect(game.size).toBe(0);
    const [log] = await db.query("SELECT source,action FROM audit_logs ORDER BY id DESC LIMIT 1");
    expect(log).toEqual({ source: "bot", action: "team.lock" });
    expect(await run(OWNER, "ประวัติ", SOLDIER)).toContain("ล็อกสังกัด");
  });

  it("ผู้บังคับกรมสั่งได้เฉพาะกรมตัวเอง และดูประวัติคนอื่นไม่ได้", async () => {
    expect(await run(COMMANDER, "ปลดล็อก", SOLDIER, "กรมทหารพราน")).toContain("เรียบร้อย");
    expect(await run(COMMANDER, "ปลดล็อก", SOLDIER, "สำนักพระราชวัง")).toContain("ไม่มีสิทธิ์");
    expect(await run(COMMANDER, "ประวัติ", SOLDIER)).toContain("ไม่มีสิทธิ์");
    expect(await run(COMMANDER, "ปลดล็อก", OWNER, "กรมทหารพราน")).toContain("ลำดับต่ำกว่า");
  });

  it("ถูกระงับแล้วใช้คำสั่งไม่ได้", async () => {
    await db.query("UPDATE users SET status='suspended' WHERE id=$1", [soldierId]);
    expect(await run(SOLDIER, "เช็ก")).toContain("ไม่มีสิทธิ์");
  });

  it("นิยามคำสั่งผ่านข้อจำกัดของ Discord", () => {
    for (const c of COMMANDS as any[]) {
      expect(c.name).toMatch(/^[-_'\p{L}\p{N}\p{sc=Thai}]{1,32}$/u);
      for (const o of c.options) {
        expect(o.name).toMatch(/^[-_'\p{L}\p{N}\p{sc=Thai}]{1,32}$/u);
        expect(o.choices?.length ?? 0).toBeLessThanOrEqual(25);
      }
    }
  });
});
