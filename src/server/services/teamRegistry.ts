/** รายชื่อสังกัดทั้งหมด = สังกัดเดิมในแมพ + หน่วยใหม่ที่อนุมัติแล้ว */
import type { Queryable } from "../db/index.js";
import { ActionError } from "./errors.js";
import { TEAMS } from "./teams.js";

export const customTeams = (q: Queryable) =>
  q.query<{ id: number; name: string; en: string; description: string; color: string }>(
    "SELECT id, name, en, description, color FROM units WHERE status='approved' ORDER BY id",
  );

export async function teamNames(q: Queryable): Promise<string[]> {
  return [...TEAMS, ...(await customTeams(q)).map((t) => t.name)];
}

export async function assertTeam(q: Queryable, name: string): Promise<string> {
  if (!(await teamNames(q)).includes(name)) throw new ActionError(400, "ไม่มีสังกัดนี้");
  return name;
}
