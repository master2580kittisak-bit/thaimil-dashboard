import { useEffect, useState } from "react";
import { api, type Log } from "./api";
import { LogList } from "./ui";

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
      <LogList logs={logs} />
    </section>
  );
}
