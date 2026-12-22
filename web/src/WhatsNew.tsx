/**
 * แจ้งอัปเดตระบบ: เด้งครั้งแรกที่เข้าเว็บหลังอัปเดต (จำต่อบัญชีในเบราว์เซอร์)
 * ประกาศรอบใหม่: เปลี่ยน RELEASE และรายการ ITEMS แล้วทุกคนจะเห็นอีกครั้งหนึ่ง
 */
import { Gift, Landmark, Store, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button, Modal } from "./components";

const RELEASE = "2026-12-22-bank-prizes";

const ITEMS: [LucideIcon, string, string][] = [
  [Landmark, "บัญชีเงินในเกม", "ดูยอดเงินในแมพ เงินที่รอเข้า และรายการโอนได้จากเว็บ"],
  [Gift, "จับรางวัลทุกวันอาทิตย์ 20:00 น.", "เลือกเลขฟรี ลุ้นเงินในเกมสูงสุด 50,000 บาท รางวัลเข้ากระเป๋าในเกมเอง"],
  [Store, "ร้าน Eighty Six Games", "มีปุ่มไปร้านค้ายศอยู่ล่างสุดของหน้าหลัก"],
];

const storageKey = (userId: number) => `whatsnew:${userId}`;

export function WhatsNew({ userId, onPrizes }: { userId: number; onPrizes: () => void }) {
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
            onPrizes();
          }}
        >
          ไปเลือกเลขฟรี
        </Button>
        <Button variant="primary" onClick={close}>รับทราบ</Button>
      </div>
    </Modal>
  );
}
