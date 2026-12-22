/** ปุ่มบัตรประจำตัวใน Discord: ทำบัตรทั้งสองใบ ดูบัตรตัวเอง และเช็กบัตรคนอื่น (คำตอบเห็นเฉพาะคนกด) */
import { confirmLink, scanCards } from "../services/cardLink.js";
import { ActionError } from "../services/errors.js";
import { esc } from "../services/gameFeed.js";
import {
  cardDataSchema, draftPhoto, KIND_NAME, myCards, publicCards, requestCard, revealNumber, setPhoto, startMapCheck,
  type CardDeps, type CardKind, type CardView, type Step,
} from "../services/idCards.js";
import type { RobloxApi } from "../services/roblox.js";
import type { Reply } from "./prizeButtons.js";

// ลงท้าย form = เปิดหน้าต่างพิมพ์, do = ส่งหน้าต่างกลับมา
const ACTIONS = ["main", "discord", "mine", "check", "map", "mainform", "maindo", "discordform", "discorddo", "showform", "showdo", "checkdo", "linkform", "linkdo", "linkok"] as const;
export type CardClick = (typeof ACTIONS)[number];
export const parseCardId = (customId: unknown): CardClick | null => ACTIONS.find((a) => `idcard:${a}` === customId) ?? null;
/** คำตอบใหม่เมื่อกดจากแผงสาธารณะ นอกนั้นแก้ข้อความเดิม */
export const cardOpensNew = (a: CardClick) => a === "main" || a === "discord" || a === "mine" || a === "checkdo" || a === "linkdo";

const input = (custom_id: string, label: string, min: number, max: number, placeholder: string, value?: string) => ({
  type: 1,
  components: [{ type: 4, custom_id, label, style: 1, required: min > 0, ...(min > 0 && { min_length: min }), max_length: max, placeholder, value }],
});
const modal = (action: CardClick, title: string, ...components: object[]) => ({ type: 9, data: { custom_id: `idcard:${action}`, title, components } });
const PIN = input("pin", "รหัสล็อกบัตร 6 หลัก (ครั้งแรก = ตั้งใหม่)", 6, 6, "ห้ามใช้เลขเรียงหรือเลขซ้ำ");
export const cardModal = (a: CardClick) =>
  a === "mainform"
    ? modal("maindo", "ข้อมูลตัวละคร (ห้ามใช้ข้อมูลจริง)",
        input("first", "ชื่อตัวละคร", 1, 30, "เช่น สยาม"), input("last", "นามสกุลตัวละคร", 1, 30, "เช่น กล้าหาญ"),
        input("birth", "วันเกิดตัวละคร (วัน/เดือน/ปี พ.ศ.)", 8, 10, "เช่น 5/12/2540"), input("province", "ภูมิลำเนาตัวละคร", 1, 30, "เช่น ชุมพร"), PIN)
  : a === "discordform" ? modal("discorddo", "ยืนยันทำบัตรดิสคอร์ด", input("pin", "รหัสล็อกบัตร 6 หลัก", 6, 6, "รหัสที่ตั้งตอนทำบัตรหลัก"))
  : a === "showform" ? modal("showdo", "ดูเลขบัตรของฉัน", input("pin", "รหัสล็อกบัตร 6 หลัก", 6, 6, "ใส่ผิด 5 ครั้งบัตรล็อก 15 นาที"))
  : a === "check" ? modal("checkdo", "เช็กบัตรคนอื่น", input("name", "ชื่อผู้ใช้ Roblox", 3, 20, "ไม่ใช่ชื่อที่แสดง"))
  : a === "linkform"
    ? modal("linkdo", "ยืนยันบัตร 2 ใบ",
        { type: 18, label: "รหัสเชื่อม 6 ตัว", description: "เปิดเว็บหน้าบัตรประจำตัว กดเริ่มเชื่อม Discord", component: { type: 4, custom_id: "code", style: 1, min_length: 6, max_length: 6, required: true } },
        { type: 18, label: "รูปบัตรทั้ง 2 ใบ", description: "ใช้รูปที่กดดาวน์โหลดจากเว็บ (บัตรหลัก + บัตรดิสคอร์ด)", component: { type: 19, custom_id: "files", min_values: 2, max_values: 2, required: true } })
  : null;

/** วว/ดด/ปปปป รับทั้ง พ.ศ. และ ค.ศ. */
export function thaiDate(s: string): string {
  const m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4})$/.exec(s.trim());
  if (!m) throw new ActionError(400, "วันเกิดต้องเป็น วัน/เดือน/ปี เช่น 5/12/2540");
  const year = Number(m[3]) > 2400 ? Number(m[3]) - 543 : Number(m[3]);
  return `${year}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}`;
}

const button = (action: CardClick, label: string, style: number, disabled = false) => ({ type: 2, style, label, custom_id: `idcard:${action}`, disabled });
const row = (...components: object[]) => ({ type: 1, components });
const unix = (d: string | Date) => Math.floor(new Date(d).getTime() / 1000);
const STATUS: Record<CardView["status"], string> = { making: "⏳ กำลังทำบัตร", active: "✅ ใช้งานได้", expired: "⌛ หมดอายุ", revoked: "⛔ ถูกยกเลิก", suspended: "⛔ บัญชีถูกระงับ", frozen: "🧊 ถูกอายัด" };

function cardEmbed(c: CardView, photo = false) {
  const f = (name: string, value: string | null) => ({ name, value: esc(value || "-"), inline: true });
  return {
    title: `🪪 ${KIND_NAME[c.kind]}`,
    color: c.kind === "main" ? 0xe4bb5b : 0x7c8cff,
    description: [
      `## ${esc(c.kind === "main" ? `${c.firstName} ${c.lastName}` : c.discordName)}`,
      "เลขประจำตัว `9 •••• ••••• •• •` 🔒",
      c.status === "making" ? `${STATUS.making} เสร็จ <t:${unix(c.readyAt)}:R>` : STATUS[c.status] + (c.status === "revoked" && c.revokeNote ? `: ${esc(c.revokeNote)}` : c.status === "frozen" && c.freezeNote ? `: ${esc(c.freezeNote)}` : ""),
      ...(c.verified ? ["🔗 ยืนยันตัวตนกับ Discord แล้ว"] : []),
    ].join("\n"),
    fields:
      c.kind === "main"
        ? [
            f("ยศ", c.rank), f("สังกัด", c.team), f("Roblox", c.roblox),
            { name: "วันเกิด", value: c.birthDate ? `${c.birthDate.split("-").reverse().map(Number).map((n, i) => (i === 2 ? n + 543 : n)).join("/")}` : "-", inline: true },
            f("เพศ", c.gender), f("หมู่เลือด", c.blood), f("ภูมิลำเนา", c.province),
          ]
        : [f("ยศ", c.rank), f("Roblox", c.roblox), { name: "เข้าเซิร์ฟเวอร์เมื่อ", value: c.memberSince ? `<t:${unix(c.memberSince)}:D>` : "-", inline: true }],
    footer: { text: "บัตรในเกมทหารสยาม ไม่ใช่บัตรราชการ" },
    ...(photo && { thumbnail: { url: "attachment://card.webp" } }),
  };
}

export interface CardBotDeps extends CardDeps {
  roblox: Pick<RobloxApi, "findUser">;
  baseUrl: string;
}

const webButton = (deps: CardBotDeps, label: string, page: string) =>
  deps.baseUrl.startsWith("https://") ? [{ type: 2, style: 5, label, url: `${deps.baseUrl}/?page=${page}` }] : [];

function checklist(deps: CardBotDeps, kind: CardKind, steps: Step[], checking: boolean, notice: string): Reply {
  const next = steps.find((s) => !s.ok);
  const list = steps.map((s) => `${s.ok ? "✅" : s === next ? "👉" : "⬜"} ${s.label}${s === next ? `\n-# ${s.hint}` : ""}`);
  const rest = kind === "main" ? ["⬜ กรอกข้อมูลตัวละครและตั้งรหัสล็อกบัตร", "⬜ รอพิมพ์บัตร 5 นาที"] : ["⬜ ยืนยันด้วยรหัสล็อกบัตร", "⬜ รอพิมพ์บัตร 5 นาที"];
  return {
    content: notice,
    embeds: [
      {
        title: `🪪 ทำ${KIND_NAME[kind]}`,
        color: next ? 0xe4bb5b : 0x34e3a6,
        description: [...list, ...rest].join("\n"),
        footer: { text: kind === "main" ? "ทำที่นี่จะใช้รูปตัวละคร Roblox ถ้าอยากใช้รูปที่ถ่ายในเกม ให้ทำบนเว็บ" : "รูปและชื่อมาจากโปรไฟล์ Discord ของคุณ" },
      },
    ],
    components: [
      row(
        ...(next?.key === "map" ? [button("map", checking ? "เข้าแมพแล้ว ตรวจอีกครั้ง" : "เริ่มตรวจในแมพ", 3)]
          : next?.key === "main" ? [button("main", "ไปทำบัตรหลัก", 3)]
          : next ? [...webButton(deps, "ไปทำขั้นตอนนี้บนเว็บ", "profile"), button(kind, "ตรวจอีกครั้ง", 2)]
          : [button(kind === "main" ? "mainform" : "discordform", kind === "main" ? "กรอกข้อมูล" : "ยืนยันทำบัตร", 3)]),
        ...webButton(deps, "ทำบนเว็บ สะดวกกว่า", "idcard"),
      ),
    ],
  };
}

async function panel(deps: CardBotDeps, userId: number, kind: CardKind, notice = ""): Promise<Reply> {
  const me = await myCards(deps, userId);
  const card = me[kind];
  if (card && card.status !== "revoked" && card.status !== "expired") return mine(deps, userId, notice);
  return checklist(deps, kind, me.steps[kind], me.checking, notice);
}

async function mine(deps: CardBotDeps, userId: number, notice = ""): Promise<Reply> {
  const me = await myCards(deps, userId);
  const cards = [me.main, me.discord].filter((c) => c !== null);
  const [photo] = me.main ? await deps.db.query<{ photo: Uint8Array }>("SELECT photo FROM id_cards WHERE id=$1", [me.main.id]) : [];
  const usable = (c: CardView | null) => !!c && c.status !== "revoked" && c.status !== "expired";
  return {
    content: notice || (cards.length ? "" : "คุณยังไม่ได้ไปทำบัตร"),
    embeds: cards.map((c) => cardEmbed(c, c.kind === "main")),
    ...(photo && { photo: Buffer.from(photo.photo) }),
    components: [
      row(
        ...(usable(me.main) ? [] : [button("main", "ทำบัตรหลัก", 3)]),
        ...(usable(me.discord) ? [] : [button("discord", "ทำบัตรดิสคอร์ด", 1)]),
        ...(cards.some((c) => c.status === "active") ? [button("showform", "ดูเลขบัตร", 2)] : []),
        button("mine", "รีเฟรช", 2),
        ...webButton(deps, "ดูบัตรสวย ๆ บนเว็บ", "idcard"),
      ),
      ...(me.main?.status === "active" && me.discord?.status === "active" && !me.main.verified
        ? [row(button("linkform", "เชื่อมบัตร 2 ใบกับ Discord", 3), ...webButton(deps, "ลืมรหัส 6 หลัก", "idcard"))]
        : cards.length ? webButton(deps, "ลืมรหัส 6 หลัก", "idcard").map((b) => row(b)) : []),
    ],
  };
}

export async function handleCardClick(deps: CardBotDeps, action: CardClick, discordId: string, values: Record<string, string>): Promise<Reply> {
  const { db } = deps;
  const pin = values.pin ?? "";
  try {
    if (action === "checkdo") {
      const typed = (values.name ?? "").trim().replace(/^@/, "");
      if (!/^[A-Za-z0-9_]{3,20}$/.test(typed)) throw new ActionError(400, "ชื่อผู้ใช้ Roblox มีแค่ A-Z, 0-9 และ _ ยาว 3 ถึง 20 ตัว");
      const user = await deps.roblox.findUser(typed);
      if (!user) throw new ActionError(404, `ไม่พบผู้ใช้ Roblox ชื่อ ${esc(typed)}`);
      const { main, discord } = await publicCards(db, user.id);
      const has = (c?: CardView) => (c ? STATUS[c.status] : "❌ ยังไม่ได้ไปทำบัตร");
      return {
        content: `**${esc(user.name)}**\nบัตรหลัก: ${has(main)}\nบัตรดิสคอร์ด: ${has(discord)}`,
        // เหตุผลอายัดเป็นเรื่องของเจ้าของบัตร จึงแสดงเฉพาะบัตรที่ใช้ได้
        embeds: [main, discord].filter((c) => c?.status === "active").map((c) => cardEmbed(c!)),
      };
    }
    const [user] = await db.query<{ id: number; status: string }>("SELECT id, status FROM users WHERE discord_id=$1", [discordId]);
    if (user?.status === "suspended") return "บัญชีของคุณถูกระงับ ติดต่อทีมงาน";
    if (!user)
      return {
        content: "ต้องสมัครสมาชิกบนเว็บก่อน กดเข้าเว็บแล้วเลือก \"เข้าด้วย Discord\" ใช้เวลาไม่ถึงนาที",
        components: deps.baseUrl.startsWith("https://") ? [row(...webButton(deps, "สมัครบนเว็บ", "idcard"))] : [],
      };
    const id = user.id;
    switch (action) {
      case "main":
      case "discord":
        return await panel(deps, id, action);
      case "map": {
        const before = await myCards(deps, id);
        if (!before.checking && !before.steps.main.find((s) => s.key === "map")!.ok) {
          await startMapCheck(db, id);
          return await panel(deps, id, "main", "เริ่มตรวจแล้ว เข้าแมพทหารสยามภายใน 30 นาที แล้วกลับมากดตรวจอีกครั้ง");
        }
        const ok = before.steps.main.find((s) => s.key === "map")!.ok;
        return await panel(deps, id, "main", ok ? "✅ พบคุณในแมพแล้ว" : "ยังไม่เห็นคุณในแมพ เข้าแมพด้วยบัญชีที่ผูกไว้ รอประมาณ 1 นาทีแล้วกดใหม่");
      }
      case "maindo": {
        const data = cardDataSchema.safeParse({
          firstName: values.first, lastName: values.last, birthDate: thaiDate(values.birth ?? ""), province: values.province, gender: "ไม่ระบุ", blood: "ไม่ระบุ",
        });
        if (!data.success) {
          const where = data.error.issues[0]?.path[0];
          throw new ActionError(400, where === "birthDate" ? "วันเกิดไม่ถูกต้อง ตัวละครต้องอายุ 7 ถึง 100 ปี" : "ชื่อ นามสกุล และภูมิลำเนา ใช้ได้เฉพาะตัวอักษร");
        }
        if (!(await draftPhoto(db, id))) await setPhoto(deps, id, "avatar");
        await requestCard(deps, id, "main", pin, data.data, "bot");
        return await mine(deps, id, "รับคำขอแล้ว กำลังพิมพ์บัตร ปิดหน้านี้ได้ อีก 5 นาทีกดรีเฟรช");
      }
      case "discorddo":
        await requestCard(deps, id, "discord", pin, null, "bot");
        return await mine(deps, id, "รับคำขอแล้ว กำลังพิมพ์บัตรดิสคอร์ด อีก 5 นาทีกดรีเฟรช");
      case "showdo": {
        const me = await myCards(deps, id);
        const kinds = (["main", "discord"] as const).filter((k) => me[k]?.status === "active");
        const lines: string[] = [];
        for (const k of kinds) lines.push(`${KIND_NAME[k]}: ||\`${(await revealNumber(db, id, k, pin)).replace(/^(.)(.{4})(.{5})(..)(.)$/, "$1 $2 $3 $4 $5")}\`||`);
        return await mine(deps, id, lines.join("\n") || "ยังไม่มีบัตรที่ใช้งานได้");
      }
      case "linkdo": {
        const { main, discord } = await scanCards(deps, id, values.code ?? "", (values.files ?? "").split("\n").filter(Boolean));
        return {
          content: "",
          embeds: [
            {
              title: "🔎 ผลการสแกนบัตร",
              color: 0x34e3a6,
              description: [
                "✅ อ่าน QR ได้ทั้ง 2 ใบ", "✅ เป็นบัตรของคุณ และเป็นใบล่าสุด", "✅ บัตรยังใช้งานได้ ไม่ถูกอายัด", "👉 ตรวจข้อมูลด้านล่าง แล้วกดยืนยัน", "⬜ ลงลายมือชื่อรับเอกสารบนเว็บ",
              ].join("\n"),
              fields: [
                { name: "ชื่อบนบัตรหลัก", value: esc(`${main!.firstName} ${main!.lastName}`), inline: true },
                { name: "Roblox", value: esc(main!.roblox ?? "-"), inline: true },
                { name: "ยศ", value: esc(main!.rank ?? "-"), inline: true },
                { name: "ชื่อบนบัตรดิสคอร์ด", value: esc(discord!.discordName), inline: true },
              ],
              footer: { text: "ถ้าข้อมูลไม่ตรง อย่ากดยืนยัน ให้แก้บนเว็บก่อน" },
            },
          ],
          components: [row(button("linkok", "ข้อมูลถูกต้อง ยืนยัน", 3), button("linkform", "สแกนใหม่", 2))],
        };
      }
      case "linkok":
        await confirmLink(deps, id);
        return {
          content: "✅ ยืนยันแล้ว เอกสารของคุณพร้อมบนเว็บ เข้าไปลงลายมือชื่อและโหลดเก็บไว้ได้เลย",
          embeds: [],
          components: deps.baseUrl.startsWith("https://") ? [row(...webButton(deps, "ไปรับเอกสาร", "idcard"))] : [],
        };
      default:
        return await mine(deps, id);
    }
  } catch (err) {
    const text = err instanceof ActionError ? err.message : "เกิดข้อผิดพลาดในระบบ ลองใหม่อีกครั้ง";
    if (!(err instanceof ActionError)) console.error("bot idcard:", (err as Error).message);
    if (action.startsWith("link"))
      return {
        content: `⚠️ ${text}`,
        embeds: [],
        components: [row(button("linkform", "ลองใหม่", 3), ...webButton(deps, "เปิดเว็บ", "idcard"))],
      };
    if (action === "checkdo") return `⚠️ ${text}`;
    // คงปุ่มไว้ให้ลองใหม่ได้ทันที
    const [u] = await db.query<{ id: number }>("SELECT id FROM users WHERE discord_id=$1", [discordId]).catch(() => []);
    if (!u) return `⚠️ ${text}`;
    const again = action.startsWith("main") || action === "map" ? panel(deps, u.id, "main", `⚠️ ${text}`) : action.startsWith("discord") ? panel(deps, u.id, "discord", `⚠️ ${text}`) : mine(deps, u.id, `⚠️ ${text}`);
    return again.catch(() => `⚠️ ${text}`);
  }
}
