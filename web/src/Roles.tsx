import { Crown, Pencil, Plus, Save, Search, Shield, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { canCreateUnit, UNIT_CREATE_LEVEL } from "../../src/server/services/levels";
import { isTeamRole } from "../../src/server/services/scoutOptions";
import { api, type Me, type Role } from "./api";
import { GroupPanel } from "./GroupRank";
import { Badge, Button, Card, cx, Empty, inputClass, Modal, Notice, SkeletonRows, Switch, useFeedback } from "./components";

interface Permission { key: string; label: string; category: string }
interface Draft { id: number | null; key: string | null; name: string; level: number; color: string; permissions: string[] }

export function Roles({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [roles, setRoles] = useState<Role[] | null>(null);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, confirm } = useFeedback();

  const load = useCallback(async () => {
    const [r, p] = await Promise.all([
      api<{ roles: Role[] }>("/api/roles"),
      api<{ permissions: Permission[] }>("/api/permissions"),
    ]);
    setRoles(r.roles);
    setPermissions(p.permissions);
  }, []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  // ตรวจจริงที่เซิร์ฟเวอร์ ตรงนี้แค่ซ่อน/ปิดปุ่ม
  const editable = (r: Role) => r.key !== "owner" && r.key !== "member" && r.level < me.level;
  const held = (p: string) => me.isOwner || me.permissions.includes(p);
  const label = (key: string) => permissions.find((p) => p.key === key)?.label ?? key;

  async function act(done: string, action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      toast(done);
      setDraft(null);
      await load();
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  }

  function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { id, key: _key, ...body } = draft;
    act("บันทึกบทบาทแล้ว", () => api(id === null ? "/api/roles" : `/api/roles/${id}`, id === null ? "POST" : "PUT", body));
  }

  async function remove(r: Role) {
    const ok = await confirm({ title: "ลบบทบาท", body: `ลบบทบาท "${r.name}"? สมาชิกที่มีบทบาทนี้จะถูกถอดออก`, danger: true, confirmLabel: "ลบ" });
    if (ok !== null) act("ลบบทบาทแล้ว", () => api(`/api/roles/${r.id}`, "DELETE"));
  }

  const shown = roles?.filter((r) => r.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <>
      <GroupPanel me={me} />
      <h2 className="mb-1 mt-8 text-lg font-semibold">บทบาทสิทธิ์บนเว็บ</h2>
      <p className="mb-3 text-sm text-mute">กำหนดว่าใครทำอะไรบนเว็บได้ แยกจากยศในกลุ่ม</p>
      <div className="flex flex-wrap gap-2">
        <label className="relative basis-full sm:min-w-52 sm:flex-1 sm:basis-0">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-mute" aria-hidden />
          <input type="search" className={cx(inputClass, "pl-9")} aria-label="ค้นหาบทบาท" placeholder="ค้นหาบทบาท" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <Button
          variant="primary"
          icon={Plus}
          onClick={() => setDraft({ id: null, key: null, name: "", level: 100, color: "#7f9cc0", permissions: ["page.profile"] })}
        >
          สร้างบทบาทใหม่
        </Button>
      </div>
      <p className="mt-2 text-xs text-mute">
        บทบาทให้สิทธิ์บนเว็บ (ยศทหารไม่ให้สิทธิ์) · ลำดับ {UNIT_CREATE_LEVEL} ขึ้นไปสร้างหน่วยงานใหม่ได้ · ดูตารางสรุปที่ ศูนย์ข้อมูล &gt; สิทธิ์ตามตำแหน่ง
      </p>
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="mt-4">
        {!shown ? (
          !error && <SkeletonRows rows={3} />
        ) : !shown.length ? (
          <Empty>ไม่พบบทบาท</Empty>
        ) : (
          <ul className="grid gap-3 md:grid-cols-2">
            {shown.map((r) => {
              const Icon = r.key === "owner" ? Crown : Shield;
              return (
                <li key={r.id}>
                  <Card className="flex h-full flex-col p-4">
                    <div className="flex items-center gap-3">
                      <span className="grid size-10 place-items-center rounded-xl border" style={{ borderColor: `${r.color}66`, background: `${r.color}1f` }}>
                        <Icon className="size-5" style={{ color: r.color }} aria-hidden />
                      </span>
                      <div className="mr-auto min-w-0">
                        <div className="truncate font-semibold">{r.name}</div>
                        <div className="font-mono text-xs text-mute">ลำดับ {r.level}</div>
                      </div>
                      {editable(r) && (
                        <Button
                          variant="ghost"
                          icon={Pencil}
                          aria-label={`แก้ไข ${r.name}`}
                          onClick={() => setDraft({ id: r.id, key: r.key, name: r.name, level: r.level, color: r.color, permissions: r.permissions ?? [] })}
                        />
                      )}
                      {editable(r) && !r.key && <Button variant="ghost" icon={Trash2} aria-label={`ลบ ${r.name}`} className="hover:!text-danger" onClick={() => remove(r)} />}
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {canCreateUnit({ isOwner: r.key === "owner", level: isTeamRole(r.key) ? 0 : r.level }) && <Badge tone="warn">สร้างหน่วยงานใหม่ได้</Badge>}
                      {r.permissions?.length ? r.permissions.map((p) => <Badge key={p}>{label(p)}</Badge>) : <span className="text-xs text-mute">ยังไม่มีสิทธิ์</span>}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {draft && (
        <Modal wide title={draft.id === null ? "บทบาทใหม่" : `แก้ไข: ${draft.name}`} onClose={() => setDraft(null)}>
          <form className="space-y-4" onSubmit={save}>
            <div className="grid gap-3 sm:grid-cols-[1fr_7rem_4rem]">
              <label className="text-sm">
                ชื่อบทบาท
                <input className={cx(inputClass, "mt-1")} required maxLength={40} disabled={!!draft.key} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label className="text-sm">
                ลำดับ
                <input type="number" className={cx(inputClass, "mt-1 font-mono")} required min={0} max={999} disabled={!!draft.key} value={draft.level} onChange={(e) => setDraft({ ...draft, level: Number(e.target.value) })} />
              </label>
              <label className="text-sm">
                สี
                <input type="color" className="mt-1 block h-9.5 w-full rounded-lg border border-white/10 bg-transparent" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
              </label>
            </div>
            <p className="text-xs text-mute">ลำดับ 0-999 ยิ่งมากยิ่งสูง จัดการได้เฉพาะคนที่ลำดับต่ำกว่า · {UNIT_CREATE_LEVEL} ขึ้นไปสร้างหน่วยงานใหม่ได้</p>
            {["หน้า", "คำสั่ง"].map((category) => (
              <fieldset key={category}>
                <legend className="mb-2 text-sm font-semibold">{category}</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {permissions.filter((p) => p.category === category).map((p) => (
                    <div key={p.key} className={cx("flex items-center gap-3 rounded-lg border border-white/10 px-3 py-2", !held(p.key) && "opacity-50")}>
                      <span className="flex-1 text-sm">{p.label}</span>
                      <Switch
                        label={p.label}
                        disabled={!held(p.key)}
                        checked={draft.permissions.includes(p.key)}
                        onChange={(on) =>
                          setDraft({ ...draft, permissions: on ? [...draft.permissions, p.key] : draft.permissions.filter((x) => x !== p.key) })
                        }
                      />
                    </div>
                  ))}
                </div>
              </fieldset>
            ))}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setDraft(null)}>ยกเลิก</Button>
              <Button type="submit" variant="primary" icon={Save} loading={busy}>บันทึก</Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
