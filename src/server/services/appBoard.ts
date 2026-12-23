/** ห้องโหลดแอปใน Discord: ปุ่มโหลดครบทุกเครื่อง */
import type { Db } from "../db/index.js";
import { createCardBoard } from "./cardBoard.js";
import { createChannelBoard, createCourtRoom } from "./channelBoard.js";
import { renderCourt, renderFinance } from "./dutyBoards.js";

export function renderAppBoard(baseUrl: string) {
  const link = (label: string, emoji: string, path: string) => ({ type: 2, style: 5, label, emoji: { name: emoji }, url: `${baseUrl}${path}` });
  return {
    allowed_mentions: { parse: [] as string[] },
    embeds: [
      {
        title: "📲 โหลดแอป ทหารสยาม | RTA",
        description: "บัตรประจำตัว เงินในเกม งาน และการฝึก อยู่ในแอปเดียว บัญชีเดียวกับเว็บ เว็บอัปเดตเมื่อไร แอปได้ของใหม่ทันที",
        color: 0xe4bb5b,
        thumbnail: { url: `${baseUrl}/icons/icon-512.png` },
        fields: [
          { name: "🤖 Android", value: "กดโหลด → เปิดไฟล์ → อนุญาตให้ติดตั้ง → กดติดตั้ง" },
          { name: "🍎 iPhone และ iPad", value: "เปิดลิงก์ด้วย Safari → ปุ่มแชร์ → เพิ่มไปยังหน้าจอโฮม" },
          { name: "🪟 Windows", value: "กดโหลด → เปิดไฟล์ → กดติดตั้ง" },
          { name: "💻 Mac และ Linux", value: "ติดตั้งจากเบราว์เซอร์ได้เลย มีวิธีทีละขั้นบนเว็บ" },
        ],
        footer: { text: "โหลดจากปุ่มในห้องนี้หรือบนเว็บเท่านั้น ถ้ามีคนส่งไฟล์แอปให้ทางอื่น ห้ามติดตั้ง" },
      },
    ],
    components: [
      { type: 1, components: [link("โหลดสำหรับ Android", "🤖", "/downloads/ThaharnSiam.apk"), link("โหลดสำหรับ Windows", "🪟", "/downloads/ThaharnSiam-Setup.exe")] },
      { type: 1, components: [link("ติดตั้งบน iPhone", "🍎", "/?page=install&os=ios"), link("Mac / Linux", "💻", "/?page=install&os=mac"), link("ดูวิธีติดตั้งทั้งหมด", "📖", "/?page=install")] },
    ],
  };
}

/** ห้องถาวรทั้งหมดที่บอทดูแล: บัตรประจำตัว โหลดแอป การเงิน และภารกิจกับศาล */
export function createBoards(db: Db, botToken: string, guildId: string, baseUrl: string) {
  const cards = createCardBoard(db, botToken, guildId, baseUrl);
  const app = createChannelBoard(db, botToken, guildId, {
    table: "app_board",
    room: "📲・โหลดแอป",
    topic: "แอปทหารสยาม | RTA สำหรับ Android, iPhone, Windows, Mac และ Linux",
    name: "app",
    render: () => renderAppBoard(baseUrl),
  });
  const finance = createChannelBoard(db, botToken, guildId, {
    table: "finance_board",
    room: "💰・เงินเดือนและกองทุน",
    topic: "งวดเงินเดือน กองทุน และการจ่ายล่าสุด ดูยอดเต็มบนเว็บ",
    name: "finance",
    render: () => renderFinance(db, baseUrl),
  });
  const court = createChannelBoard(db, botToken, guildId, {
    table: "court_board",
    room: "📋・ภารกิจและศาลทหาร",
    topic: "คำสั่งประจำวัน นัดพิจารณาคดี และคำพิพากษาล่าสุด ทำรายการบนเว็บ",
    name: "court",
    render: () => renderCourt(db, baseUrl),
  });
  const courtRoom = createCourtRoom(db, botToken, guildId);
  return async () => {
    await cards();
    // ปุ่มลิงก์ของ Discord ต้องเป็นเว็บจริง
    if (!baseUrl.startsWith("https://")) return;
    for (const sync of [app, finance, court, courtRoom]) await sync().catch((e: Error) => console.error("board:", e.message));
  };
}
