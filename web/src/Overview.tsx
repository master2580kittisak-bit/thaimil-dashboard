import { useEffect, useState } from "react";
import { api } from "./api";

interface Data {
  counts: Record<"total" | "active" | "pending" | "suspended" | "linked" | "trained" | "syncPending" | "syncFailed", number>;
  teams: { team: string; count: number }[];
  ranks: { name: string; count: number }[];
}

const LABELS: [keyof Data["counts"], string][] = [
  ["total", "สมาชิกทั้งหมด"],
  ["active", "ใช้งานได้"],
  ["pending", "รอเปิดใช้งาน"],
  ["suspended", "ถูกระงับ"],
  ["linked", "เชื่อม Roblox แล้ว"],
  ["trained", "ฝึกจบแล้ว"],
  ["syncPending", "สังกัดรอซิงก์"],
  ["syncFailed", "ซิงก์ไม่สำเร็จ"],
];

function Counts({ title, rows }: { title: string; rows: [string, number][] }) {
  return (
    <>
      <h3>{title}</h3>
      <ul className="list">
        {rows.map(([name, count]) => (
          <li key={name} className="card bar">
            <span>{name}</span>
            <strong>{count}</strong>
          </li>
        ))}
      </ul>
      {!rows.length && <p className="muted">ยังไม่มีข้อมูล</p>}
    </>
  );
}

export function Overview() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Data>("/api/overview").then(setData, (e) => setError(e.message));
  }, []);
  return (
    <section>
      <h2>ภาพรวม</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {data && (
        <>
          <div className="stats">
            {LABELS.map(([key, label]) => (
              <div key={key} className="card stat">
                <b>{data.counts[key]}</b>
                <span className="muted">{label}</span>
              </div>
            ))}
          </div>
          <Counts title="สังกัดที่ปลดล็อก (จากข้อมูลล่าสุดที่เว็บทราบ)" rows={data.teams.map((t) => [t.team, t.count])} />
          <Counts title="กำลังพลตามยศ" rows={data.ranks.map((r) => [r.name, r.count])} />
        </>
      )}
    </section>
  );
}
