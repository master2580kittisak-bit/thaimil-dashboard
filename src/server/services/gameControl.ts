/**
 * ควบคุมเกมจากเว็บ (!menu / !g / แบน) เจ้าของเว็บ และบอร์ดบริหาร (มีข้อจำกัดใน checkBoard)
 * คำสั่งถูกเขียนลง DataStore แล้วส่งแค่เลขคำสั่งผ่าน MessagingService
 * สคริปต์ Server.WebControl ในแมพอ่าน ทำงาน และเขียนผลกลับมา
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Db } from "../db/index.js";
import { loadAccess } from "./access.js";
import { audit } from "./audit.js";
import { ActionError } from "./errors.js";
import type { OpenCloud } from "./openCloud.js";
import type { RobloxApi } from "./roblox.js";

const username = z.string().trim().regex(/^[A-Za-z0-9_]{3,20}$/, "Username ไม่ถูกต้อง");
const itemId = z.string().trim().min(1).max(60);
const kind = z.enum(["title", "unit"]);
const rgb = z.array(z.number().min(0).max(1)).length(3);

export const commandSchema = z.discriminatedUnion("cmd", [
  z.object({ cmd: z.enum(["title.give", "title.remove", "unit.give", "unit.remove", "badge.give", "badge.remove"]), username, id: itemId }),
  z.object({ cmd: z.enum(["title.removeAll", "unit.removeAll", "rainbow.give", "rainbow.remove"]), username }),
  z.object({
    cmd: z.literal("def.save"),
    kind,
    id: itemId.nullable().default(null),
    text: z.string().trim().min(1).max(60),
    bg: rgb,
    fg: rgb,
    iconId: z.string().regex(/^\d{0,19}$/).default(""),
  }),
  z.object({ cmd: z.literal("def.delete"), kind, id: itemId }),
  z.object({ cmd: z.literal("perms.set"), titles: z.array(itemId).max(200), units: z.array(itemId).max(200) }),
]);
export type GameCommand = z.infer<typeof commandSchema>;

export const banSchema = z.object({
  username,
  /** null = ถาวร */
  days: z.number().int().min(1).max(3650).nullable(),
  displayReason: z.string().trim().min(1).max(400),
  privateReason: z.string().trim().max(1000).default(""),
  includeAlts: z.boolean().default(true),
});

async function requireExecutive(db: Db, actorId: number) {
  // ผูกกับบทบาทเจ้าของ/บอร์ดโดยตรง ไม่ใช่สิทธิ์ที่แจกต่อได้
  const access = await loadAccess(db, actorId);
  if (!access?.isExecutive) throw new ActionError(403, "เฉพาะเจ้าของเว็บหรือบอร์ดบริหาร");
  return access;
}

type Grants = { titles: string[]; units: string[] };

async function execGrants(db: Db): Promise<Grants> {
  const rows = await db.query<{ kind: "title" | "unit"; item_id: string }>("SELECT kind,item_id FROM exec_grants ORDER BY item_id");
  const of = (kind: string) => rows.filter((r) => r.kind === kind).map((r) => r.item_id);
  return { titles: of("title"), units: of("unit") };
}

/** ข้อจำกัดของบอร์ดบริหาร (เจ้าของไม่ถูกจำกัด) */
function checkBoard(command: GameCommand, allowed: Grants, inGame: Grants) {
  const deny = (message: string) => new ActionError(403, message);
  const may = (kind: "title" | "unit", id: string) => (kind === "title" ? allowed.titles : allowed.units).includes(id);
  const blocked = "เจ้าของยังไม่ได้อนุญาตให้บอร์ดบริหารใช้รายการนี้";
  switch (command.cmd) {
    case "rainbow.give":
    case "rainbow.remove":
      throw deny("เรนโบว์จัดการได้เฉพาะเจ้าของเท่านั้น");
    case "title.removeAll":
    case "unit.removeAll":
      throw deny("ถอดทั้งหมดได้เฉพาะเจ้าของ ให้ถอดทีละรายการที่ได้รับอนุญาต");
    case "title.give":
    case "title.remove":
      if (!may("title", command.id)) throw deny(blocked);
      return;
    case "unit.give":
    case "unit.remove":
      if (!may("unit", command.id)) throw deny(blocked);
      return;
    case "def.save":
      if (command.id && !may(command.kind, command.id)) throw deny(blocked);
      return;
    case "def.delete":
      if (!may(command.kind, command.id)) throw deny(blocked);
      return;
    case "perms.set":
      // เปลี่ยนได้เฉพาะรายการที่ตัวเองได้รับอนุญาต ที่เหลือต้องคงเดิม
      for (const [kind, next, now] of [["title", command.titles, inGame.titles], ["unit", command.units, inGame.units]] as const) {
        const changed = [...next.filter((x) => !now.includes(x)), ...now.filter((x) => !next.includes(x))];
        if (changed.some((x) => !may(kind, x))) throw deny(blocked);
      }
  }
}

export function createGameControl(db: Db, cloud: OpenCloud, roblox: RobloxApi, { pollMs = 1000, polls = 12 } = {}) {
  const wait = () => new Promise((r) => setTimeout(r, pollMs));

  async function find(name: string) {
    const user = await roblox.findUser(name);
    if (!user) throw new ActionError(404, "ไม่พบชื่อผู้ใช้ Roblox นี้");
    return user;
  }

  const defs = async (key: string) =>
    Object.entries(((await cloud.readEntry(key)) ?? {}) as Record<string, any>)
      .filter(([, d]) => d && typeof d === "object" && typeof d.text === "string")
      .map(([id, d]) => ({ id, text: d.text as string, bg: d.bgColor, fg: d.textColor, iconId: String(d.iconId ?? "") }))
      .sort((a, b) => a.text.localeCompare(b.text, "th"));

  const inGamePerms = async (): Promise<Grants> => {
    const perms = (await cloud.readEntry("GLOBAL_GRANT_PERMS")) as any;
    return { titles: Object.keys(perms?.titles ?? {}), units: Object.keys(perms?.units ?? {}) };
  };

  return {
    /** เจ้าของติ๊กว่าบอร์ดบริหารใช้ Title/หน่วยงานไหนได้บ้าง */
    async setExecGrants(actorId: number, grants: Grants) {
      if (!(await loadAccess(db, actorId))?.isOwner) throw new ActionError(403, "เฉพาะเจ้าของเท่านั้น");
      await db.tx(async (q) => {
        await q.query("DELETE FROM exec_grants");
        for (const [kind, ids] of [["title", grants.titles], ["unit", grants.units]] as const)
          for (const item of new Set(ids)) await q.query("INSERT INTO exec_grants (kind,item_id) VALUES ($1,$2)", [kind, item]);
        await audit(q, {
          actorId,
          source: "web",
          action: "exec.grants",
          detail: { result: `Title ${grants.titles.length} รายการ หน่วยงาน ${grants.units.length} รายการ` },
        });
      });
    },

    async catalog(actorId: number) {
      const access = await requireExecutive(db, actorId);
      const [titles, units, perms, catalog] = await Promise.all([
        defs("GLOBAL_TITLE_DEFS"),
        defs("GLOBAL_TEAMUNIT_DEFS"),
        cloud.readEntry("GLOBAL_GRANT_PERMS") as Promise<any>,
        cloud.readEntry("GLOBAL_WEB_CATALOG") as Promise<any>,
      ]);
      return {
        titles,
        units,
        badges: Array.isArray(catalog?.badges) ? (catalog.badges as string[]) : [],
        perms: { titles: Object.keys(perms?.titles ?? {}), units: Object.keys(perms?.units ?? {}) },
        /** true = ผู้ใช้นี้เป็นบอร์ดบริหาร ถูกจำกัดตาม allowed */
        limited: !access.isOwner,
        allowed: await execGrants(db),
      };
    },

    async holdings(actorId: number, name: string) {
      await requireExecutive(db, actorId);
      const user = await find(name);
      const data = ((await cloud.readEntry(user.id)) ?? {}) as Record<string, unknown>;
      const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      const ban = await cloud.getRestriction(user.id).catch(() => null);
      return { user, titles: list(data.Titles), units: list(data.TeamUnits), badges: list(data.Badge), ban };
    },

    async run(actorId: number, command: GameCommand) {
      const access = await requireExecutive(db, actorId);
      if (!access.isOwner)
        checkBoard(command, await execGrants(db), command.cmd === "perms.set" ? await inGamePerms() : { titles: [], units: [] });
      const [actor] = await db.query<{ name: string }>("SELECT discord_name AS name FROM users WHERE id=$1", [actorId]);
      const target = "username" in command ? await find(command.username) : null;
      const id = randomUUID();
      const key = `WEBCMD_${id}`;
      const record = {
        status: "pending",
        issuedAt: Math.floor(Date.now() / 1000),
        admin: actor!.name,
        filterUserId: Number(await cloud.keyOwner()),
        ...command,
        ...(target && { userId: Number(target.id), username: target.name }),
      };
      await cloud.writeEntry(key, record);
      await cloud.publish("WebCommand", { id });

      let result: { ok: boolean; msg: string } | null = null;
      let claimed = false;
      for (let i = 0; i < polls && !result; i++) {
        await wait();
        const now = (await cloud.readEntry(key)) as any;
        claimed = now?.status === "claimed" || now?.status === "done";
        if (now?.status === "done") result = { ok: now.ok === true, msg: String(now.msg ?? "") };
      }
      if (!result) {
        // ยังไม่มีใครรับ: ปิดคำสั่งไว้ ไม่ให้ทำงานทีหลังโดยไม่รู้ตัว
        if (!claimed) await cloud.writeEntry(key, { ...record, status: "expired" }).catch(() => {});
        const online = command.cmd.startsWith("badge.") || command.cmd.startsWith("rainbow.");
        result = {
          ok: false,
          msg: claimed
            ? "เซิร์ฟเวอร์รับคำสั่งแล้วแต่ยังไม่ส่งผลกลับ ตรวจในเกมก่อนสั่งซ้ำ"
            : online
              ? "ทำได้เฉพาะตอนผู้เล่นออนไลน์: ไม่พบผู้เล่นในเซิร์ฟเวอร์ใดเลย"
              : "ไม่มีเซิร์ฟเวอร์เกมตอบรับ (ต้องมีเซิร์ฟเวอร์เปิดอยู่อย่างน้อย 1)",
        };
      }
      await audit(db, {
        actorId,
        source: "web",
        action: "game.command",
        detail: {
          command: command.cmd,
          ...(target && { roblox: target.name }),
          ...("id" in command && command.id && { item: command.id }),
          ...("text" in command && { item: command.text }),
          result: result.ok ? "สำเร็จ" : result.msg,
        },
      });
      return result;
    },

    async bans(actorId: number) {
      await requireExecutive(db, actorId);
      return cloud.listRestrictions();
    },

    async ban(actorId: number, input: z.infer<typeof banSchema>) {
      await requireExecutive(db, actorId);
      const user = await find(input.username);
      if (user.id === (await cloud.keyOwner())) throw new ActionError(409, "แบนเจ้าของเกมไม่ได้");
      await cloud.setRestriction(user.id, {
        active: true,
        ...(input.days && { duration: `${input.days * 86400}s` }),
        displayReason: input.displayReason,
        privateReason: input.privateReason || input.displayReason,
        excludeAltAccounts: !input.includeAlts,
      });
      await audit(db, {
        actorId,
        source: "web",
        action: "game.ban",
        detail: { roblox: user.name, item: input.days ? `${input.days} วัน` : "ถาวร", reason: input.displayReason },
      });
    },

    async unban(actorId: number, userId: string) {
      await requireExecutive(db, actorId);
      await cloud.setRestriction(userId, { active: false, displayReason: "", privateReason: "", excludeAltAccounts: false });
      await audit(db, { actorId, source: "web", action: "game.unban", detail: { roblox: userId } });
    },
  };
}
export type GameControl = ReturnType<typeof createGameControl>;
