import {
  Activity,
  Ban,
  CircleCheck,
  GraduationCap,
  Hourglass,
  Link2,
  Medal,
  RefreshCw,
  Shield,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { TEAMS } from "../../src/server/services/teams";
import { api } from "./api";
import { Badge, Card, cx, Empty, Notice, SectionTitle, Skeleton } from "./components";

interface Data {
  counts: Record<"total" | "active" | "pending" | "suspended" | "linked" | "trained" | "syncPending" | "syncFailed", number>;
  teams: { team: string; count: number }[];
  ranks: { name: string; count: number }[];
}

const KPI: [keyof Data["counts"], string, LucideIcon, string][] = [
  ["total", "สมาชิกทั้งหมด", Users, "text-ink"],
  ["active", "ใช้งานได้", CircleCheck, "text-emerald-tac"],
  ["pending", "รอเปิดใช้งาน", Hourglass, "text-gold"],
  ["suspended", "ถูกระงับ", Ban, "text-danger"],
  ["linked", "เชื่อม Roblox แล้ว", Link2, "text-olive"],
  ["trained", "ฝึกจบแล้ว", GraduationCap, "text-olive"],
];

function Bars({ rows, total, gold }: { rows: [string, number][]; total: number; gold?: boolean }) {
  if (!rows.length) return <Empty>ยังไม่มีข้อมูล</Empty>;
  return (
    <Card className="space-y-3 p-5">
      {rows.map(([name, count]) => (
        <div key={name}>
          <div className="mb-1 flex justify-between gap-3 text-sm">
            <span>{name}</span>
            <span className="font-mono text-mute">{count}/{total}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/5">
            <div
              className={cx("h-full rounded-full bg-gradient-to-r transition-all duration-700", gold ? "from-gold/60 to-gold" : "from-olive to-emerald-tac")}
              style={{ width: `${total ? Math.min(100, (count / total) * 100) : 0}%` }}
            />
          </div>
        </div>
      ))}
    </Card>
  );
}

export function Overview() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [updated, setUpdated] = useState<Date | null>(null);

  // อัปเดตทุก 10 วินาที (เฉพาะตอนแท็บเปิดอยู่)
  useEffect(() => {
    const load = () =>
      api<Data>("/api/overview").then(
        (d) => {
          setData(d);
          setError("");
          setUpdated(new Date());
        },
        (e) => setError(e.message),
      );
    load();
    const timer = setInterval(() => !document.hidden && load(), 10_000);
    return () => clearInterval(timer);
  }, []);

  if (!data)
    return error ? (
      <Notice tone="danger">{error}</Notice>
    ) : (
      <div className="grid gap-3 sm:grid-cols-3" role="status" aria-label="กำลังโหลด">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-28" />
        ))}
      </div>
    );

  const c = data.counts;
  const teamCount = new Map(data.teams.map((t) => [t.team, t.count]));
  return (
    <>
      {error && <Notice tone="danger">{error} (แสดงข้อมูลล่าสุดที่โหลดได้)</Notice>}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {KPI.map(([key, label, Icon, color]) => (
          <Card key={key} className="flex items-center gap-4 p-4">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04]">
              <Icon className={cx("size-5", color)} aria-hidden />
            </span>
            <div className="min-w-0">
              <div className={cx("font-mono text-3xl font-semibold", color)}>{c[key]}</div>
              <div className="truncate text-xs text-mute">{label}</div>
            </div>
          </Card>
        ))}
      </div>

      <SectionTitle
        icon={Activity}
        aside={updated && <span className="font-mono text-xs text-mute">อัปเดต {updated.toLocaleTimeString("th-TH")}</span>}
      >
        คิวซิงก์เข้าแมพ
      </SectionTitle>
      <Card className="flex flex-wrap items-center gap-3 p-5">
        <Badge tone={c.syncPending ? "warn" : "neutral"} icon={RefreshCw}>รอซิงก์ {c.syncPending}</Badge>
        <Badge tone={c.syncFailed ? "danger" : "neutral"} icon={TriangleAlert}>ไม่สำเร็จ {c.syncFailed}</Badge>
        <span className="text-sm text-mute">
          {c.syncFailed
            ? "มีคำสั่งที่ส่งไม่สำเร็จ เปิดหน้าสมาชิกแล้วสั่งใหม่"
            : c.syncPending
              ? "ระบบกำลังลองส่งเข้าแมพ"
              : "ทุกคำสั่งถูกส่งเข้าแมพแล้ว"}
        </span>
      </Card>

      <div className="grid gap-x-5 lg:grid-cols-2">
        <section>
          <SectionTitle icon={Shield}>ปลดล็อกแต่ละสังกัด</SectionTitle>
          <Bars rows={TEAMS.map((t) => [t, teamCount.get(t) ?? 0])} total={c.linked} />
          <p className="mt-2 text-xs text-mute">เทียบกับสมาชิกที่เชื่อม Roblox จากข้อมูลล่าสุดที่เว็บทราบ</p>
        </section>
        <section>
          <SectionTitle icon={Medal}>กำลังพลตามยศ</SectionTitle>
          <Bars rows={data.ranks.map((r) => [r.name, r.count])} total={c.total} gold />
        </section>
      </div>
    </>
  );
}
