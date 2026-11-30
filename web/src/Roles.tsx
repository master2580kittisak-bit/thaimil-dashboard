import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type Me, type Role } from "./api";
import { Chip } from "./ui";

interface Permission { key: string; label: string; category: string }
interface Draft { id: number | null; key: string | null; name: string; level: number; color: string; permissions: string[] }

export function Roles({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");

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

  async function act(action: () => Promise<unknown>) {
    setError("");
    try {
      await action();
      setDraft(null);
      await load();
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const { id, key: _key, ...body } = draft;
    act(() => api(id === null ? "/api/roles" : `/api/roles/${id}`, id === null ? "POST" : "PUT", body));
  }

  return (
    <section>
      <h2>บทบาทและสิทธิ์</h2>
      <button onClick={() => setDraft({ id: null, key: null, name: "", level: 100, color: "#7f9cc0", permissions: ["page.profile"] })}>
        + สร้างบทบาทใหม่
      </button>
      {error && <p className="error" role="alert">{error}</p>}

      {draft && (
        <form className="card" onSubmit={save}>
          <h3>{draft.id === null ? "บทบาทใหม่" : `แก้ไข: ${draft.name}`}</h3>
          <label className="field">
            ชื่อบทบาท
            <input type="text" required maxLength={40} disabled={!!draft.key} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
          </label>
          <label className="field">
            ลำดับ (0-999 ยิ่งมากยิ่งสูง จัดการได้เฉพาะคนที่ลำดับต่ำกว่า)
            <input type="number" required min={0} max={999} disabled={!!draft.key} value={draft.level} onChange={(e) => setDraft({ ...draft, level: Number(e.target.value) })} />
          </label>
          <label className="field">
            สี
            <input type="color" value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
          </label>
          {["หน้า", "คำสั่ง"].map((category) => (
            <fieldset key={category}>
              <legend>{category}</legend>
              <div className="checks">
                {permissions.filter((p) => p.category === category).map((p) => (
                  <label key={p.key}>
                    <input
                      type="checkbox"
                      disabled={!held(p.key)}
                      checked={draft.permissions.includes(p.key)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          permissions: e.target.checked ? [...draft.permissions, p.key] : draft.permissions.filter((x) => x !== p.key),
                        })
                      }
                    />{" "}
                    {p.label}
                  </label>
                ))}
              </div>
            </fieldset>
          ))}
          <div className="row">
            <button>บันทึก</button>
            <button type="button" onClick={() => setDraft(null)}>ยกเลิก</button>
          </div>
        </form>
      )}

      <ul className="list">
        {roles.map((r) => (
          <li key={r.id} className="card">
            <div className="row">
              <Chip role={r} /> <span className="muted">ลำดับ {r.level}</span>
              {editable(r) && (
                <button
                  onClick={() => setDraft({ id: r.id, key: r.key, name: r.name, level: r.level, color: r.color, permissions: r.permissions ?? [] })}
                >
                  แก้ไข
                </button>
              )}
              {editable(r) && !r.key && (
                <button
                  className="danger"
                  onClick={() => confirm(`ลบบทบาท "${r.name}"? สมาชิกที่มีบทบาทนี้จะถูกถอดออก`) && act(() => api(`/api/roles/${r.id}`, "DELETE"))}
                >
                  ลบ
                </button>
              )}
            </div>
            <div className="muted">{r.permissions?.map(label).join(" · ") || "ยังไม่มีสิทธิ์"}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
