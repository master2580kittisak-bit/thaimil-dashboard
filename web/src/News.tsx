import { CalendarDays, Megaphone, Pencil, Pin, Plus, Save, Search, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type Announcement, type Me } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Modal, Notice, SkeletonRows, Switch, useFeedback } from "./components";
import { time } from "./shared";

export const CATEGORY_LABELS = { news: "ข่าวสาร", event: "กิจกรรม", knowledge: "สาระ" } as const;

interface Draft { id: number | null; title: string; body: string; category: Announcement["category"]; pinned: boolean; eventAt: string }

/** ค่า datetime-local ใช้เวลาท้องถิ่นของเครื่อง */
const toLocalInput = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};

/** ใช้ทั้งหน้าประกาศ (ข่าว/กิจกรรม) และแท็บสาระในศูนย์ข้อมูล */
export function News({
  me,
  categories,
  team = null,
  canManage,
}: {
  me: Me;
  categories: Announcement["category"][];
  /** ระบุ = ประกาศประจำกรมนั้น */
  team?: string | null;
  canManage?: boolean;
}) {
  const [items, setItems] = useState<Announcement[] | null>(null);
  const [filter, setFilter] = useState("");
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { toast, confirm } = useFeedback();
  const manage = canManage ?? me.permissions.includes("announcement.manage");

  const load = useCallback(async () => {
    const query = team ? `?team=${encodeURIComponent(team)}` : "";
    setItems((await api<{ announcements: Announcement[] }>(`/api/announcements${query}`)).announcements);
    setError("");
  }, [team]);
  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [load]);

  async function act(done: string, action: () => Promise<unknown>) {
    setBusy(true);
    try {
      await action();
      toast(done);
      setDraft(null);
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  }

  const body = (d: Draft) => ({
    title: d.title,
    body: d.body,
    category: d.category,
    pinned: d.pinned,
    eventAt: d.category === "event" && d.eventAt ? new Date(d.eventAt).toISOString() : null,
    team,
  });
  const toDraft = (a: Announcement): Draft => ({ ...a, eventAt: toLocalInput(a.eventAt) });

  function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    act("บันทึกประกาศแล้ว", () =>
      api(draft.id === null ? "/api/announcements" : `/api/announcements/${draft.id}`, draft.id === null ? "POST" : "PUT", body(draft)),
    );
  }

  async function remove(a: Announcement) {
    if ((await confirm({ title: "ลบประกาศ", body: `ลบ "${a.title}"? ลบแล้วกู้คืนไม่ได้`, danger: true, confirmLabel: "ลบ" })) !== null)
      act("ลบประกาศแล้ว", () => api(`/api/announcements/${a.id}`, "DELETE"));
  }

  const q = search.trim().toLowerCase();
  const shown = items?.filter(
    (a) => categories.includes(a.category) && (!filter || a.category === filter) && (!q || `${a.title} ${a.body}`.toLowerCase().includes(q)),
  );

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <label className="relative basis-full sm:min-w-52 sm:flex-1 sm:basis-0">
          <Search className="pointer-events-none absolute left-3 top-3.5 size-4 text-mute" aria-hidden />
          <input type="search" className={cx(inputClass, "pl-9")} aria-label="ค้นหาประกาศ" placeholder="ค้นหาหัวข้อหรือเนื้อหา" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        {categories.length > 1 && (
          <select className={cx(inputClass, "!w-auto")} aria-label="กรองตามประเภท" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">ทุกประเภท</option>
            {categories.map((c) => (
              <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
            ))}
          </select>
        )}
        {manage && (
          <Button variant="primary" icon={Plus} onClick={() => setDraft({ id: null, title: "", body: "", category: categories[0]!, pinned: false, eventAt: "" })}>
            โพสต์ใหม่
          </Button>
        )}
      </div>
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="mt-4 space-y-3">
        {!shown ? (
          !error && <SkeletonRows rows={3} />
        ) : !shown.length ? (
          <Empty>ยังไม่มีประกาศ</Empty>
        ) : (
          shown.map((a) => (
            <Card key={a.id} className={cx("p-5", a.pinned && "!border-gold/45 bg-gradient-to-br from-gold/[0.08] to-transparent")}>
              <div className="flex flex-wrap items-center gap-2">
                {a.pinned && <Badge tone="warn" icon={Pin}>ปักหมุด</Badge>}
                <Badge tone={a.category === "event" ? "ok" : "neutral"} icon={a.category === "event" ? CalendarDays : Megaphone}>
                  {CATEGORY_LABELS[a.category]}
                </Badge>
                <span className="ml-auto font-mono text-xs text-mute">{time(a.createdAt)}</span>
                {manage && (
                  <div className="flex max-sm:w-full max-sm:justify-end">
                    <Button variant="ghost" icon={Pin} aria-label={a.pinned ? "เลิกปักหมุด" : "ปักหมุด"} title={a.pinned ? "เลิกปักหมุด" : "ปักหมุด"} disabled={busy}
                      onClick={() => act(a.pinned ? "เลิกปักหมุดแล้ว" : "ปักหมุดแล้ว", () => api(`/api/announcements/${a.id}`, "PUT", body({ ...toDraft(a), pinned: !a.pinned })))} />
                    <Button variant="ghost" icon={Pencil} aria-label={`แก้ไข ${a.title}`} onClick={() => setDraft(toDraft(a))} />
                    <Button variant="ghost" icon={Trash2} aria-label={`ลบ ${a.title}`} className="hover:!text-danger" onClick={() => remove(a)} />
                  </div>
                )}
              </div>
              <h3 className="mt-3 break-words text-lg font-semibold">{a.title}</h3>
              {a.eventAt && (
                <p className="mt-1 flex items-center gap-2 text-sm text-emerald-tac">
                  <CalendarDays className="size-4" aria-hidden />
                  นัดหมาย {time(a.eventAt)}
                </p>
              )}
              {/* ข้อความล้วน: React กัน HTML ให้ */}
              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-ink/85">{a.body}</p>
              <p className="mt-3 text-xs text-mute">โดย {a.author ?? "ไม่ทราบ"}</p>
            </Card>
          ))
        )}
      </div>

      {draft && (
        <Modal wide title={draft.id === null ? "โพสต์ใหม่" : "แก้ไขประกาศ"} onClose={() => setDraft(null)}>
          <form className="space-y-4" onSubmit={save}>
            <label className="block text-sm">
              หัวข้อ
              <input className={cx(inputClass, "mt-1")} required maxLength={120} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </label>
            <label className="block text-sm">
              เนื้อหา
              <textarea className={cx(inputClass, "mt-1 min-h-40")} required maxLength={4000} value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                ประเภท
                <select className={cx(inputClass, "mt-1")} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as Draft["category"] })}>
                  {Object.entries(CATEGORY_LABELS).filter(([k]) => !team || k !== "knowledge").map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
              {draft.category === "event" && (
                <label className="block text-sm">
                  วันเวลานัดหมาย (ไม่บังคับ)
                  <input type="datetime-local" className={cx(inputClass, "mt-1")} value={draft.eventAt} onChange={(e) => setDraft({ ...draft, eventAt: e.target.value })} />
                </label>
              )}
            </div>
            <div className="flex items-center gap-3 text-sm">
              <Switch label="ปักหมุด" checked={draft.pinned} onChange={(pinned) => setDraft({ ...draft, pinned })} />
              ปักหมุดไว้บนสุด
            </div>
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
