import { ArrowLeft, Crown, ImagePlus, Lock, LockOpen, Medal, Megaphone, Search, Shield, Trash2, UserMinus, UserPlus, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { TEAMS } from "../../src/server/services/teams";
import { api, type Me } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Modal, Notice, SectionTitle, Skeleton, SkeletonRows, useFeedback } from "./components";
import { News } from "./News";
import { Rank } from "./shared";
import { TEAM_INFO } from "./teamInfo";

interface Person { id: number; name: string; avatarUrl: string | null; rank: string | null; rankOrder: number; robloxName: string | null }
type Leader = Person | null;
interface ListData { commander: Leader; regiments: { team: string; members: number; chief: Leader; emblem: number | null }[] }
interface Member extends Person { unlocked: boolean; linked: boolean; canUnlock: boolean; canLock: boolean; canRemove: boolean }
interface Detail {
  commander: Leader;
  chief: Leader;
  emblem: number | null;
  members: Member[];
  can: { announce: boolean; assign: boolean; emblem: boolean };
}

const color = (team: string) => TEAM_INFO[team]?.color ?? "#7fae63";
const emblemUrl = (team: string, version: number) => `/api/regiments/${encodeURIComponent(team)}/emblem?v=${version}`;

function Emblem({ team, version, className }: { team: string; version: number | null; className: string }) {
  return version ? (
    <img src={emblemUrl(team, version)} alt={`ตรา${team}`} className={cx("shrink-0 object-contain", className)} />
  ) : (
    // ยังไม่อัปโหลดตรา: โล่สีประจำกรมพร้อมอักษรย่อ
    <span
      className={cx("grid shrink-0 place-items-center rounded-2xl border-2 font-mono font-bold", className)}
      style={{ borderColor: color(team), background: `${color(team)}26`, color: color(team) }}
      aria-hidden
    >
      {(TEAM_INFO[team]?.en ?? team).split(" ").map((w) => w[0]).join("").slice(0, 3)}
    </span>
  );
}

const Portrait = ({ p, className = "size-10" }: { p: Person; className?: string }) =>
  p.avatarUrl ? (
    <img src={p.avatarUrl} alt="" className={cx("shrink-0 rounded-full ring-1 ring-white/15", className)} />
  ) : (
    <span className={cx("grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-olive/40 to-raised font-semibold", className)}>{p.name.slice(0, 1)}</span>
  );

function Command({ title, person }: { title: string; person: Leader }) {
  return (
    <Card className={cx("flex items-center gap-4 p-4", person && "!border-gold/45 bg-gradient-to-br from-gold/10 to-transparent")}>
      {person ? <Portrait p={person} className="size-14 text-lg ring-2 !ring-gold/60" /> : <span className="grid size-14 place-items-center rounded-full border border-dashed border-white/15"><Crown className="size-5 text-mute" aria-hidden /></span>}
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-xs font-medium text-gold">
          <Crown className="size-3.5" aria-hidden />
          {title}
        </div>
        <div className="truncate font-semibold">{person?.name ?? "ว่าง"}</div>
        {person && <Rank name={person.rank} />}
      </div>
    </Card>
  );
}

function RegimentPage({ me, team, onBack }: { me: Me; team: string; onBack: () => void }) {
  const [data, setData] = useState<Detail | null>(null);
  const [candidates, setCandidates] = useState<(Person & { primaryTeam: string | null })[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, confirm } = useFeedback();
  const info = TEAM_INFO[team];
  const path = `/api/regiments/${encodeURIComponent(team)}`;

  const load = useCallback(async () => {
    setData(await api<Detail>(path));
    setError("");
  }, [path]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function act(done: string, action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      toast(done);
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load().catch((e) => setError(e.message));
    setBusy(false);
  }
  async function ask(title: string, body: string, done: string, action: () => Promise<unknown>, danger = false) {
    if ((await confirm({ title, body, danger })) !== null) await act(done, action);
  }

  function openAdd() {
    setAdding(true);
    setCandidates(null);
    setSearch("");
    api<{ candidates: (Person & { primaryTeam: string | null })[] }>(`${path}/candidates`).then(
      (r) => setCandidates(r.candidates),
      (e) => {
        toast(e.message, "error");
        setAdding(false);
      },
    );
  }

  function team_(m: Member, unlocked: boolean) {
    const verb = unlocked ? "ปลดล็อก" : "ล็อก";
    ask(
      `${verb}สังกัด`,
      `${verb} "${team}" ในแมพให้ ${m.name}?`,
      `${verb}แล้ว`,
      async () => {
        const res = await api<{ error: string | null }>(`/api/members/${m.id}/teams`, "POST", { team, unlocked });
        if (res.error) throw new Error(`บันทึกคำสั่งแล้ว แต่ยังส่งเข้าแมพไม่ได้ ระบบจะลองใหม่เอง: ${res.error}`);
      },
      !unlocked,
    );
  }

  function uploadEmblem(file: File | undefined) {
    if (!file) return;
    act("เปลี่ยนตรากรมแล้ว", async () => {
      const res = await fetch(`${path}/emblem`, { method: "PUT", headers: { "content-type": file.type }, body: file });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `อัปโหลดไม่สำเร็จ (${res.status})`);
    });
  }

  const q = search.trim().toLowerCase();

  return (
    <>
      <Button variant="ghost" icon={ArrowLeft} data-sound="nav" onClick={onBack}>กลับไปรายชื่อกรม</Button>
      <Card className="relative mt-2 overflow-hidden">
        <div className="h-2" style={{ background: color(team) }} />
        <div className="radar absolute inset-0" aria-hidden />
        <div className="relative flex flex-col items-center gap-5 p-6 text-center sm:flex-row sm:text-left">
          <Emblem team={team} version={data?.emblem ?? null} className="size-28 text-2xl" />
          <div className="min-w-0 flex-1">
            <h2 className="text-2xl font-bold">{team}</h2>
            <div className="font-mono text-xs uppercase tracking-wider" style={{ color: color(team) }}>{info?.en}</div>
            <p className="mt-2 text-sm text-mute">{info?.desc}</p>
            <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
              <Badge icon={Users}>กำลังพล {data?.members.length ?? "-"} นาย</Badge>
              {me.user.primaryTeam === team && <Badge tone="ok" icon={Shield}>กรมของคุณ</Badge>}
            </div>
          </div>
          {data?.can.emblem && (
            <div className="flex flex-col gap-2">
              <label className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3.5 py-2 text-sm hover:bg-white/10">
                <ImagePlus className="size-4" aria-hidden />
                เปลี่ยนตรา
                <input type="file" className="sr-only" data-emblem accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={(e) => { uploadEmblem(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
              {data.emblem && (
                <Button variant="danger" icon={Trash2} disabled={busy} onClick={() => ask("ลบตรากรม", `ลบตรา${team}?`, "ลบตราแล้ว", () => api(`${path}/emblem`, "DELETE"), true)}>ลบตรา</Button>
              )}
            </div>
          )}
        </div>
      </Card>
      {error && <Notice tone="danger">{error}</Notice>}

      {!data ? (
        !error && <div className="mt-4"><SkeletonRows /></div>
      ) : (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <Command title="ผู้บัญชาการสูงสุด" person={data.commander} />
            <Command title="เจ้ากรม" person={data.chief} />
          </div>

          <SectionTitle icon={Megaphone}>ประกาศประจำกรม</SectionTitle>
          <News me={me} categories={["news", "event"]} team={team} canManage={data.can.announce} />

          <SectionTitle icon={Medal} aside={data.can.assign && <Button variant="primary" icon={UserPlus} onClick={openAdd}>เพิ่มกำลังพล</Button>}>
            กำลังพลในกรม
          </SectionTitle>
          {!data.members.length ? (
            <Empty>ยังไม่มีกำลังพลที่กำหนดสังกัดหลักเป็นกรมนี้</Empty>
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-white/5">
                {data.members.map((m) => (
                  <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <Portrait p={m} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{m.name}</div>
                      <div className="truncate font-mono text-xs text-mute">{m.robloxName ? `@${m.robloxName}` : "ยังไม่เชื่อม Roblox"}</div>
                    </div>
                    <Rank name={m.rank} />
                    <Badge tone={m.unlocked ? "ok" : "warn"} icon={m.unlocked ? LockOpen : Lock}>{m.unlocked ? "ปลดล็อกแล้ว" : "ยังล็อกในเกม"}</Badge>
                    {m.linked && !m.unlocked && m.canUnlock && <Button icon={LockOpen} disabled={busy} onClick={() => team_(m, true)}>ปลดล็อก</Button>}
                    {m.linked && m.unlocked && m.canLock && <Button variant="danger" icon={Lock} disabled={busy} onClick={() => team_(m, false)}>ล็อก</Button>}
                    {m.canRemove && (
                      <Button variant="ghost" icon={UserMinus} aria-label={`นำ ${m.name} ออกจากกรม`} title="นำออกจากกรม" disabled={busy}
                        onClick={() => ask("นำออกจากกรม", `นำ ${m.name} ออกจาก ${team}? การปลดล็อกในเกมไม่เปลี่ยน`, "นำออกแล้ว", () => api(`/api/members/${m.id}/regiment`, "PUT", { team: null }), true)} />
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}

      {adding && (
        <Modal title="เพิ่มกำลังพลเข้ากรม" onClose={() => setAdding(false)}>
          <input type="search" className={inputClass} aria-label="ค้นหาคนที่จะเพิ่ม" placeholder="ค้นหาชื่อหรือยศ" value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="mt-3 max-h-80 overflow-y-auto">
            {!candidates ? (
              <SkeletonRows rows={3} />
            ) : (
              <ul className="divide-y divide-white/5">
                {candidates.filter((c) => !q || `${c.name} ${c.rank} ${c.robloxName}`.toLowerCase().includes(q)).map((c) => (
                  <li key={c.id} className="flex items-center gap-3 py-2">
                    <Portrait p={c} className="size-8 text-sm" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{c.name}</div>
                      <div className="truncate text-xs text-mute">{c.rank}{c.primaryTeam ? ` · ปัจจุบัน ${c.primaryTeam}` : ""}</div>
                    </div>
                    <Button icon={UserPlus} aria-label={`เพิ่ม ${c.name}`} disabled={busy}
                      onClick={async () => {
                        await act(`เพิ่ม ${c.name} แล้ว`, () => api(`/api/members/${c.id}/regiment`, "PUT", { team }));
                        setCandidates((list) => list?.filter((x) => x.id !== c.id) ?? null);
                      }}>เพิ่ม</Button>
                  </li>
                ))}
              </ul>
            )}
            {candidates?.length === 0 && <p className="py-4 text-center text-sm text-mute">ไม่มีคนที่เพิ่มได้</p>}
          </div>
        </Modal>
      )}
    </>
  );
}

export function Regiments({ me }: { me: Me }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [data, setData] = useState<ListData | null>(null);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!selected) api<ListData>("/api/regiments").then(setData, (e) => setError(e.message));
  }, [selected]);

  if (selected) return <RegimentPage me={me} team={selected} onBack={() => setSelected(null)} />;

  const shown = TEAMS.filter((t) => `${t} ${TEAM_INFO[t]?.en}`.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <>
      <label className="relative block">
        <Search className="pointer-events-none absolute left-3 top-2.5 size-4 text-mute" aria-hidden />
        <input type="search" className={cx(inputClass, "pl-9")} aria-label="ค้นหากรม" placeholder="ค้นหากรม" value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="mt-4">{data ? <Command title="ผู้บัญชาการสูงสุด" person={data.commander} /> : !error && <Skeleton className="h-24" />}</div>
      <ul className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((team) => {
          const r = data?.regiments.find((x) => x.team === team);
          return (
            <li key={team}>
              <button type="button" data-sound="nav" onClick={() => setSelected(team)} className="h-full w-full overflow-hidden rounded-2xl border border-white/10 bg-panel/90 text-left shadow-glow transition hover:-translate-y-0.5 hover:border-white/25">
                <span className="block h-1.5" style={{ background: color(team) }} />
                <span className="flex gap-4 p-4">
                  <Emblem team={team} version={r?.emblem ?? null} className="size-16 text-base" />
                  <span className="min-w-0">
                    <span className="block font-semibold leading-snug">{team}</span>
                    <span className="mt-1 block text-xs text-mute">กำลังพล {r?.members ?? "-"} นาย</span>
                    <span className="block truncate text-xs text-mute">เจ้ากรม: {r?.chief?.name ?? "ว่าง"}</span>
                    {me.user.primaryTeam === team && <Badge tone="ok">กรมของคุณ</Badge>}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
