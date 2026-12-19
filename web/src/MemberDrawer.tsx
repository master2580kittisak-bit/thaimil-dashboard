import { isScoutRole, SCOUT_TEAM } from "../../src/server/services/scoutOptions";
import { Ban, Medal, RefreshCw, Shield, ShieldPlus, TriangleAlert, Unlink, UserCheck } from "lucide-react";
import { useState } from "react";
import { GROUP_RANK_LEVEL, TEAM_ANY_LEVEL, TEAM_SELF_LEVEL } from "../../src/server/services/levels";
import { api, type Me, type Member, type Role } from "./api";
import { Badge, Button, cx, Drawer, inputClass, Notice, Switch, useFeedback, type ConfirmOptions } from "./components";
import { GroupRankControl } from "./GroupRank";
import { Moderation } from "./Moderation";
import { ScoutBadge, useCertified } from "./ScoutCamp";
import { Avatar, Rank, RoleChip, StatusBadge } from "./shared";

interface Props {
  me: Me;
  member: Member;
  roles: Role[];
  teams: string[];
  ranks: { id: number; name: string }[];
  onClose: () => void;
  reload: () => Promise<void>;
}

export function MemberDrawer({ me, member: m, roles, teams, ranks, onClose, reload }: Props) {
  const { toast, confirm } = useFeedback();
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState("");
  const scoutCert = useCertified();
  const has = (p: string) => me.permissions.includes(p);

  async function act(done: string, action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      toast(done);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await reload();
    setBusy(false);
  }

  async function ask(options: ConfirmOptions, done: string, action: (input: string) => Promise<unknown>) {
    const input = await confirm(options);
    if (input !== null) await act(done, () => action(input));
  }

  // ปุ่มซ่อนตามสิทธิ์เพื่อความสะดวก การตรวจจริงอยู่ที่เซิร์ฟเวอร์
  const targetLevel = Math.max(0, ...m.roles.map((r) => r.level));
  const manage = me.isOwner || (m.id !== me.user.id && targetLevel < me.level);
  const grantable = (r: Role) => me.isOwner || r.level < me.level;
  const canTeam = (perm: string) => (team: string) => {
    if (me.isOwner) return true;
    const allowed = has(perm) || !!me.scoped[team]?.includes(perm);
    // ของตัวเอง: ผู้บัญชาการสูงสุดขึ้นไป / ปลดล็อกให้คนอื่นได้ทุกคน: บอร์ดบริหารขึ้นไป
    const self = m.id === me.user.id;
    if (has(perm) && (self ? me.level >= TEAM_SELF_LEVEL : perm === "team.unlock" && me.level >= TEAM_ANY_LEVEL)) return true;
    return allowed && m.id !== me.user.id && targetLevel < Math.max(me.level, me.scopedLevel[team] ?? 0);
  };
  const canUnlock = canTeam("team.unlock");
  const canLock = canTeam("team.lock");
  const myTeams = teams.filter((t) => canUnlock(t) || canLock(t));

  // สิทธิ์เฉพาะกรม (เจ้ากรม) ของ ยศ และสังกัดหลัก
  const canIn = (perm: string, team: string) =>
    me.isOwner ||
    (m.id !== me.user.id &&
      (has(perm) || !!me.scoped[team]?.includes(perm)) &&
      targetLevel < Math.max(me.level, me.scopedLevel[team] ?? 0));
  const canRank = (manage && has("rank.change")) || (!!m.primaryTeam && canIn("rank.change", m.primaryTeam));
  const regimentChoices = teams.filter((t) => canIn("regiment.assign", t));
  const canRegiment = regimentChoices.length > 0 && (!m.primaryTeam || regimentChoices.includes(m.primaryTeam));

  function changeTeam(team: string, unlocked: boolean) {
    const verb = unlocked ? "ปลดล็อก" : "ล็อก";
    ask(
      {
        title: `${verb}สังกัด`,
        body: `${verb} "${team}" ให้ ${m.name} (Roblox: ${m.robloxName})?`,
        confirmLabel: verb,
        danger: !unlocked,
      },
      `${verb} "${team}" แล้ว`,
      async () => {
        const res = await api<{ error: string | null }>(`/api/members/${m.id}/teams`, "POST", { team, unlocked });
        if (res.error) throw new Error(`บันทึกคำสั่งแล้ว แต่ยังส่งเข้าแมพไม่ได้ ระบบจะลองใหม่เอง: ${res.error}`);
      },
    );
  }

  const heading = "mb-2 flex items-center gap-2 text-sm font-semibold";

  return (
    <Drawer title="จัดการสมาชิก" onClose={onClose}>
      <div className="space-y-6 p-5">
        <div className="flex items-center gap-4">
          <Avatar m={m} className="size-16 text-xl" />
          <div className="min-w-0">
            <div className="break-all text-lg font-semibold">{m.name}</div>
            <div className="font-mono text-xs text-mute">{m.discordId ?? "ไม่มี Discord"}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <StatusBadge s={m.status} />
              <Rank name={m.rank} />
              {scoutCert.ids.has(m.id) && <ScoutBadge />}
              {scoutCert.ids.has(m.id) && has("scout.review") && m.id !== me.user.id && (
                <Button
                  variant="ghost"
                  disabled={busy}
                  onClick={() =>
                    ask(
                      { title: "ถอนการรับรองค่ายลูกเสือ", body: `ถอนการรับรองของ ${m.name}?`, danger: true, confirmLabel: "ถอน", inputLabel: "เหตุผล (อย่างน้อย 3 ตัวอักษร)" },
                      "ถอนการรับรองแล้ว",
                      async (reason) => {
                        await api(`/api/scout-training/members/${m.id}/revoke`, "POST", { reason });
                        await scoutCert.reload();
                      },
                    )
                  }
                >
                  ถอนการรับรอง
                </Button>
              )}
            </div>
          </div>
        </div>
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm">
          {m.robloxName ? `Roblox: ${m.robloxName} · ${m.trainingDone ? "ฝึกจบแล้ว" : "ยังไม่พบว่าฝึกจบ"}` : "ยังไม่เชื่อม Roblox"}
          {me.guildRequired && ` · ${m.inGuild ? "อยู่ใน Discord" : "ไม่พบใน Discord"}`}
        </div>

        {canRegiment && (
          <section>
            <h3 className={heading}><Shield className="size-4 text-olive" aria-hidden />สังกัดหลัก</h3>
            <select
              className={inputClass}
              aria-label={`สังกัดหลักของ ${m.name}`}
              disabled={busy}
              value={m.primaryTeam ?? ""}
              onChange={(e) => {
                const team = e.target.value || null;
                ask(
                  { title: "กำหนดสังกัดหลัก", body: `ให้ ${m.name} สังกัด ${team ?? "ไม่มีสังกัดหลัก"}?` },
                  "บันทึกสังกัดหลักแล้ว",
                  () => api(`/api/members/${m.id}/regiment`, "PUT", { team }),
                );
              }}
            >
              <option value="">ไม่มีสังกัดหลัก</option>
              {regimentChoices.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </section>
        )}

        {manage && m.id !== me.user.id && (me.isOwner || (has("group.rank") && me.level >= GROUP_RANK_LEVEL)) && (
          <GroupRankControl member={m} busy={busy} ask={(options, done, action) => ask(options, done, action)} />
        )}

        {canRank && m.rankFromGroup && (
          <p className="text-xs text-mute">ยศ "{m.rank}" มาจากกลุ่ม Roblox ปรับได้ที่หัวข้อยศในกลุ่ม</p>
        )}
        {canRank && !m.rankFromGroup && (
          <section>
            <h3 className={heading}><Medal className="size-4 text-gold" aria-hidden />ยศ</h3>
            <select
              className={inputClass}
              aria-label={`ยศของ ${m.name}`}
              disabled={busy}
              value={m.rankId ?? ""}
              onChange={(e) => {
                const rank = ranks.find((x) => x.id === Number(e.target.value));
                if (!rank) return;
                ask(
                  { title: "เปลี่ยนยศ", body: `เปลี่ยนยศ ${m.name} เป็น "${rank.name}"`, inputLabel: "เหตุผล (เว้นว่างได้)" },
                  `เปลี่ยนยศเป็น ${rank.name} แล้ว`,
                  (reason) => api(`/api/members/${m.id}/rank`, "PATCH", { rankId: rank.id, reason }),
                );
              }}
            >
              {m.rankId == null && <option value="">ไม่มียศ</option>}
              {ranks.map((r) => (
                <option key={r.id} value={r.id}>{r.name}</option>
              ))}
            </select>
          </section>
        )}

        <section>
          <h3 className={heading}><Shield className="size-4 text-olive" aria-hidden />บทบาท</h3>
          <div className="flex flex-wrap gap-1.5">
            {m.roles.map((r) => (
              <RoleChip
                key={`${r.id}:${r.teamScope}`}
                role={r}
                onRemove={
                  has("role.assign") && manage && grantable(r) && r.key !== "member"
                    ? () =>
                        ask(
                          { title: "ถอดบทบาท", body: `ถอดบทบาท "${r.name}" จาก ${m.name}?`, danger: true, confirmLabel: "ถอด" },
                          `ถอดบทบาท ${r.name} แล้ว`,
                          () => api(`/api/members/${m.id}/roles/${r.id}${r.teamScope ? `?team=${encodeURIComponent(r.teamScope)}` : ""}`, "DELETE"),
                        )
                    : undefined
                }
              />
            ))}
          </div>
          {manage && has("role.assign") && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <select className={inputClass} aria-label="บทบาทที่มอบให้มีผลกับ" value={scope} onChange={(e) => setScope(e.target.value)}>
                <option value="">มีผลทุกสังกัด</option>
                {teams.map((t) => (
                  <option key={t} value={t}>เฉพาะ {t}</option>
                ))}
              </select>
              <select
                className={inputClass}
                aria-label={`มอบบทบาทให้ ${m.name}`}
                disabled={busy}
                value=""
                onChange={(e) => {
                  const r = roles.find((x) => x.id === Number(e.target.value));
                  if (r)
                    ask(
                      { title: "มอบบทบาท", body: `มอบบทบาท "${r.name}"${scope ? ` (เฉพาะ ${scope})` : ""} ให้ ${m.name}?` },
                      `มอบบทบาท ${r.name} แล้ว`,
                      () => api(`/api/members/${m.id}/roles`, "POST", { roleId: r.id, team: scope || undefined }),
                    );
                }}
              >
                <option value="">+ มอบบทบาท</option>
                {roles
                  .filter((r) => grantable(r) && (isScoutRole(r.key) ? scope === SCOUT_TEAM : r.key === "chief" ? !!scope : !(scope && r.key)) && !m.roles.some((x) => x.id === r.id && x.teamScope === scope))
                  .map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
              </select>
            </div>
          )}
        </section>

        {!m.robloxName && myTeams.length > 0 && (
          <Notice>ต้องเชื่อมบัญชี Roblox ก่อน จึงจะปลดล็อกสังกัดในแมพได้</Notice>
        )}

        {m.robloxName && myTeams.length > 0 && (
          <section>
            <h3 className={heading}>
              <ShieldPlus className="size-4 text-emerald-tac" aria-hidden />
              สังกัดในแมพ
              <span className="ml-auto font-mono text-xs text-mute">{m.unlockedTeams?.length ?? 0} ปลดล็อก</span>
            </h3>
            <ul className="divide-y divide-white/5 rounded-xl border border-white/10">
              {myTeams.map((team) => {
                const open = m.unlockedTeams?.includes(team) ?? false;
                const job = m.teamJobs?.find((j) => j.team === team);
                const failed = job?.status === "failed";
                return (
                  <li key={team} className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      <span className={cx("min-w-0 flex-1 text-sm", !open && "text-mute")}>{team}</span>
                      {job?.status === "pending" && (
                        <Badge tone="warn" icon={RefreshCw}>กำลังซิงก์: {job.unlocked ? "ปลดล็อก" : "ล็อก"}</Badge>
                      )}
                      <Switch
                        label={`${team}: ${open ? "ปลดล็อกอยู่" : "ล็อกอยู่"}`}
                        checked={open}
                        disabled={busy || !(open ? canLock(team) : canUnlock(team))}
                        onChange={(next) => changeTeam(team, next)}
                      />
                    </div>
                    {failed && (
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <Badge tone="danger" icon={TriangleAlert}>ซิงก์ไม่สำเร็จ: {job.error}</Badge>
                        {canUnlock(team) && <Button onClick={() => changeTeam(team, true)}>สั่งปลดล็อกใหม่</Button>}
                        {canLock(team) && <Button variant="danger" onClick={() => changeTeam(team, false)}>สั่งล็อกใหม่</Button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <p className="mt-2 text-xs text-mute">
              ค่าที่แสดงเป็นสำเนาล่าสุดที่เว็บทราบ ล็อกสังกัดที่ผู้เล่นกำลังสังกัดอยู่จะมีผลหลังเปลี่ยนทีม
            </p>
          </section>
        )}

        {manage && has("profile.moderate") && <Moderation member={m} busy={busy} ask={ask} />}

        {manage && (
          <section className="flex flex-wrap gap-2 border-t border-white/10 pt-4">
            {m.robloxName && has("member.suspend") && (
              <Button
                icon={Unlink}
                disabled={busy}
                onClick={() =>
                  ask(
                    { title: "ยกเลิกการเชื่อม Roblox", body: `ยกเลิกการเชื่อม Roblox (${m.robloxName}) ของ ${m.name}?`, danger: true },
                    "ยกเลิกการเชื่อมแล้ว",
                    () => api(`/api/members/${m.id}/roblox`, "DELETE"),
                  )
                }
              >
                ยกเลิกเชื่อม Roblox
              </Button>
            )}
            {m.id !== me.user.id && m.status !== "active" && has("member.activate") && (
              <Button
                variant="primary"
                icon={UserCheck}
                disabled={busy}
                onClick={() =>
                  ask({ title: "เปิดใช้งานสมาชิก", body: `เปิดใช้งาน ${m.name}?` }, "เปิดใช้งานแล้ว", () =>
                    api(`/api/members/${m.id}/status`, "PATCH", { status: "active" }),
                  )
                }
              >
                เปิดใช้งาน
              </Button>
            )}
            {m.id !== me.user.id && m.status !== "suspended" && has("member.suspend") && (
              <Button
                variant="danger"
                icon={Ban}
                disabled={busy}
                onClick={() =>
                  ask({ title: "ระงับสมาชิก", body: `ระงับ ${m.name}?`, danger: true, confirmLabel: "ระงับ" }, "ระงับแล้ว", () =>
                    api(`/api/members/${m.id}/status`, "PATCH", { status: "suspended" }),
                  )
                }
              >
                ระงับ
              </Button>
            )}
          </section>
        )}
      </div>
    </Drawer>
  );
}
