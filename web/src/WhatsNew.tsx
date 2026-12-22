/**
 * แจ้งอัปเดตระบบ: เด้งครั้งแรกที่เข้าเว็บหลังอัปเดต (จำต่อบัญชีในเบราว์เซอร์)
 * ประกาศรอบใหม่: เปลี่ยน RELEASE และรายการ ITEMS แล้วทุกคนจะเห็นอีกครั้งหนึ่ง
 */
import { FileText, KeyRound, LockKeyhole, QrCode, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button, Modal } from "./components";

const RELEASE = "2026-12-22-carddesk";

const ITEMS: [LucideIcon, string, string][] = [
  [QrCode, "บัตรมี QR และโหลดเป็นรูปได้", "สแกนแล้วรู้ทันทีว่าบัตรจริงไหม รูปที่โหลดปิดเลขบัตรไว้ให้"],
  [FileText, "เชื่อมบัตร 2 ใบกับ Discord", "แนบรูปบัตรใน Discord ให้ระบบสแกน แล้วลงลายมือชื่อรับเอกสาร 4 ใบบนเว็บ"],
  [KeyRound, "ลืมรหัส 6 หลัก", "ยื่นคำร้องที่หน้าบัตร เจ้าของแมพอนุมัติแล้วรับรหัสเริ่มต้น และตั้งรหัสใหม่ได้เลย"],
  [LockKeyhole, "ใครเปิดเลขบัตรได้บ้าง", "คุณเอง และผู้ดูแลลำดับ 800 ขึ้นไปเมื่อจำเป็น ระบบบันทึกทุกครั้ง"],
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
          ไปหน้าบัตร
        </Button>
        <Button variant="primary" onClick={close}>รับทราบ</Button>
      </div>
    </Modal>
  );
}
