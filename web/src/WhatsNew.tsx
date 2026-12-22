/**
 * แจ้งอัปเดตระบบ: เด้งครั้งแรกที่เข้าเว็บหลังอัปเดต (จำต่อบัญชีในเบราว์เซอร์)
 * ประกาศรอบใหม่: เปลี่ยน RELEASE และรายการ ITEMS แล้วทุกคนจะเห็นอีกครั้งหนึ่ง
 */
import { Crosshair, Radio, ScanFace, Sparkles, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button, Modal } from "./components";

const RELEASE = "2026-12-22-game-feed-passkey";

const ITEMS: [LucideIcon, string, string][] = [
  [Crosshair, "บันทึกในเกมแบบสด", "ดูได้ว่าใครสังหารใคร ใครถูกใส่กุญแจมือ และใครเข้า-ออกเกม เมนู ข่าวสาร > บันทึกในเกม"],
  [Radio, "ห้องแจ้งใน Discord", "บันทึกเดียวกันขึ้นห้องประกาศใน Discord ทุกคนอ่านได้ แต่พิมพ์ไม่ได้"],
  [ScanFace, "สแกนหน้าเข้าสู่ระบบ", "เปิดได้ในหน้าโปรไฟล์ ใช้ Face ID, Windows Hello หรือลายนิ้วมือ เว็บไม่ได้รับรูปหน้าของคุณ"],
  [Sparkles, "หน้าตาทางการขึ้น", "แถบทองใต้หัวหน้า แสงตามเมาส์บนกล่อง และการเคลื่อนไหวที่นุ่มขึ้น"],
];

const storageKey = (userId: number) => `whatsnew:${userId}`;

export function WhatsNew({ userId, onProfile }: { userId: number; onProfile: () => void }) {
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
            onProfile();
          }}
        >
          เปิดสแกนหน้าในโปรไฟล์
        </Button>
        <Button variant="primary" onClick={close}>รับทราบ</Button>
      </div>
    </Modal>
  );
}
