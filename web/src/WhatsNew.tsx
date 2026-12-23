/**
 * แจ้งอัปเดตระบบ: เด้งครั้งแรกที่เข้าเว็บหลังอัปเดต (จำต่อบัญชีในเบราว์เซอร์)
 * ประกาศรอบใหม่: เปลี่ยน RELEASE และรายการ ITEMS แล้วทุกคนจะเห็นอีกครั้งหนึ่ง
 */
import { Bot, MessagesSquare, Scale, Target, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button, Modal } from "./components";

const RELEASE = "2026-12-24-court";

const ITEMS: [LucideIcon, string, string][] = [
  [Target, "คำสั่งใหม่ทุกวัน", "ระบบนับเวลาในแมพและให้คะแนนเอง อย่าลืมกดรายงานตัว"],
  [Bot, "ผู้ช่วยตรวจการดูทุกคน", "ยิงพวกเดียวกัน จับซ้ำ หนีการจับ หรือทิ้งงาน โดนเปิดคดีได้ทันที"],
  [Scale, "ศาลทหาร", "ได้หมายเรียกต้องตอบใน 2 วัน สู้คดี มีทนาย และอุทธรณ์ได้"],
  [MessagesSquare, "ห้องใหม่ใน Discord", "ดูเงินเดือน ภารกิจ และนัดศาลแบบย่อ รายละเอียดครบอยู่บนเว็บ"],
];

const storageKey = (userId: number) => `whatsnew:${userId}`;

export function WhatsNew({ userId, onOpen }: { userId: number; onOpen: () => void }) {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(storageKey(userId)) !== RELEASE;
    } catch {
      return false; // เก็บค่าไม่ได้ (โหมดส่วนตัวบางแบบ) ไม่เด้งซ้ำทุกครั้ง
    }
  });
  if (!open) return null;

  const close = () => {
    try {
      localStorage.setItem(storageKey(userId), RELEASE);
    } catch {
      // ปิดได้ตามปกติ
    }
    setOpen(false);
  };

  return (
    <Modal title="อัปเดตใหม่ของระบบ" onClose={close} wide>
      <ul className="space-y-4">
        {ITEMS.map(([Icon, title, body]) => (
          <li key={title} className="flex gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl border border-sky-tac/25 bg-sky-tac/10">
              <Icon className="size-4 text-sky-tac" aria-hidden />
            </span>
            <span>
              <span className="block text-sm font-semibold">{title}</span>
              <span className="block text-sm text-mute">{body}</span>
            </span>
          </li>
        ))}
      </ul>
      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          onClick={() => {
            close();
            onOpen();
          }}
        >
          ดูภารกิจวันนี้
        </Button>
        <Button variant="primary" onClick={close}>รับทราบ</Button>
      </div>
    </Modal>
  );
}
