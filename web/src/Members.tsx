import { ChevronRight, Gamepad2, GraduationCap, Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type Me, type Member, type Role } from "./api";
import { Badge, Card, cx, Empty, inputClass, Notice, SkeletonRows } from "./components";
import { MemberDrawer } from "./MemberDrawer";
import { Avatar, Rank, RoleChip, STATUS, StatusBadge } from "./shared";

export function Members({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [roles, setRoles] = useState<Role[]>([]);
  const [teams, setTeams] = useState<string[]>([]);
  const [ranks, setRanks] = useState<{ id: number; name: string }[]>([]);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [linked, setLinked] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const [m, r] = await Promise.all([
      api<{ members: Member[] }>(`/api/members?q=${encodeURIComponent(search)}`),
      api<{ roles: Role[] }>("/api/roles"),
    ]);
    setMembers(m.members);
    setRoles(r.roles);
    setError("");
  }, [search]);

  useEffect(() => {
    const t = setTimeout(() => load().catch((e) => setError(e.message)), 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api<{ teams: string[] }>("/api/teams").then((r) => setTeams(r.teams), (e) => setError(e.message));
    api<{ ranks: { id: number; name: string }[] }>("/api/ranks").then((r) => setRanks(r.ranks), (e) => setError(e.message));
  }, []);

  const shown = members?.filter(
    (m) => (!status || m.status === status) && (!linked || !!m.robloxName === (linked === "yes")),
  );
  const current = members?.find((m) => m.id === selected);

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <label className="relative basis-full sm:min-w-60 sm:flex-1 sm:basis-0">
          <Search className="pointer-events-none absolute left-3.5 top-3.5 size-4 text-mute" aria-hidden />
          <input
            type="search"
            className={cx(inputClass, "pl-10")}
            aria-label="ค้นหาสมาชิก"
            placeholder="ค้นหาชื่อสมาชิก, Discord ID หรือ Roblox Username"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <select className={cx(inputClass, "!w-auto max-sm:!flex-1")} aria-label="กรองตามสถานะ" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">ทุกสถานะ</option>
          {Object.entries(STATUS).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <select className={cx(inputClass, "!w-auto max-sm:!flex-1")} aria-label="กรองตามการเชื่อม Roblox" value={linked} onChange={(e) => setLinked(e.target.value)}>
          <option value="">Roblox ทั้งหมด</option>
          <option value="yes">เชื่อมแล้ว</option>
          <option value="no">ยังไม่เชื่อม</option>
        </select>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="mt-4">
        {!shown ? (
          !error && <SkeletonRows />
        ) : !shown.length ? (
          <Empty>ไม่พบสมาชิก</Empty>
        ) : (
          <Card className="overflow-hidden">
            <div className="hidden grid-cols-[2fr_1fr_1.4fr_1.4fr_1rem] gap-4 border-b border-white/10 px-4 py-2.5 text-xs font-medium text-mute md:grid">
              <span>สมาชิก</span>
              <span>สถานะ / ยศ</span>
              <span>Roblox</span>
              <span>บทบาท</span>
            </div>
            <ul className="stagger divide-y divide-white/5">
              {shown.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(m.id)}
                    className="relative z-10 grid w-full gap-x-4 gap-y-2 px-4 py-3.5 text-left transition hover:bg-sky-tac/[0.07] active:bg-sky-tac/10 md:grid-cols-[2fr_1fr_1.4fr_1.4fr_1rem] md:items-center"
                  >
                    <span className="flex min-w-0 items-center gap-3">
                      <Avatar m={m} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{m.name}</span>
                        <span className="block truncate font-mono text-xs text-mute">{m.discordId ?? "ไม่มี Discord"}</span>
                      </span>
                    </span>
                    <span className="flex flex-wrap items-center gap-2 md:flex-col md:items-start md:gap-1">
                      <StatusBadge s={m.status} />
                      <Rank name={m.rank} />
                    </span>
                    <span className="flex min-w-0 flex-wrap gap-1.5">
                      {m.robloxName ? (
                        <>
                          <Badge icon={Gamepad2}>{m.robloxName}</Badge>
                          <Badge tone={m.trainingDone ? "ok" : "warn"} icon={GraduationCap}>{m.trainingDone ? "ฝึกจบแล้ว" : "ยังไม่พบว่าฝึกจบ"}</Badge>
                        </>
                      ) : (
                        <span className="text-xs text-mute">ยังไม่เชื่อม</span>
                      )}
                      {me.guildRequired && !m.inGuild && <Badge tone="warn">ไม่พบใน Discord</Badge>}
                    </span>
                    <span className="flex flex-wrap gap-1">
                      {m.roles.map((r) => (
                        <RoleChip key={`${r.id}:${r.teamScope}`} role={r} />
                      ))}
                    </span>
                    <ChevronRight className="hidden size-4 text-mute md:block" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        )}
        {members?.length === 100 && <p className="mt-2 text-xs text-mute">แสดง 100 รายการแรก ใช้ช่องค้นหาเพื่อหาคนอื่น</p>}
      </div>

      {current && (
        <MemberDrawer
          me={me}
          member={current}
          roles={roles}
          teams={teams}
          ranks={ranks}
          onClose={() => setSelected(null)}
          reload={async () => {
            await load().catch((e) => setError(e.message));
            onChanged();
          }}
        />
      )}
    </>
  );
}
