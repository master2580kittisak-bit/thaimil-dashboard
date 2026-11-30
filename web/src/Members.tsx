import { useCallback, useEffect, useState } from "react";
import { api, type Me, type Member, type Role } from "./api";
import { TeamPanel } from "./TeamPanel";
import { Avatar, Chip, Status } from "./ui";

export function Members({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [teams, setTeams] = useState<string[]>([]);
  const [ranks, setRanks] = useState<{ id: number; name: string }[]>([]);
  const [scope, setScope] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const has = (p: string) => me.permissions.includes(p);

  const load = useCallback(async () => {
    const [m, r] = await Promise.all([
      api<{ members: Member[] }>(`/api/members?q=${encodeURIComponent(search)}`),
      api<{ roles: Role[] }>("/api/roles"),
    ]);
    setMembers(m.members);
    setRoles(r.roles);
  }, [search]);

  useEffect(() => {
    const t = setTimeout(() => load().catch((e) => setError(e.message)), 250);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    api<{ teams: string[] }>("/api/teams").then((r) => setTeams(r.teams), (e) => setError(e.message));
    api<{ ranks: { id: number; name: string }[] }>("/api/ranks").then((r) => setRanks(r.ranks), (e) => setError(e.message));
  }, []);

  async function act(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
    await load().catch((e) => setError(e.message));
    onChanged();
  }

  function run(question: string, action: () => Promise<unknown>) {
    if (confirm(question)) act(action);
  }

  function changeRank(m: Member, rankId: number) {
    const rank = ranks.find((x) => x.id === rankId);
    if (!rank) return;
    const reason = prompt(`เปลี่ยนยศ ${m.name} เป็น "${rank.name}"\nเหตุผล (เว้นว่างได้) กดยกเลิกเพื่อไม่เปลี่ยน`, "");
    if (reason !== null) act(() => api(`/api/members/${m.id}/rank`, "PATCH", { rankId, reason }));
  }

  // ปุ่มซ่อนตามสิทธิ์เพื่อความสะดวก การตรวจจริงอยู่ที่เซิร์ฟเวอร์
  const targetLevel = (m: Member) => Math.max(0, ...m.roles.map((r) => r.level));
  const manageable = (m: Member) => me.isOwner || (m.id !== me.user.id && targetLevel(m) < me.level);
  const grantable = (r: Role) => me.isOwner || r.level < me.level;
  const canTeam = (m: Member, perm: string) => (team: string) => {
    if (me.isOwner) return true;
    const allowed = has(perm) || !!me.scoped[team]?.includes(perm);
    return allowed && m.id !== me.user.id && targetLevel(m) < Math.max(me.level, me.scopedLevel[team] ?? 0);
  };

  return (
    <section>
      <h2>สมาชิก</h2>
      <input type="search" placeholder="ค้นหาชื่อ Discord, Discord ID หรือ Roblox Username" value={search} onChange={(e) => setSearch(e.target.value)} />
      {has("role.assign") && (
        <label className="row">
          บทบาทที่มอบให้มีผลกับ
          <select value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="">ทุกสังกัด</option>
            {teams.map((t) => (
              <option key={t} value={t}>เฉพาะ {t}</option>
            ))}
          </select>
        </label>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="list">
        {members.map((m) => {
          const manage = manageable(m);
          const unlockable = canTeam(m, "team.unlock");
          const lockable = canTeam(m, "team.lock");
          const myTeams = teams.filter((t) => unlockable(t) || lockable(t));
          return (
            <li key={m.id} className="card member">
              <Avatar m={m} />
              <div className="info">
                <strong>{m.name}</strong> <Status s={m.status} />
                <div className="muted">{m.rank ?? "ไม่มียศ"} · {m.discordId}</div>
                <div className="muted">
                  {m.robloxName ? `Roblox: ${m.robloxName} · ${m.trainingDone ? "ฝึกจบแล้ว" : "ยังไม่พบว่าฝึกจบ"}` : "ยังไม่เชื่อม Roblox"}
                  {me.guildRequired && ` · ${m.inGuild ? "อยู่ใน Discord" : "ไม่พบใน Discord"}`}
                </div>
                <div className="chips">
                  {m.roles.map((r) => (
                    <Chip
                      key={`${r.id}:${r.teamScope}`}
                      role={r}
                      onRemove={
                        has("role.assign") && manage && grantable(r) && r.key !== "member"
                          ? () =>
                              run(`ถอดบทบาท "${r.name}" จาก ${m.name}?`, () =>
                                api(`/api/members/${m.id}/roles/${r.id}${r.teamScope ? `?team=${encodeURIComponent(r.teamScope)}` : ""}`, "DELETE"),
                              )
                          : undefined
                      }
                    />
                  ))}
                </div>
              </div>
              {manage && (
                <div className="actions">
                  {has("rank.change") && (
                    <select value={m.rankId ?? ""} aria-label={`ยศของ ${m.name}`} onChange={(e) => changeRank(m, Number(e.target.value))}>
                      {m.rankId == null && <option value="">ไม่มียศ</option>}
                      {ranks.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  )}
                  {has("role.assign") && (
                    <select
                      value=""
                      aria-label={`มอบบทบาทให้ ${m.name}`}
                      onChange={(e) => {
                        const r = roles.find((x) => x.id === Number(e.target.value));
                        if (r)
                          run(`มอบบทบาท "${r.name}"${scope ? ` (เฉพาะ ${scope})` : ""} ให้ ${m.name}?`, () =>
                            api(`/api/members/${m.id}/roles`, "POST", { roleId: r.id, team: scope || undefined }),
                          );
                      }}
                    >
                      <option value="">+ มอบบทบาท</option>
                      {roles
                        .filter((r) => grantable(r) && !(scope && r.key) && !m.roles.some((x) => x.id === r.id && x.teamScope === scope))
                        .map((r) => (
                          <option key={r.id} value={r.id}>{r.name}</option>
                        ))}
                    </select>
                  )}
                  {m.robloxName && has("member.suspend") && (
                    <button onClick={() => run(`ยกเลิกการเชื่อม Roblox (${m.robloxName}) ของ ${m.name}?`, () => api(`/api/members/${m.id}/roblox`, "DELETE"))}>ยกเลิกเชื่อม Roblox</button>
                  )}
                  {m.id !== me.user.id && m.status !== "active" && has("member.activate") && (
                    <button onClick={() => run(`เปิดใช้งาน ${m.name}?`, () => api(`/api/members/${m.id}/status`, "PATCH", { status: "active" }))}>เปิดใช้งาน</button>
                  )}
                  {m.id !== me.user.id && m.status !== "suspended" && has("member.suspend") && (
                    <button className="danger" onClick={() => run(`ระงับ ${m.name}?`, () => api(`/api/members/${m.id}/status`, "PATCH", { status: "suspended" }))}>ระงับ</button>
                  )}
                </div>
              )}
              {m.robloxName && myTeams.length > 0 && (
                <TeamPanel member={m} teams={myTeams} canUnlock={unlockable} canLock={lockable} run={run} />
              )}
            </li>
          );
        })}
      </ul>
      {!members.length && <p className="muted">ไม่พบสมาชิก</p>}
    </section>
  );
}
