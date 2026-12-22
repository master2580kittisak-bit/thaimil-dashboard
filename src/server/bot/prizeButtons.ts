/** ปุ่มบนแผงจับรางวัล: เลือกเลข พิมพ์ชื่อในเกม และเช็กยอดเงินในเกม (คำตอบเห็นเฉพาะคนกด) */
import type { Db } from "../db/index.js";
import { account } from "../services/bank.js";
import { ActionError } from "../services/errors.js";
import { esc } from "../services/gameFeed.js";
import type { OpenCloud } from "../services/openCloud.js";
import { currentRound, enter, isClosed, MAX_RIGHTS, myEntries, suggest, type Player } from "../services/prizes.js";
import type { RobloxApi } from "../services/roblox.js";

const ACTIONS = ["open", "check", "name", "number", "shuffle", "random", "pick", "setname", "setnumber", "checkname"] as const;
export interface PrizeClick {
  action: (typeof ACTIONS)[number];
  number?: string;
}
export function parsePrizeId(customId: unknown): PrizeClick | null {
  const m = /^prize:([a-z]+)(?::(\d{6}))?$/.exec(String(customId ?? ""));
  const action = ACTIONS.find((a) => a === m?.[1]);
  return action && (action === "pick") === !!m![2] ? { action, number: m![2] } : null;
}

export type Reply = string | { content?: string; embeds?: object[]; components?: object[]; /** แนบเป็น card.webp */ photo?: Buffer };

const modal = (id: string, title: string, label: string, min: number, max: number, placeholder: string) => ({
  type: 9,
  data: {
    custom_id: id,
    title,
    components: [{ type: 1, components: [{ type: 4, custom_id: "value", label, style: 1, required: min > 0, ...(min > 0 && { min_length: min }), max_length: max, placeholder }] }],
  },
});
/** ปุ่มที่ต้องเปิดหน้าต่างพิมพ์ทันที */
export const prizeModal = (action: PrizeClick["action"]) =>
  action === "name" ? modal("prize:setname", "ชื่อในเกมของคุณ", "ชื่อผู้ใช้ Roblox (ไม่ใช่ชื่อที่แสดง)", 3, 20, "เช่น Builderman")
  : action === "number" ? modal("prize:setnumber", "เลือกเลขเอง", "เลข 6 หลัก", 6, 6, "เช่น 012345")
  : action === "check" ? modal("prize:checkname", "เช็กยอดเงินในเกม", "ชื่อในเกม (เว้นว่าง = บัญชีที่ผูกไว้)", 0, 20, "ชื่อผู้ใช้ Roblox")
  : null;
/** ปุ่มบนแผงสาธารณะต้องตอบเป็นข้อความใหม่ ส่วนปุ่มในคำตอบส่วนตัวให้แก้ข้อความเดิม */
export const opensNew = (action: PrizeClick["action"]) => action === "open" || action === "checkname";

const button = (custom_id: string, label: string, style: number, disabled = false) => ({ type: 2, style, label, custom_id, disabled });
const row = (...components: object[]) => ({ type: 1, components });
const baht = (n: number) => `฿${n.toLocaleString("en-US")}`;

export interface PrizeDeps {
  db: Db;
  roblox: Pick<RobloxApi, "findUser">;
  cloud: Pick<OpenCloud, "readEntry">;
}

/** บัญชีที่ผูกกับเว็บมาก่อน รองลงมาคือชื่อที่เคยพิมพ์ไว้ */
async function playerOf(db: Db, discordId: string): Promise<(Player & { linked: boolean }) | null> {
  const [r] = await db.query<{ robloxId: string; username: string; linked: boolean }>(
    `SELECT * FROM (
       SELECT a.roblox_id AS "robloxId", a.username, true AS linked FROM roblox_accounts a JOIN users u ON u.id=a.user_id WHERE u.discord_id=$1
       UNION ALL SELECT roblox_id, username, false FROM prize_names WHERE discord_id=$1
     ) p ORDER BY linked DESC LIMIT 1`,
    [discordId],
  );
  return r ? { ...r, discordId } : null;
}

async function find(deps: PrizeDeps, typed: string) {
  const name = typed.trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(name)) throw new ActionError(400, "ชื่อผู้ใช้ Roblox มีแค่ A-Z, 0-9 และ _ ยาว 3 ถึง 20 ตัว");
  const user = await deps.roblox.findUser(name);
  if (!user) throw new ActionError(404, `ไม่พบผู้ใช้ Roblox ชื่อ ${esc(name)} ตรวจตัวสะกดแล้วลองใหม่`);
  return user;
}

async function setName(deps: PrizeDeps, discordId: string, typed: string) {
  const user = await find(deps, typed);
  const [owner] = await deps.db.query<{ discord_id: string | null }>(
    "SELECT u.discord_id FROM roblox_accounts a JOIN users u ON u.id=a.user_id WHERE a.roblox_id=$1",
    [user.id],
  );
  if (owner && owner.discord_id !== discordId) throw new ActionError(409, "ชื่อนี้ผูกกับสมาชิกคนอื่นบนเว็บแล้ว");
  if ((await account(deps.db, deps.cloud, user.id)).money === null) throw new ActionError(409, `${esc(user.name)} ยังไม่เคยเข้าแมพ เข้าเล่นสักครั้งแล้วกลับมากดใหม่`);
  await deps.db.query(
    "INSERT INTO prize_names (discord_id,roblox_id,username) VALUES ($1,$2,$3) ON CONFLICT (discord_id) DO UPDATE SET roblox_id=$2, username=$3",
    [discordId, user.id, user.name],
  );
}

async function panel(deps: PrizeDeps, discordId: string, notice = ""): Promise<Reply> {
  const { db } = deps;
  const player = await playerOf(db, discordId);
  if (!player)
    return {
      content: notice,
      embeds: [{ title: "🎟️ เริ่มจากบอกชื่อในเกม", description: "กดปุ่มด้านล่างแล้วพิมพ์ชื่อผู้ใช้ Roblox ระบบจะรู้ว่าต้องเติมเงินรางวัลให้ใคร", color: 0xe4bb5b }],
      components: [row(button("prize:name", "ใส่ชื่อในเกม", 3))],
    };
  const round = await currentRound(db);
  const { rights, numbers } = await myEntries(db, round, player.robloxId);
  const left = Math.max(rights - numbers.length, 0);
  const closed = isClosed(round);
  const picks = left && !closed ? await suggest(db, round, 5) : [];
  const draw = Math.floor(new Date(round.drawsAt).getTime() / 1000);
  return {
    content: notice,
    embeds: [
      {
        title: `🎟️ เลขของ ${player.username}`,
        color: left ? 0x34e3a6 : 0xe4bb5b,
        description: [
          numbers.length ? numbers.map((n) => `## \`${n.split("").join(" ")}\``).join("\n") : "ยังไม่ได้เลือกเลข",
          "",
          closed ? "งวดนี้ปิดรับแล้ว รอประกาศผล"
            : left ? `เหลือ **${left}** สิทธิ์ เลือกเลขด้านล่าง หรือพิมพ์เอง`
            : rights < MAX_RIGHTS ? "ใช้สิทธิ์ครบแล้ว เข้าเล่นแมพพรุ่งนี้ได้เพิ่มอีก 1 สิทธิ์" : "ใช้สิทธิ์ครบของงวดนี้แล้ว",
          `จับรางวัล <t:${draw}:R>`,
        ].join("\n"),
      },
    ],
    components: [
      ...(picks.length ? [row(...picks.map((n) => button(`prize:pick:${n}`, n, 1)))] : []),
      row(
        ...(picks.length ? [button("prize:random", "สุ่มให้เลย", 3), button("prize:number", "พิมพ์เลขเอง", 2), button("prize:shuffle", "เปลี่ยนชุดเลข", 2)] : [button("prize:shuffle", "รีเฟรช", 2)]),
        ...(player.linked || numbers.length ? [] : [button("prize:name", "เปลี่ยนชื่อในเกม", 2)]),
      ),
    ],
  };
}

async function check(deps: PrizeDeps, discordId: string, typed: string): Promise<Reply> {
  const who = typed.trim() ? await find(deps, typed) : await playerOf(deps.db, discordId).then((p) => p && { id: p.robloxId, name: p.username });
  if (!who) return "ยังไม่ได้ผูกบัญชี พิมพ์ชื่อในเกมในช่องแล้วกดใหม่";
  const round = await currentRound(deps.db);
  const [a, mine] = await Promise.all([account(deps.db, deps.cloud, who.id), myEntries(deps.db, round, who.id)]);
  if (a.money === null) return `${esc(who.name)} ยังไม่เคยเข้าแมพ`;
  return {
    embeds: [
      {
        title: `💰 บัญชีของ ${who.name}`,
        color: 0xe4bb5b,
        description: `# ${baht(a.money)}`,
        fields: [
          { name: "สังกัด", value: esc(a.team ?? "-"), inline: true },
          { name: "ยศในเกม", value: esc(a.rank ?? "-"), inline: true },
          { name: "เลขงวดนี้", value: mine.numbers.length ? mine.numbers.map((n) => `\`${n}\``).join(" ") : "ยังไม่ได้เลือก" },
          ...(a.waiting ? [{ name: "รอเข้ากระเป๋า", value: `${baht(a.waiting)} จะเข้าเองเมื่ออยู่ในเกม` }] : []),
        ],
        footer: { text: "ยอดที่แมพบันทึกล่าสุด ถ้ากำลังเล่นอยู่อาจช้าประมาณ 1 นาที" },
      },
    ],
  };
}

export async function handlePrizeClick(deps: PrizeDeps, click: PrizeClick, discordId: string, value = ""): Promise<Reply> {
  const isCheck = click.action === "checkname";
  try {
    const [user] = await deps.db.query<{ status: string }>("SELECT status FROM users WHERE discord_id=$1", [discordId]);
    if (user?.status === "suspended") return "บัญชีของคุณถูกระงับ ติดต่อทีมงาน";
    if (isCheck) return await check(deps, discordId, value);
    if (click.action === "setname") {
      await setName(deps, discordId, value);
      return await panel(deps, discordId, "บันทึกชื่อแล้ว เลือกเลขได้เลย");
    }
    if (click.action === "pick" || click.action === "random" || click.action === "setnumber") {
      const player = await playerOf(deps.db, discordId);
      if (!player) return await panel(deps, discordId);
      const got = await enter(deps.db, player, click.action === "pick" ? click.number : click.action === "setnumber" ? value.trim() : undefined);
      return await panel(deps, discordId, `✅ ได้เลข **${got.number}** แล้ว`);
    }
    return await panel(deps, discordId);
  } catch (err) {
    const text = err instanceof ActionError ? err.message : "เกิดข้อผิดพลาดในระบบ ลองใหม่อีกครั้ง";
    if (!(err instanceof ActionError)) console.error("bot prize:", (err as Error).message);
    // คงปุ่มไว้ ให้ลองใหม่ได้โดยไม่ต้องกลับไปที่แผง
    return isCheck ? text : panel(deps, discordId, `⚠️ ${text}`).catch(() => text);
  }
}
