import { useEffect, useState } from "react";
import { api, type Log } from "./api";
import { STATUS } from "./ui";

const ACTIONS: Record<string, string> = {
  "member.register": "ลงทะเบียน",
  "member.status": "เปลี่ยนสถานะ",
  "role.assign": "มอบบทบาท",
  "role.remove": "ถอดบทบาท",
  "owner.bootstrap": "ตั้งเจ้าของเว็บคนแรก",
};

const describe = (l: Log) =>
  l.action === "member.status"
    ? `${STATUS[l.detail.from as keyof typeof STATUS]} → ${STATUS[l.detail.to as keyof typeof STATUS]}`
    : (l.detail.role ?? "");

export function Logs() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ logs: Log[] }>("/api/logs").then((r) => setLogs(r.logs), (e) => setError(e.message));
  }, []);
  return (
    <section>
      <h2>Log การทำงาน</h2>
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="list">
        {logs.map((l) => (
          <li key={l.id} className="card">
            <strong>{ACTIONS[l.action] ?? l.action}</strong> {describe(l)}
            <div className="muted">
              {l.actor ?? "ระบบ"}{l.target ? ` → ${l.target}` : ""} · {l.source} · {new Date(l.createdAt).toLocaleString("th-TH")}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
