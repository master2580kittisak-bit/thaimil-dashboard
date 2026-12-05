/**
 * แจ้งอัปเดตระบบ: เด้งครั้งแรกที่เข้าเว็บหลังอัปเดต (จำต่อบัญชีในเบราว์เซอร์)
 * ประกาศรอบใหม่: เปลี่ยน RELEASE และรายการ ITEMS แล้วทุกคนจะเห็นอีกครั้งหนึ่ง
 */
import { BadgeCheck, Flag, Medal, Tag, Tent, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { Button, Modal } from "./components";

const RELEASE = "2026-12-05-scout-camp";

const ITEMS: [LucideIcon, string, string][] = [
  [Flag, "สังกัดใหม่: ค่ายลูกเสือชีวิตทหารไทย", "มีตำแหน่งในค่ายตั้งแต่ผู้อำนวยการค่ายถึงลูกเสือผู้เข้าค่าย และหลักสูตรตั้งต้น 3 หลักสูตร"],
  [Tent, "ส่งหลักฐานอบรมค่ายลูกเสือ", "เมนู การฝึก > อบรมค่ายลูกเสือ แนบรูปและรายละเอียดการฝึก แล้วรอผู้ตรวจอนุมัติ"],
  [BadgeCheck, "เครื่องหมายผ่านการอบรม", "เมื่อได้รับอนุมัติจะมีเครื่องหมายยืนยันบนโปรไฟล์และทำเนียบกำลังพล"],
  [Medal, "กฎยศใหม่", "ยศสิบตรีขึ้นไป (ถึง OF-7) ต้องผ่านการอบรมค่ายลูกเสือ เมื่อกฎเปิดใช้ คนที่ยังไม่ผ่านจะได้รับคำเตือนและมีเวลา 7 วัน ไม่เช่นนั้นยศจะเหลือสิบตรีกองประจำการ"],
  [Tag, "บทบาทใหม่: ผู้บัญชาการลูกเสือ", "ตรวจและอนุมัติการอบรม ขอตั้งหน่วยใหม่และ Title ใหม่ได้ โดยบอร์ดบริหารหรือเจ้าของเป็นผู้อนุมัติ"],
];

const storageKey = (userId: number) => `whatsnew:${userId}`;

export function WhatsNew({ userId, onScout }: { userId: number; onScout: () => void }) {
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
            onScout();
          }}
        >
          ไปหน้าอบรมค่ายลูกเสือ
        </Button>
        <Button variant="primary" onClick={close}>รับทราบ</Button>
      </div>
    </Modal>
  );
}
