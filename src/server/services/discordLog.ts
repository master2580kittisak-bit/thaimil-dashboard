import type { Db } from "../db/index.js";

const ACTIONS: Record<string, string> = {
  "member.register": "ลงทะเบียน",
  "member.status": "เปลี่ยนสถานะ",
  "role.assign": "มอบบทบาท",
  "role.remove": "ถอดบทบาท",
  "role.create": "สร้างบทบาท",
  "role.update": "แก้ไขบทบาท",
  "role.delete": "ลบบทบาท",
  "regiment.assign": "กำหนดสังกัดหลัก",
  "regiment.emblem": "เปลี่ยนตรากรม",
  "unit.request": "ขอตั้งหน่วยใหม่",
  "unit.cancel": "ยกเลิกคำขอตั้งหน่วย",
  "unit.approve": "อนุมัติหน่วยใหม่",
  "unit.reject": "ปฏิเสธคำขอตั้งหน่วย",
  "unit.remove": "ยุบหน่วย",
  "unit.emblem": "เปลี่ยนตราหน่วยในเกม",
  "game.command": "คำสั่งเกมจากเว็บ",
  "game.ban": "แบนผู้เล่น",
  "game.unban": "ปลดแบนผู้เล่น",
  "game.announce": "ประกาศในแมพ",
  "zone.lock": "ล็อกโซนลานฝึก",
  "zone.unlock": "ปลดล็อกโซนลานฝึก",
  "rank.change": "เปลี่ยนยศ",
  "scout.submit": "ส่งหลักฐานอบรมค่ายลูกเสือ",
  "scout.approve": "ผ่านการอบรมค่ายลูกเสือ",
  "scout.reject": "หลักฐานค่ายลูกเสือไม่ผ่าน",
  "scout.revoke": "ถอนการรับรองค่ายลูกเสือ",
  "scout.demote": "ลดยศ: ไม่ผ่านอบรมค่ายลูกเสือ",
  "scout.rule": "กฎยศค่ายลูกเสือ",
  "title.request": "ขอสร้าง Title",
  "title.approve": "อนุมัติ Title ใหม่",
  "title.reject": "ปฏิเสธคำขอ Title",
  "exec.grants": "ปรับสิทธิ์ Title/หน่วยงานของบอร์ดบริหาร",
  "course.create": "สร้างหลักสูตร",
  "course.update": "แก้ไขหลักสูตร",
  "training.create": "ประกาศฝึก",
  "training.cancel": "ยกเลิกการฝึก",
  "training.close": "ปิดการฝึก",
  "training.approve": "ผลการฝึกผ่าน",
  "training.reject": "ผลการฝึกไม่ผ่าน",
  "training.pass": "ผ่านการฝึก",
  "assignment.create": "สั่งงาน",
  "assignment.cancel": "ยกเลิกงาน",
  "assignment.approve": "อนุมัติงาน",
  "assignment.return": "ตีกลับงาน",
  "points.award": "ให้คะแนนเลื่อนยศ",
  "points.promote": "เลื่อนยศอัตโนมัติ",
  "points.step": "ตั้งเกณฑ์คะแนน",
  "conduct.deduct": "หักคะแนนความประพฤติ",
  "conduct.revoke": "ยกเลิกการหักคะแนน",
  "group.rank": "ปรับยศในกลุ่ม Roblox",
  "group.merge": "รวมยศ/บทบาทตามชื่อกลุ่ม",
  "group.refresh": "รีเฟรชยศจากกลุ่ม Roblox",
  "profile.image_removed": "ลบรูปที่ไม่เหมาะสม",
  "profile.avatar_restored": "คืนรูปโปรไฟล์",
  "announcement.create": "โพสต์ประกาศ",
  "announcement.update": "แก้ไขประกาศ",
  "announcement.delete": "ลบประกาศ",
  "owner.bootstrap": "ตั้งเจ้าของเว็บคนแรก",
  "roblox.link": "เชื่อมบัญชี Roblox",
  "discord.link": "เชื่อมบัญชี Discord",
  "auth.password": "ตั้งรหัสผ่านเข้าเว็บ",
  "roblox.unlink": "ยกเลิกการเชื่อม Roblox",
  "team.unlock": "ปลดล็อกสังกัด",
  "team.lock": "ล็อกสังกัด",
  "team.resync": "ซิงก์สังกัดซ้ำ (ค่าในแมพไม่ตรง)",
  "team.sync_failed": "ซิงก์เข้าแมพไม่สำเร็จ",
  "feed.channels": "ตั้งห้องบันทึกในเกมใน Discord",
  "link.create": "เพิ่มลิงก์บนหน้าหลัก",
  "link.update": "แก้ไขลิงก์บนหน้าหลัก",
  "link.image": "เปลี่ยนรูปลิงก์บนหน้าหลัก",
  "link.open": "เปิดลิงก์บนหน้าหลัก",
  "link.close": "ปิดลิงก์บนหน้าหลักชั่วคราว",
  "link.delete": "ลบลิงก์บนหน้าหลัก",
  "idcard.request": "ขอทำบัตรประจำตัว",
  "idcard.renew": "ขอทำบัตรประจำตัวใหม่",
  "idcard.issue": "ออกบัตรประจำตัว",
  "idcard.revoke": "ยกเลิกบัตรประจำตัว",
  "idcard.pin": "เปลี่ยนรหัสล็อกบัตร",
  "idcard.number": "เปิดเลขบัตรประจำตัว",
  "idcard.freeze": "อายัดบัตรประจำตัว",
  "idcard.unfreeze": "ถอนอายัดบัตรประจำตัว",
  "idcard.scan": "สแกนบัตรเชื่อม Discord",
  "idcard.sign": "ลงลายมือชื่อรับเอกสาร",
  "fund.weekly": "ระบบโอนงบประจำสัปดาห์",
  "fund.fund": "โอนเงินระหว่างบัญชีกองทุน",
  "fund.salary": "จ่ายเงินเดือน",
  "fund.bonus": "จ่ายเงินช่วยเหลือ",
  "fund.request": "ขอโอนกองทุนยอดใหญ่",
  "fund.approve": "อนุมัติโอนกองทุน",
  "fund.reject": "ไม่อนุมัติโอนกองทุน",
  "fund.topup": "เติมกองทุนหลัก",
  "fund.cut": "ลดกองทุนหลัก",
  "fund.settings": "ตั้งค่ากองทุน",
  "money.warn": "ระบบเตือนรายการเงินผิดปกติ",
  "money.explain": "ชี้แจงรายการเงิน",
  "money.decide": "ตัดสินรายการเงินผิดปกติ",
  "court.open": "เปิดคดี",
  "court.complain": "ยื่นร้องทุกข์",
  "court.act": "ดำเนินคดี",
  "court.verdict": "อ่านคำพิพากษา",
  "court.enforce": "บังคับคดี",
  "court.pause": "พักการตรวจเหตุในแมพ",
  "bank.freeze": "อายัดเงินในธนาคาร",
  "bank.unfreeze": "ถอนอายัดเงินในธนาคาร",
  "pin.access": "ยื่นขอรหัสเปิดบัตร",
  "pin.reset": "ยื่นคำร้องลืมรหัส",
  "pin.endorse": "รับรองคำร้องขอรหัส",
  "pin.approve": "อนุมัติคำร้องเรื่องรหัส",
  "pin.reject": "ไม่อนุมัติคำร้องเรื่องรหัส",
  "pin.open": "รับรหัสชั่วคราว",
  "pin.starter": "รับรหัสเริ่มต้น",
  "passkey.add": "เพิ่มอุปกรณ์สแกนหน้า/ลายนิ้วมือ",
  "passkey.remove": "ลบอุปกรณ์สแกนหน้า/ลายนิ้วมือ",
};
const STATUS: Record<string, string> = { pending: "รอเปิดใช้งาน", active: "ใช้งานได้", suspended: "ถูกระงับ" };

interface Row {
  id: number;
  action: string;
  source: string;
  detail: Record<string, string>;
  actor: string | null;
  target: string | null;
}

// ชื่อมาจากผู้ใช้: กันไม่ให้กลายเป็นลิงก์หรือจัดรูปแบบข้อความ
export const clean = (s: string) => s.replace(/[\\*_~`|>[\]()#<@:]/g, "\\$&");

export function formatLog(r: Row): string {
  const d = r.detail;
  const info =
    r.action === "member.status"
      ? `${STATUS[d.from!]} → ${STATUS[d.to!]}`
      : r.action === "rank.change" || r.action === "regiment.assign" || r.action === "group.rank" || r.action === "points.promote" || r.action === "scout.demote"
        ? [`${d.from} → ${d.to}`, d.reason, d.roblox && `Roblox: ${d.roblox}`, d.error].filter(Boolean).join(" · ")
        : [d.command, d.item, d.result, d.image, d.reason, d.title, d.team, d.role, d.roblox && `Roblox: ${d.roblox}`, d.error].filter(Boolean).join(" · ");
  const who = `${r.actor ?? "ระบบ"}${r.target ? ` → ${r.target}` : ""}`;
  return `**${ACTIONS[r.action] ?? r.action}** ${clean(info)}\n${clean(who)} · ${r.source}`.slice(0, 1900);
}

/** ส่ง Log ที่ยังไม่ได้ส่งเข้าห้อง Discord (ใช้ REST ไม่ต้องเปิด gateway) */
export function createNotifier(db: Db, botToken: string, channelId: string) {
  let running = false;
  return async function flush(): Promise<void> {
    if (!botToken || !channelId || running) return;
    running = true;
    try {
      // ค้างเกิน 1 วันไม่ส่งแล้ว กันถล่มห้องตอนเพิ่งตั้งค่า
      await db.query("UPDATE audit_logs SET notified_at=now() WHERE notified_at IS NULL AND created_at < now() - interval '1 day'");
      // จองแถวก่อนส่ง กันหลายอินสแตนซ์ส่งซ้ำ
      const claimed = await db.query<{ id: number }>(
        `UPDATE audit_logs SET notified_at=now()
          WHERE id IN (SELECT id FROM audit_logs WHERE notified_at IS NULL ORDER BY id LIMIT 5 FOR UPDATE SKIP LOCKED)
          RETURNING id`,
      );
      if (!claimed.length) return;
      const ids = claimed.map((c) => c.id);
      const rows = await db.query<Row>(
        `SELECT l.id, l.action, l.source, l.detail, a.discord_name AS actor, t.discord_name AS target
           FROM audit_logs l
           LEFT JOIN users a ON a.id=l.actor_id
           LEFT JOIN users t ON t.id=l.target_user_id
          WHERE l.id = ANY($1::int[]) ORDER BY l.id`,
        [ids],
      );
      const release = (rest: number[]) => db.query("UPDATE audit_logs SET notified_at=NULL WHERE id = ANY($1::int[])", [rest]);
      for (const [index, row] of rows.entries()) {
        const res = await fetch(`https://discord.com/api/v10/channels/${channelId}/messages`, {
          method: "POST",
          headers: { authorization: `Bot ${botToken}`, "content-type": "application/json" },
          body: JSON.stringify({ content: formatLog(row), allowed_mentions: { parse: [] } }),
          signal: AbortSignal.timeout(10_000),
        }).catch(() => null);
        if (res?.ok) continue;
        console.error(`Discord log: HTTP ${res?.status ?? "network"}`);
        await release(rows.slice(index + 1).map((r) => r.id));
        // 429/เน็ตหลุด รอรอบหน้า; อย่างอื่นลองได้ 5 ครั้งแล้วข้าม
        if (res && res.status !== 429)
          await db.query(
            `UPDATE audit_logs SET notify_attempts=notify_attempts+1,
                    notified_at = CASE WHEN notify_attempts >= 4 THEN now() END WHERE id=$1`,
            [row.id],
          );
        else await release([row.id]);
        break;
      }
    } catch (err) {
      console.error("Discord log:", (err as Error).message);
    } finally {
      running = false;
    }
  };
}
