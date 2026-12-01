/** ปุ่มในข้อความประกาศฝึก: สมัคร (เปิดแบบฟอร์ม) และถอนตัว ใช้บริการชุดเดียวกับเว็บ */
import type { Db } from "../db/index.js";
import { ActionError } from "../services/errors.js";
import { applicationSchema, type TrainingService } from "../services/training.js";

export interface TrainingClick {
  action: "apply" | "withdraw" | "form";
  trainingId: number;
}

export function parseCustomId(customId: unknown): TrainingClick | null {
  const match = /^train:(apply|withdraw|form):(\d{1,9})$/.exec(String(customId ?? ""));
  return match ? { action: match[1] as TrainingClick["action"], trainingId: Number(match[2]) } : null;
}

const field = (customId: string, label: string, min: number, max: number, placeholder: string) => ({
  type: 1,
  components: [
    { type: 4, custom_id: customId, label, style: 2, required: min > 0, ...(min > 0 && { min_length: min }), max_length: max, placeholder },
  ],
});

/** ใบสมัครเลื่อนยศแบบ Modal (ต้องตอบกลับทันที จึงไม่แตะฐานข้อมูล ตรวจเงื่อนไขตอนส่ง) */
export const applicationModal = (trainingId: number) => ({
  type: 9,
  data: {
    custom_id: `train:form:${trainingId}`,
    title: "ใบสมัครเลื่อนยศ",
    components: [
      field("reason", "เหตุผลที่สมัคร (10 ตัวอักษรขึ้นไป)", 10, 500, "ทำไมถึงอยากเข้าฝึกรอบนี้"),
      field("experience", "ประสบการณ์หรือการฝึกที่ผ่านมา", 0, 500, "ไม่บังคับ"),
      field("note", "หมายเหตุถึงครูฝึก", 0, 200, "ไม่บังคับ"),
    ],
  },
});

export const modalValues = (components: unknown): Record<string, string> =>
  Object.fromEntries(
    ((components ?? []) as { components?: { custom_id: string; value?: string }[] }[])
      .flatMap((row) => row.components ?? [])
      .map((c) => [c.custom_id, c.value ?? ""]),
  );

export async function handleTrainingClick(
  db: Db,
  training: TrainingService,
  click: TrainingClick,
  discordId: string,
  values: Record<string, string>,
): Promise<string> {
  try {
    const [user] = await db.query<{ id: number }>("SELECT id FROM users WHERE discord_id=$1", [discordId]);
    if (!user) return "คุณยังไม่ได้ลงทะเบียน กรุณาเข้าสู่ระบบบนเว็บก่อน แล้วกดใหม่";
    if (click.action === "withdraw") {
      await training.withdraw(user.id, click.trainingId, "bot");
      return "ถอนตัวจากการฝึกแล้ว";
    }
    const input = applicationSchema.safeParse(values);
    if (!input.success) return "ใบสมัครไม่ครบ: เหตุผลต้องมีอย่างน้อย 10 ตัวอักษร";
    const { student } = await training.apply(user.id, click.trainingId, input.data, "bot");
    return `ส่งใบสมัครแล้ว${student ? " คุณอยู่ในสถานะ \"นักเรียน\" จนกว่าครูฝึกจะเช็กชื่อ" : ""}`;
  } catch (err) {
    if (err instanceof ActionError) return err.message;
    console.error("bot training:", (err as Error).message);
    return "เกิดข้อผิดพลาดในระบบ ลองใหม่อีกครั้ง";
  }
}
