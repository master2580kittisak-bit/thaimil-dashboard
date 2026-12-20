import { BadgeCheck, ChevronRight, Crown, ExternalLink, Gamepad2, GraduationCap, LockOpen, Medal, Search, Shield, Star } from "lucide-react";
import { Fragment, useEffect, useState, type ReactNode } from "react";
import type { Block } from "../../src/server/services/profileOptions";
import { api, type RosterEntry } from "./api";
import { Badge, Card, cx, Drawer, Empty, inputClass, Notice, SkeletonRows } from "./components";
import { Banner, Effects, Framed, imageUrl } from "./decor";
import { ScoutBadge, useCertified } from "./ScoutCamp";
import { Rank, RoleChip } from "./shared";
import { TEAM_INFO, teamNames } from "./teamInfo";

const isLeader = (p: RosterEntry) => p.rankTier === "general" || p.rankTier === "field";

function Portrait({ p, className }: { p: RosterEntry; className: string }) {
  const base = cx("shrink-0 rounded-full object-cover", className);
  return p.avatarUrl ? (
    <img className={base} src={p.avatarUrl} alt="" loading="lazy" />
  ) : (
    <span className={cx(base, "grid place-items-center bg-gradient-to-br from-olive/40 to-raised font-semibold")}>{p.name.slice(0, 1)}</span>
  );
}

function Leader({ p, onOpen }: { p: RosterEntry; onOpen: () => void }) {
  const general = p.rankTier === "general";
  const Icon = general ? Crown : Star;
  return (
    <button
      type="button"
      onClick={onOpen}
      className={cx(
        "group relative flex flex-col items-center gap-2 overflow-hidden rounded-2xl border p-5 text-center transition hover:-translate-y-0.5",
        general
          ? "border-gold/60 bg-gradient-to-b from-gold/20 to-panel shadow-[0_16px_50px_-20px_rgba(212,175,55,0.65)]"
          : "border-gold/30 bg-gradient-to-b from-gold/10 to-panel shadow-glow",
      )}
    >
      <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-transparent via-gold to-transparent" aria-hidden />
      <Icon className="size-5 text-gold" aria-hidden />
      <Portrait p={p} className="size-20 text-2xl ring-2 ring-gold/70" />
      <span className="max-w-full truncate font-semibold">{p.name}</span>
      <Rank name={p.rank} />
      <span className="max-w-full truncate font-mono text-xs text-mute">{p.robloxName ? `@${p.robloxName}` : "ยังไม่เชื่อม Roblox"}</span>
    </button>
  );
}

/** โปรไฟล์ตามที่เจ้าของตกแต่งไว้ (ประวัติเป็นของส่วนตัว ไม่แสดงให้คนอื่น) */
function ProfileView({ p, certified }: { p: RosterEntry; certified: boolean }) {
  const url = (kind: "banner" | "cover" | "background") => (p.images[kind] ? imageUrl(p.id, kind, p.images[kind]) : undefined);
  const unlocked = teamNames().filter((t) => p.unlockedTeams.includes(t));

  const blocks: Record<Block, ReactNode> = {
    history: null,
    cover: url("cover") && (
      <Card className="overflow-hidden">
        <Banner src={url("cover")} className="max-h-48" />
      </Card>
    ),
    roblox: (
      <Card className="space-y-2 p-4 text-sm">
        {p.robloxName ? (
          <>
            <a className="flex items-center gap-2 text-emerald-tac underline underline-offset-4" href={`https://www.roblox.com/users/${p.robloxId}/profile`} target="_blank" rel="noreferrer">
              <Gamepad2 className="size-4" aria-hidden />@{p.robloxName}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>
            <Badge tone={p.trainingDone ? "ok" : "neutral"} icon={GraduationCap}>
              {p.trainingDone ? "ฝึกจบแล้ว" : "ยังไม่พบว่าฝึกจบ"}
            </Badge>
          </>
        ) : (
          <span className="text-mute">ยังไม่เชื่อมบัญชี Roblox</span>
        )}
      </Card>
    ),
    teams: (
      <section>
        <h4 className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <Shield className="size-4 text-olive" aria-hidden />
          สังกัดที่ปลดล็อก ({unlocked.length}/{teamNames().length})
        </h4>
        <ul className="space-y-1.5">
          {unlocked.map((t) => (
            <li key={t} className="flex items-center gap-2 rounded-lg border border-white/10 bg-panel/80 px-3 py-2 text-sm" style={{ borderLeft: `3px solid ${TEAM_INFO[t]?.color}` }}>
              <LockOpen className="size-4 text-emerald-tac" aria-hidden />
              {t}
            </li>
          ))}
        </ul>
        {!unlocked.length && <p className="text-sm text-mute">ยังไม่มีสังกัดที่ปลดล็อก</p>}
      </section>
    ),
  };

  return (
    <div className="relative isolate min-h-full">
      {url("background") && (
        <div className="absolute inset-0 -z-10" aria-hidden>
          <img src={url("background")} alt="" className="size-full object-cover opacity-30" />
        </div>
      )}
      <div className="relative">
        <Banner src={url("banner")} className="h-32" />
        <Effects effect={p.effect} />
      </div>
      <div className="relative -mt-14 space-y-5 p-5">
        <div className="flex flex-col items-center gap-2 text-center">
          <Framed frame={p.frame}>
            <Portrait p={p} className={cx("size-24 text-3xl", p.frame === "none" && (isLeader(p) ? "ring-2 ring-gold/70" : "ring-2 ring-white/20"))} />
          </Framed>
          <h3 className="break-all text-xl font-bold">{p.name}</h3>
          <Rank name={p.rank} />
          {certified && <ScoutBadge />}
          {p.primaryTeam && <Badge tone="ok" icon={Shield}>สังกัดหลัก: {p.primaryTeam}</Badge>}
          {p.student && <Badge tone="warn" icon={GraduationCap}>นักเรียนเตรียมฝึก {p.student}</Badge>}
          <div className="flex flex-wrap justify-center gap-1.5">
            {p.roles.map((role) => (
              <RoleChip key={`${role.id}:${role.teamScope}`} role={role} />
            ))}
          </div>
        </div>
        {p.layout.map((block) => (
          <Fragment key={block}>{blocks[block]}</Fragment>
        ))}
      </div>
    </div>
  );
}

export function Roster() {
  const [people, setPeople] = useState<RosterEntry[] | null>(null);
  const [search, setSearch] = useState("");
  const [team, setTeam] = useState("");
  const [selected, setSelected] = useState<RosterEntry | null>(null);
  const [error, setError] = useState("");
  const { ids: certified } = useCertified();

  useEffect(() => {
    api<{ roster: RosterEntry[] }>("/api/roster").then((r) => setPeople(r.roster), (e) => setError(e.message));
  }, []);

  const q = search.trim().toLowerCase();
  const shown = people?.filter(
    (p) => (!team || p.unlockedTeams.includes(team)) && (!q || [p.name, p.robloxName, p.rank].some((v) => v?.toLowerCase().includes(q))),
  );
  // รายการมาเรียงยศสูงไปต่ำจากเซิร์ฟเวอร์แล้ว
  const leaders = shown?.filter(isLeader) ?? [];
  const rest = shown?.filter((p) => !isLeader(p)) ?? [];

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <label className="relative basis-full sm:min-w-52 sm:flex-1 sm:basis-0">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-mute" aria-hidden />
          <input type="search" className={cx(inputClass, "pl-9")} aria-label="ค้นหากำลังพล" placeholder="ค้นหาชื่อสมาชิก, Roblox หรือยศ" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <select className={cx(inputClass, "!w-auto")} aria-label="กรองตามสังกัดที่ปลดล็อก" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">ทุกสังกัด</option>
          {teamNames().map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="mt-4 space-y-5">
        {!shown ? (
          !error && <SkeletonRows />
        ) : !shown.length ? (
          <Empty>ไม่พบกำลังพล</Empty>
        ) : (
          <>
            {leaders.length > 0 && (
              <section>
                <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold text-gold">
                  <Crown className="size-5" aria-hidden />
                  ผู้บังคับบัญชาระดับสูง
                </h2>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  {leaders.map((p) => (
                    <Leader key={p.id} p={p} onOpen={() => setSelected(p)} />
                  ))}
                </div>
              </section>
            )}
            {rest.length > 0 && (
              <section>
                <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold">
                  <Medal className="size-5 text-olive" aria-hidden />
                  กำลังพล
                </h2>
                <Card className="overflow-hidden">
                  <ul className="divide-y divide-white/5">
                    {rest.map((p) => (
                      <li key={p.id}>
                        <button type="button" onClick={() => setSelected(p)} className="grid w-full grid-cols-[auto_1fr_auto] items-center gap-x-3 px-4 py-3 text-left transition hover:bg-white/[0.04] sm:flex">
                          <Portrait p={p} className="size-10 ring-1 ring-white/15" />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1 text-sm font-medium">
                              <span className="truncate">{p.name}</span>
                              {certified.has(p.id) && <BadgeCheck className="size-4 shrink-0 text-emerald-tac" aria-label="ผ่านการอบรมค่ายลูกเสือ" />}
                            </span>
                            <span className="block truncate font-mono text-xs text-mute">{p.robloxName ? `@${p.robloxName}` : "ยังไม่เชื่อม Roblox"}</span>
                          </span>
                          <span className="min-w-0 max-sm:col-start-2 max-sm:row-start-2"><Rank name={p.rank} /></span>
                          <ChevronRight className="size-4 text-mute max-sm:col-start-3 max-sm:row-span-2 max-sm:row-start-1" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                </Card>
              </section>
            )}
          </>
        )}
        <p className="text-xs text-mute">
          {people ? `กำลังพลที่ใช้งานอยู่ ${people.length} นาย · ` : ""}สังกัดที่แสดงเป็นข้อมูลล่าสุดที่เว็บทราบ
        </p>
      </div>

      {selected && (
        <Drawer title="ประวัติกำลังพล" onClose={() => setSelected(null)}>
          <ProfileView p={selected} certified={certified.has(selected.id)} />
        </Drawer>
      )}
    </>
  );
}
