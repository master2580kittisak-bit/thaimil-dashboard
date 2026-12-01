import { Bot, Clock, LogIn, Search, UserRound } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Log, type Member } from "./api";
import { Button, Card, cx, Empty, inputClass, Notice, SkeletonRows } from "./components";
import { Avatar, Rank, StatusBadge, time, Timeline } from "./shared";

interface Data {
  summary: { lastLogin: string; lastSeen: string | null; joined: string; logins30d: number; botCommands30d: number };
  events: Log[];
}

const FILTERS: [string, string, (a: string) => boolean][] = [
  ["all", "ทั้งหมด", () => true],
  ["auth", "การเข้าระบบ", (a) => a.startsWith("auth.")],
  ["rank", "ยศและสถานะ", (a) => a === "rank.change" || a === "group.rank" || a === "member.status"],
  ["team", "สังกัด", (a) => a.startsWith("team.") || a.startsWith("regiment.")],
  ["bot", "คำสั่งบอท", (a) => a === "bot.command"],
  ["role", "บทบาท", (a) => a.startsWith("role.")],
  ["profile", "โปรไฟล์และ Roblox", (a) => a.startsWith("profile.") || a.startsWith("roblox.") || a === "member.register"],
];

export function Activity() {
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState<Member[] | null>(null);
  const [selected, setSelected] = useState<Member | null>(null);
  const [data, setData] = useState<Data | null>(null);
  const [filter, setFilter] = useState("all");
  const [error, setError] = useState("");

  useEffect(() => {
    const t = setTimeout(
      () =>
        api<{ members: Member[] }>(`/api/members?q=${encodeURIComponent(search)}`).then(
          (r) => setMembers(r.members),
          (e) => setError(e.message),
        ),
      250,
    );
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!selected) return;
    setData(null);
    setError("");
    // กันคำตอบของคนก่อนหน้ามาทับคนที่เลือกล่าสุด
    let current = true;
    api<Data>(`/api/members/${selected.id}/activity`).then(
      (d) => current && setData(d),
      (e) => current && setError(e.message),
    );
    return () => {
      current = false;
    };
  }, [selected]);

  const match = FILTERS.find(([key]) => key === filter)![2];

  return (
    <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
      <section>
        <label className="relative block">
          <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-mute" aria-hidden />
          <input type="search" className={cx(inputClass, "pl-9")} aria-label="ค้นหาสมาชิก" placeholder="ค้นหาสมาชิก" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <Card className="mt-3 max-h-64 overflow-y-auto lg:max-h-[70vh]">
          {!members ? (
            <SkeletonRows rows={3} />
          ) : (
            <ul className="divide-y divide-white/5">
              {members.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    aria-current={selected?.id === m.id}
                    onClick={() => setSelected(m)}
                    className={cx("flex w-full items-center gap-3 px-3 py-2 text-left", selected?.id === m.id ? "bg-emerald-tac/10" : "hover:bg-white/[0.04]")}
                  >
                    <Avatar m={m} className="size-8 text-sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">{m.name}</span>
                      <span className="block truncate text-xs text-mute">{m.rank ?? "ไม่มียศ"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      <section className="min-w-0">
        {error && <Notice tone="danger">{error}</Notice>}
        {!selected ? (
          <Empty>เลือกสมาชิกเพื่อดูความเคลื่อนไหว</Empty>
        ) : (
          <>
            <Card className="flex flex-wrap items-center gap-4 p-4">
              <Avatar m={selected} className="size-14 text-lg" />
              <div className="mr-auto min-w-0">
                <div className="truncate font-semibold">{selected.name}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge s={selected.status} />
                  <Rank name={selected.rank} />
                </div>
              </div>
            </Card>
            {!data ? (
              !error && <div className="mt-3"><SkeletonRows /></div>
            ) : (
              <>
                <div className="mt-3 grid grid-cols-2 gap-3 xl:grid-cols-4">
                  {(
                    [
                      [LogIn, "ล็อกอินล่าสุด", time(data.summary.lastLogin)],
                      [Clock, "ใช้งานล่าสุด", data.summary.lastSeen ? time(data.summary.lastSeen) : "-"],
                      [UserRound, "เข้าระบบ 30 วัน", `${data.summary.logins30d} ครั้ง`],
                      [Bot, "คำสั่งบอท 30 วัน", `${data.summary.botCommands30d} ครั้ง`],
                    ] as const
                  ).map(([Icon, label, value]) => (
                    <Card key={label} className="p-4">
                      <div className="flex items-center gap-2 text-xs text-mute">
                        <Icon className="size-4" aria-hidden />
                        {label}
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold">{value}</div>
                    </Card>
                  ))}
                </div>
                <div className="my-3 flex flex-wrap gap-2">
                  {FILTERS.map(([key, label]) => (
                    <Button key={key} variant={filter === key ? "primary" : "secondary"} aria-pressed={filter === key} onClick={() => setFilter(key)}>
                      {label}
                    </Button>
                  ))}
                </div>
                <Card className="p-5">
                  <Timeline logs={data.events.filter((e) => match(e.action))} />
                </Card>
                <p className="mt-2 text-xs text-mute">สูงสุด 300 รายการล่าสุด กิจกรรมทั่วไปเก็บ 90 วัน</p>
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}
