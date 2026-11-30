/**
 * ควบคุมเกมจากเว็บ (!menu / !g / แบน) เฉพาะเจ้าของเว็บ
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

async function requireOwner(db: Db, actorId: number) {
  // ผูกกับบทบาทเจ้าของโดยตรง ไม่ใช่สิทธิ์ที่แจกต่อได้
  if (!(await loadAccess(db, actorId))?.isOwner) throw new ActionError(403, "เฉพาะเจ้าของเว็บเท่านั้น");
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

  return {
    async catalog(actorId: number) {
      await requireOwner(db, actorId);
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
      };
    },

    async holdings(actorId: number, name: string) {
      await requireOwner(db, actorId);
      const user = await find(name);
      const data = ((await cloud.readEntry(user.id)) ?? {}) as Record<string, unknown>;
      const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
      const ban = await cloud.getRestriction(user.id).catch(() => null);
      return { user, titles: list(data.Titles), units: list(data.TeamUnits), badges: list(data.Badge), ban };
    },

    async run(actorId: number, command: GameCommand) {
      await requireOwner(db, actorId);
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
      await requireOwner(db, actorId);
      return cloud.listRestrictions();
    },

    async ban(actorId: number, input: z.infer<typeof banSchema>) {
      await requireOwner(db, actorId);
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
      await requireOwner(db, actorId);
      await cloud.setRestriction(userId, { active: false, displayReason: "", privateReason: "", excludeAltAccounts: false });
      await audit(db, { actorId, source: "web", action: "game.unban", detail: { roblox: userId } });
    },
  };
}
export type GameControl = ReturnType<typeof createGameControl>;
