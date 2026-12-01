import { Bot, Cpu, Globe, RefreshCw, Search, Shield } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type Log } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Notice, SkeletonRows } from "./components";
import { ACTIONS, ACTIVITY_ONLY, describe, time } from "./shared";

const SOURCES = { web: ["เว็บ", Globe], bot: ["บอท", Bot], system: ["ระบบ", Cpu] } as const;

export function Logs() {
  const [logs, setLogs] = useState<Log[] | null>(null);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api<{ logs: Log[] }>("/api/logs")
      .then((r) => {
        setLogs(r.logs);
        setError("");
      }, (e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);
  useEffect(load, [load]);

  const q = search.trim().toLowerCase();
  const shown = logs?.filter(
    (l) =>
      (!action || l.action === action) &&
      (!source || l.source === source) &&
      (!q || [l.actor, l.target, describe(l)].some((v) => v?.toLowerCase().includes(q))),
  );

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <label className="relative basis-full sm:min-w-52 sm:flex-1 sm:basis-0">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-mute" aria-hidden />
          <input type="search" className={cx(inputClass, "pl-9")} aria-label="ค้นหาใน Log" placeholder="ค้นหาชื่อ สังกัด บทบาท" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select className={cx(inputClass, "!w-auto")} aria-label="กรองตามการกระทำ" value={action} onChange={(e) => setAction(e.target.value)}>
          <option value="">ทุกการกระทำ</option>
          {Object.entries(ACTIONS).filter(([key]) => !ACTIVITY_ONLY.has(key)).map(([key, [label]]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <select className={cx(inputClass, "!w-auto")} aria-label="กรองตามแหล่งที่มา" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">ทุกแหล่ง</option>
          {Object.entries(SOURCES).map(([key, [label]]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
        <Button icon={RefreshCw} loading={loading} onClick={load}>รีเฟรช</Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="mt-4">
        {!shown ? (
          !error && <SkeletonRows />
        ) : !shown.length ? (
          <Empty>ไม่พบรายการ</Empty>
        ) : (
          <>
          <ul className="stagger space-y-2 md:hidden">
            {shown.map((l) => {
              const [label, Icon, color] = ACTIONS[l.action] ?? [l.action, Shield, "text-mute"];
              const [sourceLabel, SourceIcon] = SOURCES[l.source as keyof typeof SOURCES] ?? [l.source, Cpu];
              const detail = describe(l);
              return (
                <li key={l.id} className="card p-3.5 text-sm">
                  <div className="flex items-start gap-2">
                    <Icon className={cx("mt-0.5 size-4 shrink-0", color)} aria-hidden />
                    <span className="min-w-0 flex-1 font-medium">{label}</span>
                    <Badge icon={SourceIcon}>{sourceLabel}</Badge>
                  </div>
                  {detail && <p className="mt-1 break-words text-mute">{detail}</p>}
                  <p className="mt-2 text-xs text-mute">
                    {l.actor ?? "ระบบ"}
                    {l.target ? ` → ${l.target}` : ""} · {time(l.createdAt)}
                  </p>
                </li>
              );
            })}
          </ul>
          <Card className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead className="border-b border-white/10 text-xs text-mute">
                <tr>
                  {["เวลา", "การกระทำ", "รายละเอียด", "ผู้สั่ง", "เป้าหมาย", "จาก"].map((h) => (
                    <th key={h} scope="col" className="px-4 py-2.5 font-medium">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {shown.map((l) => {
                  const [label, Icon, color] = ACTIONS[l.action] ?? [l.action, Shield, "text-mute"];
                  const [sourceLabel, SourceIcon] = SOURCES[l.source as keyof typeof SOURCES] ?? [l.source, Cpu];
                  return (
                    <tr key={l.id} className="hover:bg-white/[0.04]">
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-mute">{time(l.createdAt)}</td>
                      <td className="px-4 py-3">
                        <span className="flex items-center gap-2 font-medium">
                          <Icon className={cx("size-4 shrink-0", color)} aria-hidden />
                          {label}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-mute">{describe(l) || "-"}</td>
                      <td className="px-4 py-3">{l.actor ?? "ระบบ"}</td>
                      <td className="px-4 py-3">{l.target ?? "-"}</td>
                      <td className="px-4 py-3"><Badge icon={SourceIcon}>{sourceLabel}</Badge></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
          </>
        )}
        <p className="mt-2 text-xs text-mute">แสดงสูงสุด 200 รายการล่าสุด ตัวกรองมีผลกับรายการที่แสดง</p>
      </div>
    </>
  );
}
