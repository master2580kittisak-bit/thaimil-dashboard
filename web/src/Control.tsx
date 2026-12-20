import { Activity, Ban, BadgeCheck, KeyRound, Palette, Plus, Search, Send, Tag, Trash2, Users } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Modal, Notice, SectionTitle, SkeletonRows, Switch, useFeedback } from "./components";
import { time } from "./shared";
import { SystemCheck } from "./SystemCheck";

type Kind = "title" | "unit";
interface Def { id: string; text: string; bg?: { r: number; g: number; b: number }; fg?: { r: number; g: number; b: number }; iconId: string }
interface Catalog { titles: Def[]; units: Def[]; badges: string[]; perms: { titles: string[]; units: string[] }; limited: boolean; allowed: { titles: string[]; units: string[] } }
interface BanRow { userId: string; active: boolean; startTime?: string; duration?: string; displayReason?: string }
interface Player { user: { id: string; name: string; displayName: string }; titles: string[]; units: string[]; badges: string[]; ban: BanRow | null }

const KIND = { title: "Title", unit: "หน่วยงาน" } as const;
const hex = (c?: { r: number; g: number; b: number }) =>
  c ? "#" + [c.r, c.g, c.b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("") : "#333333";
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

const DefChip = ({ d }: { d: Def }) => (
  <span className="rounded-md px-2 py-0.5 text-xs font-semibold" style={{ background: hex(d.bg), color: hex(d.fg) }}>{d.text}</span>
);

export function Control() {
  const [tab, setTab] = useState<"player" | "defs" | "perms" | "exec" | "bans" | "check">("player");
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [player, setPlayer] = useState<Player | null>(null);
  const [members, setMembers] = useState<string[]>([]);
  const [bans, setBans] = useState<BanRow[] | null>(null);
  const [draft, setDraft] = useState<{ kind: Kind; id: string | null; text: string; bg: string; fg: string; iconId: string } | null>(null);
  const [perms, setPerms] = useState<Catalog["perms"]>({ titles: [], units: [] });
  const [grants, setGrants] = useState<Catalog["allowed"]>({ titles: [], units: [] });
  const [banForm, setBanForm] = useState({ username: "", days: "7", displayReason: "", privateReason: "", includeAlts: true });
  const { toast, confirm } = useFeedback();

  const loadCatalog = useCallback(async () => {
    const c = await api<Catalog>("/api/game/catalog");
    setCatalog(c);
    setPerms(c.perms);
    setGrants(c.allowed);
    setError("");
  }, []);
  useEffect(() => {
    loadCatalog().catch((e) => setError(e.message));
    api<{ members: { robloxName?: string | null }[] }>("/api/members").then(
      (r) => setMembers(r.members.flatMap((m) => (m.robloxName ? [m.robloxName] : []))),
      () => {},
    );
  }, [loadCatalog]);
  useEffect(() => {
    if (tab === "bans") api<{ bans: BanRow[] }>("/api/game/bans").then((r) => setBans(r.bans), (e) => setError(e.message));
  }, [tab]);

  async function look(username = name) {
    setBusy(true);
    try {
      setPlayer(await api<Player>(`/api/game/player?username=${encodeURIComponent(username.trim())}`));
    } catch (e) {
      toast((e as Error).message, "error");
      setPlayer(null);
    }
    setBusy(false);
  }

  async function command(question: string, body: object, after?: () => Promise<unknown>) {
    if ((await confirm({ title: "ส่งคำสั่งเข้าเกม", body: question })) === null) return;
    setBusy(true);
    try {
      const res = await api<{ ok: boolean; msg: string }>("/api/game/command", "POST", body);
      toast(res.msg || (res.ok ? "สำเร็จ" : "ไม่สำเร็จ"), res.ok ? "ok" : "error");
      if (res.ok) {
        setDraft(null);
        await after?.();
      }
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  }

  async function submitBan(e: FormEvent) {
    e.preventDefault();
    const days = banForm.days === "" ? null : Number(banForm.days);
    if ((await confirm({ title: "แบนผู้เล่น", body: `แบน ${banForm.username} ${days ? `${days} วัน` : "ถาวร"}?`, danger: true, confirmLabel: "แบน" })) === null) return;
    setBusy(true);
    try {
      await api("/api/game/bans", "POST", { ...banForm, days });
      toast("แบนแล้ว");
      setBanForm({ ...banForm, username: "", displayReason: "", privateReason: "" });
      setBans((await api<{ bans: BanRow[] }>("/api/game/bans")).bans);
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setBusy(false);
  }

  async function unban(b: BanRow) {
    if ((await confirm({ title: "ปลดแบน", body: `ปลดแบนผู้เล่น ${b.userId}?` })) === null) return;
    try {
      await api(`/api/game/bans/${b.userId}`, "DELETE");
      toast("ปลดแบนแล้ว");
      setBans((list) => list?.filter((x) => x.userId !== b.userId) ?? null);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  const defsOf = (kind: Kind) => (kind === "title" ? catalog!.titles : catalog!.units);
  /** บอร์ดบริหารใช้ได้เฉพาะรายการที่เจ้าของอนุญาต (เซิร์ฟเวอร์ตรวจซ้ำ) */
  const may = (kind: Kind, id: string) => !catalog!.limited || (kind === "title" ? catalog!.allowed.titles : catalog!.allowed.units).includes(id);

  async function saveGrants() {
    if ((await confirm({ title: "สิทธิ์บอร์ดบริหาร", body: "บันทึกรายการที่บอร์ดบริหารมอบ ถอด และแก้ได้?" })) === null) return;
    setBusy(true);
    try {
      await api("/api/game/exec-grants", "PUT", grants);
      toast("บันทึกแล้ว");
      await loadCatalog();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  }

  const holdings = (kind: Kind) => {
    const held = kind === "title" ? player!.titles : player!.units;
    const defs = defsOf(kind);
    return (
      <Card className="p-4">
        <h3 className="mb-2 font-semibold">{KIND[kind]}</h3>
        <div className="flex flex-wrap gap-1.5">
          {held.map((id) => (
            <span key={id} className="inline-flex items-center gap-1">
              {defs.find((d) => d.id === id) ? <DefChip d={defs.find((d) => d.id === id)!} /> : <Badge>{id}</Badge>}
              <Button variant="ghost" icon={Trash2} className="!p-1" aria-label={`ถอด ${id}`} disabled={busy || !may(kind, id)}
                onClick={() => command(`ถอด${KIND[kind]}นี้จาก ${player!.user.name}?`, { cmd: `${kind}.remove`, username: player!.user.name, id }, () => look(player!.user.name))} />
            </span>
          ))}
          {!held.length && <span className="text-sm text-mute">ไม่มี</span>}
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <select className={cx(inputClass, "min-w-40 flex-1")} aria-label={`มอบ${KIND[kind]}`} value="" disabled={busy}
            onChange={(e) => {
              const d = defs.find((x) => x.id === e.target.value);
              if (d) command(`มอบ${KIND[kind]} "${d.text}" ให้ ${player!.user.name}?`, { cmd: `${kind}.give`, username: player!.user.name, id: d.id }, () => look(player!.user.name));
            }}>
            <option value="">+ มอบ{KIND[kind]}</option>
            {defs.filter((d) => !held.includes(d.id) && may(kind, d.id)).map((d) => <option key={d.id} value={d.id}>{d.text}</option>)}
          </select>
          {held.length > 0 && !catalog!.limited && (
            <Button variant="danger" disabled={busy} onClick={() => command(`ถอด${KIND[kind]}ทั้งหมดจาก ${player!.user.name}?`, { cmd: `${kind}.removeAll`, username: player!.user.name }, () => look(player!.user.name))}>ถอดทั้งหมด</Button>
          )}
        </div>
      </Card>
    );
  };

  const tabs = [["player", "ผู้เล่น", Users], ["defs", "คลัง Title / หน่วยงาน", Tag], ["perms", "สิทธิ์ยศ 20+", KeyRound], ["exec", "สิทธิ์บอร์ดบริหาร", BadgeCheck], ["bans", "แบน", Ban], ["check", "ตรวจระบบ", Activity]] as const;

  return (
    <>
      <Notice>คำสั่งในหน้านี้มีผลกับเกมจริงทันที และบันทึก Log ทุกครั้ง ต้องมีเซิร์ฟเวอร์เกมเปิดอยู่ (ยกเว้นการแบน)</Notice>
      <div className="my-4 flex flex-wrap gap-2" role="tablist">
        {tabs.filter(([id]) => id !== "exec" || catalog?.limited === false).map(([id, label, icon]) => (
          <Button key={id} role="tab" aria-selected={tab === id} data-sound="nav" icon={icon} variant={tab === id ? "primary" : "secondary"} onClick={() => setTab(id)}>{label}</Button>
        ))}
      </div>
      {tab === "check" && <SystemCheck />}
      {tab !== "check" && error && <Notice tone="danger">{error}</Notice>}
      {tab === "check" ? null : !catalog ? !error && <SkeletonRows /> : (
        <>
          {tab === "player" && (
            <>
              <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); look(); }}>
                <input className={cx(inputClass, "min-w-52 flex-1")} list="linked-players" aria-label="Roblox Username" placeholder="Roblox Username" value={name} onChange={(e) => setName(e.target.value)} />
                <datalist id="linked-players">{members.map((m) => <option key={m} value={m} />)}</datalist>
                <Button type="submit" variant="primary" icon={Search} loading={busy} disabled={!name.trim()}>ค้นหา</Button>
              </form>
              {player && (
                <div className="mt-4 space-y-3">
                  <Card className="flex flex-wrap items-center gap-3 p-4">
                    <BadgeCheck className="size-7 text-emerald-tac" aria-hidden />
                    <div className="mr-auto"><div className="font-semibold">{player.user.displayName}</div><div className="font-mono text-xs text-mute">@{player.user.name} · {player.user.id}</div></div>
                    {player.ban?.active && <Badge tone="danger" icon={Ban}>ถูกแบนอยู่</Badge>}
                    <Button variant="danger" icon={Ban} onClick={() => { setBanForm({ ...banForm, username: player.user.name }); setTab("bans"); }}>แบน</Button>
                  </Card>
                  <div className="grid gap-3 lg:grid-cols-2">{holdings("title")}{holdings("unit")}</div>
                  <Card className="space-y-3 p-4">
                    <h3 className="font-semibold">Rainbow และตรา <span className="text-xs font-normal text-gold">ทำได้เฉพาะตอนผู้เล่นออนไลน์</span></h3>
                    {catalog.limited && <p className="text-xs text-mute">เรนโบว์จัดการได้เฉพาะเจ้าของ</p>}
                    <div className={cx("flex flex-wrap gap-2", catalog.limited && "hidden")}>
                      <Button icon={Palette} disabled={busy} onClick={() => command(`เปิด Rainbow ให้ ${player.user.name}?`, { cmd: "rainbow.give", username: player.user.name })}>เปิด Rainbow</Button>
                      <Button disabled={busy} onClick={() => command(`ปิด Rainbow ของ ${player.user.name}?`, { cmd: "rainbow.remove", username: player.user.name })}>ปิด Rainbow</Button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {player.badges.map((id) => (
                        <Button key={id} variant="secondary" icon={Trash2} disabled={busy} onClick={() => command(`ถอนตรา "${id}" จาก ${player.user.name}?`, { cmd: "badge.remove", username: player.user.name, id }, () => look(player.user.name))}>{id}</Button>
                      ))}
                    </div>
                    <select className={inputClass} aria-label="มอบตรา" value="" disabled={busy || !catalog.badges.length}
                      onChange={(e) => e.target.value && command(`มอบตรา "${e.target.value}" ให้ ${player.user.name}?`, { cmd: "badge.give", username: player.user.name, id: e.target.value }, () => look(player.user.name))}>
                      <option value="">{catalog.badges.length ? "+ มอบตรา" : "ยังไม่มีรายการตรา (ต้องมีเซิร์ฟเวอร์เกมรันสคริปต์ใหม่ก่อน)"}</option>
                      {catalog.badges.filter((b) => !player.badges.includes(b)).map((b) => <option key={b} value={b}>{b}</option>)}
                    </select>
                  </Card>
                </div>
              )}
            </>
          )}

          {tab === "defs" && (["title", "unit"] as const).map((kind) => (
            <section key={kind}>
              <SectionTitle icon={Tag} aside={<Button icon={Plus} onClick={() => setDraft({ kind, id: null, text: "", bg: "#1f2937", fg: "#ffffff", iconId: "" })}>สร้าง{KIND[kind]}</Button>}>{KIND[kind]}</SectionTitle>
              {!defsOf(kind).length ? <Empty>ยังไม่มีในคลัง</Empty> : (
                <Card className="divide-y divide-white/5">
                  {defsOf(kind).map((d) => (
                    <div key={d.id} className="flex items-center gap-3 px-4 py-2">
                      <DefChip d={d} />
                      <span className="mr-auto font-mono text-xs text-mute">{d.id}</span>
                      <Button disabled={!may(kind, d.id)} onClick={() => setDraft({ kind, id: d.id, text: d.text, bg: hex(d.bg), fg: hex(d.fg), iconId: d.iconId })}>แก้ไข</Button>
                      <Button variant="danger" icon={Trash2} aria-label={`ลบ ${d.text}`} disabled={busy || !may(kind, d.id)}
                        onClick={() => command(`ลบ${KIND[kind]} "${d.text}" ออกจากคลังและทุกคนที่ถืออยู่?`, { cmd: "def.delete", kind, id: d.id }, loadCatalog)} />
                    </div>
                  ))}
                </Card>
              )}
            </section>
          ))}

          {tab === "perms" && (
            <>
              <p className="mb-3 text-sm text-mute">เลือกสิ่งที่ผู้มียศในกลุ่ม 20 ขึ้นไปมอบ/ลบได้ผ่าน !g</p>
              <div className="grid gap-3 lg:grid-cols-2">
                {(["titles", "units"] as const).map((group) => (
                  <Card key={group} className="space-y-2 p-4">
                    <h3 className="font-semibold">{group === "titles" ? "Title" : "หน่วยงาน"}</h3>
                    {(group === "titles" ? catalog.titles : catalog.units).map((d) => (
                      <div key={d.id} className="flex items-center gap-3">
                        <Switch label={d.text} checked={perms[group].includes(d.id)} disabled={!may(group === "titles" ? "title" : "unit", d.id)}
                          onChange={(on) => setPerms({ ...perms, [group]: on ? [...perms[group], d.id] : perms[group].filter((x) => x !== d.id) })} />
                        <DefChip d={d} />
                      </div>
                    ))}
                  </Card>
                ))}
              </div>
              <div className="mt-3 flex justify-end">
                <Button variant="primary" icon={Send} loading={busy} onClick={() => command("บันทึกสิทธิ์ของยศ 20+?", { cmd: "perms.set", ...perms }, loadCatalog)}>บันทึกสิทธิ์</Button>
              </div>
            </>
          )}

          {tab === "exec" && !catalog.limited && (
            <>
              <p className="mb-3 text-sm text-mute">เปิดเฉพาะรายการที่ให้บอร์ดบริหารมอบ ถอด และแก้ได้ รายการที่ปิดอยู่บอร์ดแตะไม่ได้ และเรนโบว์เป็นของเจ้าของเสมอ</p>
              <div className="grid gap-3 lg:grid-cols-2">
                {(["titles", "units"] as const).map((group) => (
                  <Card key={group} className="space-y-2 p-4">
                    <h3 className="font-semibold">{group === "titles" ? "Title" : "หน่วยงาน"}</h3>
                    {(group === "titles" ? catalog.titles : catalog.units).map((d) => (
                      <div key={d.id} className="flex items-center gap-3">
                        <Switch label={d.text} checked={grants[group].includes(d.id)}
                          onChange={(on) => setGrants({ ...grants, [group]: on ? [...grants[group], d.id] : grants[group].filter((x) => x !== d.id) })} />
                        <DefChip d={d} />
                      </div>
                    ))}
                    {!(group === "titles" ? catalog.titles : catalog.units).length && <p className="text-sm text-mute">ยังไม่มีในคลัง</p>}
                  </Card>
                ))}
              </div>
              <div className="mt-3 flex justify-end">
                <Button variant="primary" icon={Send} loading={busy} onClick={saveGrants}>บันทึก</Button>
              </div>
            </>
          )}

          {tab === "bans" && (
            <>
              <Card className="p-4">
                <form className="space-y-3" onSubmit={submitBan}>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="text-sm">Roblox Username
                      <input className={cx(inputClass, "mt-1")} required list="linked-players" value={banForm.username} onChange={(e) => setBanForm({ ...banForm, username: e.target.value })} />
                    </label>
                    <label className="text-sm">จำนวนวัน (เว้นว่าง = ถาวร)
                      <input type="number" min={1} max={3650} className={cx(inputClass, "mt-1")} value={banForm.days} onChange={(e) => setBanForm({ ...banForm, days: e.target.value })} />
                    </label>
                  </div>
                  <label className="block text-sm">เหตุผลที่ผู้เล่นเห็น
                    <input className={cx(inputClass, "mt-1")} required maxLength={400} value={banForm.displayReason} onChange={(e) => setBanForm({ ...banForm, displayReason: e.target.value })} />
                  </label>
                  <label className="block text-sm">บันทึกภายใน (ผู้เล่นไม่เห็น)
                    <input className={cx(inputClass, "mt-1")} maxLength={1000} value={banForm.privateReason} onChange={(e) => setBanForm({ ...banForm, privateReason: e.target.value })} />
                  </label>
                  <div className="flex flex-wrap items-center gap-3 text-sm">
                    <Switch label="ครอบคลุมบัญชีสำรอง" checked={banForm.includeAlts} onChange={(includeAlts) => setBanForm({ ...banForm, includeAlts })} />
                    ครอบคลุมบัญชีสำรองที่ Roblox ตรวจพบ
                    <Button type="submit" variant="danger" icon={Ban} loading={busy} className="ml-auto">แบน</Button>
                  </div>
                </form>
              </Card>
              <SectionTitle icon={Ban}>กำลังถูกแบน</SectionTitle>
              {!bans ? !error && <SkeletonRows rows={3} /> : !bans.length ? <Empty>ไม่มีใครถูกแบน</Empty> : (
                <Card className="divide-y divide-white/5">
                  {bans.map((b) => (
                    <div key={b.userId} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <a className="font-mono text-sm text-emerald-tac underline" href={`https://www.roblox.com/users/${b.userId}/profile`} target="_blank" rel="noreferrer">{b.userId}</a>
                      <span className="mr-auto text-sm text-mute">{b.displayReason}</span>
                      <span className="text-xs text-mute">{b.startTime ? time(b.startTime) : ""} · {b.duration ? `${Math.round(parseInt(b.duration) / 86400)} วัน` : "ถาวร"}</span>
                      <Button onClick={() => unban(b)}>ปลดแบน</Button>
                    </div>
                  ))}
                </Card>
              )}
            </>
          )}
        </>
      )}

      {draft && (
        <Modal title={`${draft.id ? "แก้ไข" : "สร้าง"}${KIND[draft.kind]}`} onClose={() => setDraft(null)}>
          <form className="space-y-3" onSubmit={(e) => {
            e.preventDefault();
            command(`บันทึก "${draft.text}" ลงคลังในเกม?`, { cmd: "def.save", kind: draft.kind, id: draft.id, text: draft.text, bg: rgb(draft.bg), fg: rgb(draft.fg), iconId: draft.iconId }, loadCatalog);
          }}>
            <label className="block text-sm">ข้อความ
              <input className={cx(inputClass, "mt-1")} required maxLength={40} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
            </label>
            <div className="flex flex-wrap gap-4">
              <label className="text-sm">สีพื้น<input type="color" className="mt-1 block h-9 w-16" value={draft.bg} onChange={(e) => setDraft({ ...draft, bg: e.target.value })} /></label>
              <label className="text-sm">สีตัวอักษร<input type="color" className="mt-1 block h-9 w-16" value={draft.fg} onChange={(e) => setDraft({ ...draft, fg: e.target.value })} /></label>
              <label className="min-w-0 flex-1 basis-48 text-sm">Image ID ไอคอน<input className={cx(inputClass, "mt-1")} pattern="\d{0,19}" value={draft.iconId} onChange={(e) => setDraft({ ...draft, iconId: e.target.value })} /></label>
            </div>
            <p className="text-xs text-mute">ข้อความจะผ่านตัวกรองของ Roblox ในเกมก่อนบันทึก</p>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDraft(null)}>ยกเลิก</Button>
              <Button type="submit" variant="primary" icon={Send} loading={busy}>ส่งเข้าเกม</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
