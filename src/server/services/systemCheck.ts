/**
 * ตรวจความพร้อมของระบบภายนอก (เฉพาะเจ้าของเว็บ)
 * ไม่แก้ยศหรือบทบาทของใคร ข้อที่ส่งข้อมูลออกมีแค่ ping เข้าเกม และไม่คืนค่ากุญแจใด ๆ
 */
import type { Config } from "../config.js";
import type { Db } from "../db/index.js";
import { loadAccess } from "./access.js";
import { ActionError } from "./errors.js";
import { pingGame } from "./gameLink.js";
import { isLadder, sameRankKey } from "./group.js";
import type { GroupApi } from "./groupApi.js";
import type { OpenCloud } from "./openCloud.js";

export interface Check {
  id: string;
  label: string;
  status: "ok" | "warn" | "fail";
  detail: string;
}
type Result = Pick<Check, "status" | "detail">;
const ok = (detail: string): Result => ({ status: "ok", detail });
const warn = (detail: string): Result => ({ status: "warn", detail });
const fail = (detail: string): Result => ({ status: "fail", detail });

const ADMINISTRATOR = 1n << 3n;
export const BOT_PERMISSIONS: [bigint, string][] = [
  [1n << 10n, "View Channels"],
  [1n << 11n, "Send Messages"],
  [1n << 14n, "Embed Links"],
  [1n << 27n, "Manage Nicknames"],
  [1n << 28n, "Manage Roles"],
];
const INVITE_BITS = BOT_PERMISSIONS.reduce((sum, [bit]) => sum | bit, 0n);

/** ลิงก์เชิญบอทที่ขอสิทธิ์ครบ (เปิดซ้ำได้แม้บอทอยู่ในเซิร์ฟเวอร์แล้ว) */
export const botInviteUrl = (clientId: string, guildId: string) =>
  `https://discord.com/oauth2/authorize?client_id=${clientId}&scope=bot+applications.commands&permissions=${INVITE_BITS}` +
  (guildId && `&guild_id=${guildId}&disable_guild_select=true`);

interface DiscordRole {
  id: string;
  name: string;
  position: number;
  permissions: string;
  managed: boolean;
}

/**
 * ชื่อยศจาก role Discord เช่น "❖ จอมพล · OF-10" -> "จอมพล"
 * เทียบด้วยชื่อไทยเท่านั้น ห้ามเทียบรหัส: Discord กับกลุ่ม Roblox ใช้รหัสไม่ตรงกัน
 * (เช่น จ่าสิบเอก เป็น OR-9 ใน Discord แต่เป็น OR-8 ในกลุ่ม)
 */
export const discordRankKey = (name: string) =>
  sameRankKey(name.replace(/O[RF]-[0-9A-Z]+/g, "").replace(/[^\p{L}\p{M}()|]/gu, ""));

async function discordGet<T>(token: string, path: string): Promise<T> {
  const res = await fetch(`https://discord.com/api/v10${path}`, {
    headers: { authorization: `Bot ${token}` },
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  if (!res) throw new ActionError(502, "ติดต่อ Discord ไม่ได้");
  if (res.status === 401) throw new ActionError(502, "DISCORD_BOT_TOKEN ใช้ไม่ได้");
  if (res.status === 403 || res.status === 404) throw new ActionError(502, "บอทไม่ได้อยู่ในเซิร์ฟเวอร์ หรือ DISCORD_GUILD_ID ไม่ถูกต้อง");
  if (!res.ok) throw new ActionError(502, `Discord ตอบกลับผิดพลาด (${res.status})`);
  return (await res.json()) as T;
}

export function createSystemCheck(db: Db, config: Config, api: GroupApi, cloud: OpenCloud, pingOptions?: { pollMs?: number; polls?: number }) {
  async function groupRead(): Promise<Result> {
    const ladder = (await api.listRoles()).filter(isLadder);
    if (!ladder.length) return fail("อ่านกลุ่มได้ แต่ไม่พบยศรูปแบบ [OR-..] / [OF-..]");
    const [linked] = await db.query<{ roblox_id: string }>("SELECT roblox_id FROM roblox_accounts ORDER BY user_id LIMIT 1");
    if (!linked) return warn(`อ่านยศได้ ${ladder.length} ยศ แต่ยังไม่มีสมาชิกที่เชื่อม Roblox ให้ลองอ่าน`);
    await api.getMembership(linked.roblox_id);
    return ok(`อ่านยศได้ ${ladder.length} ยศ และอ่านข้อมูลสมาชิกกลุ่มได้`);
  }

  async function groupWrite(): Promise<Result> {
    const apiKey = config.ROBLOX_GROUP_API_KEY || config.ROBLOX_API_KEY;
    if (!apiKey) return fail("ยังไม่ได้ตั้ง ROBLOX_GROUP_API_KEY");
    const res = await fetch("https://apis.roblox.com/api-keys/v1/introspect", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ apiKey }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (!res?.ok) return fail(`ตรวจสิทธิ์ของคีย์ไม่สำเร็จ (${res?.status ?? "ติดต่อ Roblox ไม่ได้"})`);
    const key = (await res.json()) as {
      enabled?: boolean;
      expired?: boolean;
      scopes?: { name: string; operations?: string[]; groupIds?: string[] }[];
    };
    if (key.enabled === false || key.expired) return fail("คีย์ถูกปิดหรือหมดอายุ ให้เปิดใหม่ที่ Creator Dashboard");
    const allowed = (key.scopes ?? []).some(
      (s) =>
        s.name === "group" &&
        s.operations?.includes("write") &&
        (!s.groupIds || s.groupIds.includes("*") || s.groupIds.includes(config.ROBLOX_GROUP_ID)),
    );
    if (!allowed) return fail("คีย์ไม่มีสิทธิ์ group:write สำหรับกลุ่มนี้");
    // บันทึกนี้เขียนหลัง Roblox ยอมให้ปรับยศแล้วเท่านั้น จึงเป็นหลักฐานว่าปรับได้จริง
    const [last] = await db.query<{ created_at: Date }>(
      "SELECT created_at FROM audit_logs WHERE action='group.rank' ORDER BY id DESC LIMIT 1",
    );
    return last
      ? ok(`คีย์มีสิทธิ์ group:write และเคยปรับยศจริงสำเร็จ (ล่าสุด ${new Date(last.created_at).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })})`)
      : warn("คีย์มีสิทธิ์ group:write แต่ยังไม่เคยปรับยศจริงจากเว็บนี้ ให้ลองปรับยศบัญชีทดสอบ 1 ครั้ง");
  }

  async function discordBot(): Promise<Check[]> {
    const perms = { id: "discord.permissions", label: "สิทธิ์บอท Discord" };
    const order = { id: "discord.hierarchy", label: "ลำดับ role ของบอท" };
    if (!config.DISCORD_BOT_TOKEN || !config.DISCORD_GUILD_ID) {
      const missing = fail("ต้องตั้ง DISCORD_BOT_TOKEN และ DISCORD_GUILD_ID");
      return [{ ...perms, ...missing }, { ...order, ...missing }];
    }
    try {
      const token = config.DISCORD_BOT_TOKEN;
      const guild = `/guilds/${config.DISCORD_GUILD_ID}`;
      const me = await discordGet<{ id: string }>(token, "/users/@me");
      const [roles, member] = await Promise.all([
        discordGet<DiscordRole[]>(token, `${guild}/roles`),
        discordGet<{ roles: string[] }>(token, `${guild}/members/${me.id}`),
      ]);
      // @everyone มี id เท่ากับ id เซิร์ฟเวอร์ และมีผลกับทุกคน
      const mine = roles.filter((r) => r.id === config.DISCORD_GUILD_ID || member.roles.includes(r.id));
      const granted = mine.reduce((sum, r) => sum | BigInt(r.permissions), 0n);
      const missing = granted & ADMINISTRATOR ? [] : BOT_PERMISSIONS.filter(([bit]) => !(granted & bit)).map(([, name]) => name);
      const permission = missing.length
        ? fail(`ขาดสิทธิ์: ${missing.join(", ")}`)
        : granted & ADMINISTRATOR
          ? warn("บอทเป็น Administrator: ใช้งานได้ แต่แนะนำให้ปิดและให้เฉพาะสิทธิ์ที่ต้องใช้")
          : ok("สิทธิ์ระดับเซิร์ฟเวอร์ครบ (ห้องที่ตั้งสิทธิ์เฉพาะต้องเพิ่มบอทเอง)");
      return [{ ...perms, ...permission }, { ...order, ...(await hierarchy(roles, mine)) }];
    } catch (err) {
      const problem = fail(message(err));
      return [{ ...perms, ...problem }, { ...order, ...problem }];
    }
  }

  async function hierarchy(roles: DiscordRole[], mine: DiscordRole[]): Promise<Result> {
    const top = Math.max(0, ...mine.map((r) => r.position));
    const ranks = await db.query<{ name: string }>("SELECT name FROM group_roles WHERE ladder ORDER BY rank");
    if (!ranks.length) return warn("ยังไม่มีรายชื่อยศจากกลุ่ม กดรีเฟรชยศจากกลุ่มก่อน");
    const keys = new Set(ranks.map((r) => sameRankKey(r.name)));
    const matched = roles.filter((r) => !r.managed && keys.has(discordRankKey(r.name)));
    if (!matched.length) return warn("ไม่พบ role ใน Discord ที่ชื่อตรงกับยศในกลุ่ม");
    // ตำแหน่งเท่ากันก็นับว่าไม่ผ่าน เพราะ Discord ให้จัดการได้เฉพาะ role ที่ต่ำกว่า
    const above = matched.filter((r) => r.position >= top);
    if (above.length) return fail(`ลาก role บอทขึ้นเหนือ: ${above.map((r) => r.name).join(", ")}`);
    const found = new Set(matched.map((r) => discordRankKey(r.name)));
    const absent = ranks.filter((r) => !found.has(sameRankKey(r.name))).map((r) => r.name.split("|").pop()!.trim());
    return absent.length
      ? warn(`role บอทอยู่เหนือ role ยศที่พบทั้งหมด แต่ Discord ยังไม่มี role ของ: ${absent.join(", ")}`)
      : ok(`role บอทอยู่เหนือ role ยศครบ ${found.size} ยศ`);
  }

  async function gameLink(): Promise<Result> {
    if (!config.GAME_LINK_SECRET) return fail("ยังไม่ได้ตั้ง GAME_LINK_SECRET");
    if (await pingGame(db, cloud, pingOptions)) return ok("เว็บส่งเข้าเกมได้ และเกมตอบกลับมาที่เว็บได้");
    const [last] = await db.query("SELECT 1 FROM game_events LIMIT 1");
    return last
      ? warn("เกมเคยส่งข้อมูลมาได้ใน 2 วันนี้ แต่ตอนนี้ไม่มีเซิร์ฟเวอร์ตอบ เข้าเกมก่อนแล้วลองใหม่")
      : fail("เกมไม่ตอบ: ต้องเผยแพร่แมพ ตั้ง Secret ในเกม และมีเซิร์ฟเวอร์เปิดอยู่อย่างน้อย 1");
  }

  async function trainingChannel(): Promise<Result> {
    if (!config.DISCORD_TRAINING_CHANNEL_ID) return warn("ยังไม่ได้ตั้ง DISCORD_TRAINING_CHANNEL_ID: ประกาศฝึกจะอยู่บนเว็บอย่างเดียว");
    if (!config.DISCORD_BOT_TOKEN) return fail("ต้องตั้ง DISCORD_BOT_TOKEN");
    if (!config.DISCORD_PUBLIC_KEY) return fail("ต้องตั้ง DISCORD_PUBLIC_KEY ปุ่มสมัครใน Discord จึงจะใช้ได้");
    const channel = await discordGet<{ name?: string; guild_id?: string }>(config.DISCORD_BOT_TOKEN, `/channels/${config.DISCORD_TRAINING_CHANNEL_ID}`);
    if (config.DISCORD_GUILD_ID && channel.guild_id !== config.DISCORD_GUILD_ID) return fail("ห้องนี้ไม่ได้อยู่ในเซิร์ฟเวอร์ที่ตั้งไว้");
    return ok(`บอทมองเห็นห้อง #${channel.name ?? "?"} (สิทธิ์ส่งข้อความให้ลองประกาศฝึกจริง 1 ครั้ง)`);
  }

  const message = (err: unknown) => {
    if (err instanceof ActionError) return err.message;
    console.error("system check:", (err as Error).message);
    return "ตรวจไม่สำเร็จ";
  };
  const single = async (id: string, label: string, run: () => Promise<Result>): Promise<Check[]> => [
    { id, label, ...(await run().catch((err) => fail(message(err)))) },
  ];

  return async (actorId: number) => {
    if (!(await loadAccess(db, actorId))?.isExecutive) throw new ActionError(403, "เฉพาะเจ้าของเว็บหรือบอร์ดบริหาร");
    const checks = await Promise.all([
      single("group.read", "อ่านยศในกลุ่ม Roblox", groupRead),
      single("group.write", "ปรับยศในกลุ่ม Roblox", groupWrite),
      discordBot(),
      single("discord.training", "ห้องประกาศฝึกใน Discord", trainingChannel),
      single("game.link", "เชื่อมเกมกับเว็บ", gameLink),
    ]);
    return { checks: checks.flat(), botInvite: botInviteUrl(config.DISCORD_CLIENT_ID, config.DISCORD_GUILD_ID) };
  };
}
