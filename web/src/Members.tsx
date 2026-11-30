import { useCallback, useEffect, useState } from "react";
import { api, type Me, type Member, type Role } from "./api";
import { TeamPanel } from "./TeamPanel";
import { Avatar, Chip, Status } from "./ui";

export function Members({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [teams, setTeams] = useState<string[]>([]);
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
  }, []);

  async function run(question: string, action: () => Promise<unknown>) {
    if (!confirm(question)) return;
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
    }
    await load().catch((e) => setError(e.message));
    onChanged();
  }

  // ปุ่มซ่อนตามสิทธิ์เพื่อความสะดวก การตรวจจริงอยู่ที่เซิร์ฟเวอร์
  const manageable = (m: Member) =>
    me.isOwner || (m.id !== me.user.id && Math.max(0, ...m.roles.map((r) => r.level)) < me.level);
  const grantable = (r: Role) => me.isOwner || r.level < me.level;

  return (
    <section>
      <h2>สมาชิก</h2>
      <input type="search" placeholder="ค้นหาชื่อ Discord, Discord ID หรือ Roblox Username" value={search} onChange={(e) => setSearch(e.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="list">
        {members.map((m) => (
          <li key={m.id} className="card member">
            <Avatar m={m} />
            <div className="info">
              <strong>{m.name}</strong> <Status s={m.status} />
              <div className="muted">{m.rank ?? "ไม่มียศ"} · {m.discordId}</div>
              <div className="muted">
                {m.robloxName ? `Roblox: ${m.robloxName} · ${m.trainingDone ? "ฝึกจบแล้ว" : "ยังไม่พบว่าฝึกจบ"}` : "ยังไม่เชื่อม Roblox"}
              </div>
              <div className="chips">
                {m.roles.map((r) => (
                  <Chip
                    key={r.id}
                    role={r}
                    onRemove={
                      has("role.assign") && manageable(m) && grantable(r) && r.key !== "member"
                        ? () => run(`ถอดบทบาท "${r.name}" จาก ${m.name}?`, () => api(`/api/members/${m.id}/roles/${r.id}`, "DELETE"))
                        : undefined
                    }
                  />
                ))}
              </div>
            </div>
            {manageable(m) && (
              <div className="actions">
                {has("role.assign") && (
                  <select
                    value=""
                    aria-label={`มอบบทบาทให้ ${m.name}`}
                    onChange={(e) => {
                      const r = roles.find((x) => x.id === Number(e.target.value));
                      if (r) run(`มอบบทบาท "${r.name}" ให้ ${m.name}?`, () => api(`/api/members/${m.id}/roles`, "POST", { roleId: r.id }));
                    }}
                  >
                    <option value="">+ มอบบทบาท</option>
                    {roles.filter((r) => grantable(r) && !m.roles.some((x) => x.id === r.id)).map((r) => (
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
            {m.robloxName && manageable(m) && (has("team.unlock") || has("team.lock")) && (
              <TeamPanel member={m} teams={teams} canUnlock={has("team.unlock")} canLock={has("team.lock")} run={run} />
            )}
          </li>
        ))}
      </ul>
      {!members.length && <p className="muted">ไม่พบสมาชิก</p>}

      <h3>บทบาทและสิทธิ์</h3>
      <ul className="list">
        {roles.map((r) => (
          <li key={r.id} className="card">
            <Chip role={r} /> <span className="muted">ลำดับ {r.level}</span>
            <div className="muted">{r.permissions?.join(" · ") || "ยังไม่มีสิทธิ์"}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
