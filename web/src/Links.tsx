/** การ์ดลิงก์บนหน้าหลัก และหน้าจัดการลิงก์ */
import { ArrowDown, ExternalLink, Eye, Globe, ImagePlus, Link2, MapPin, Pencil, Plus, Power, PowerOff, Save, Settings2, Trash2, Wrench } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { api, ApiError, type Me } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Modal, Notice, SectionTitle, SkeletonRows, useFeedback } from "./components";
import { linkPowerOf } from "./pages";
import { shrink } from "./upload";

interface SiteLink {
  id: number;
  title: string;
  description: string;
  /** null = ปิดอยู่และเราไม่ใช่ผู้ดูแล */
  url: string | null;
  closed: boolean;
  closedNote: string;
  image: number | null;
  author: string | null;
  canEdit: boolean;
}
interface LinkList { items: SiteLink[]; canAdd: boolean; max: number }

/** ชื่อตำแหน่งเดียวกันทุกข้อความ: เปลี่ยนที่แสดงแล้วแก้ที่นี่ที่เดียว */
const PLACE = "หน้าหลัก ใต้ภาพใหญ่ด้านบน";

const hostOf = (url: string | null) => {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};
const imageOf = (l: SiteLink) => (l.image ? `/api/links/${l.id}/image?v=${l.image}` : null);

type CardData = Pick<SiteLink, "title" | "description" | "url" | "closed" | "closedNote"> & { src: string | null };

/** wide = มีลิงก์เดียว แสดงเป็นแถบกว้าง */
function LinkCard({ link, wide }: { link: CardData; wide?: boolean }) {
  const { title, description, url, closed, closedNote, src } = link;
  const host = hostOf(url);
  const box = cx(
    "group relative flex h-full overflow-hidden rounded-2xl border bg-panel text-left",
    wide ? "flex-col sm:min-h-44 sm:flex-row" : "min-h-24 flex-row sm:flex-col",
    closed ? "border-white/10" : "border-gold/25 transition duration-200 hover:-translate-y-0.5 hover:border-gold/65 hover:bg-raised",
  );
  const body = (
    <>
      <span
        className={cx(
          "relative block shrink-0 overflow-hidden bg-gradient-to-br from-gold/25 via-raised to-sky-tac/15",
          wide ? "aspect-[2/1] sm:aspect-auto sm:w-[44%] sm:max-w-md" : "w-28 sm:aspect-[2/1] sm:w-full",
          closed && "opacity-45 grayscale",
        )}
      >
        {src ? (
          <img src={src} alt="" className="absolute inset-0 size-full object-cover transition duration-500 group-hover:scale-[1.03]" />
        ) : (
          <Globe className="absolute inset-0 m-auto size-10 text-gold/80" aria-hidden />
        )}
      </span>
      <span className={cx("flex min-w-0 flex-1 flex-col justify-center gap-1", wide ? "p-5 sm:p-6" : "p-3.5 sm:p-4")}>
        <span className={cx("break-words font-semibold leading-snug", wide ? "text-xl" : "text-base", closed && "text-mute")}>{title}</span>
        {description && <span className={cx("break-words text-sm text-mute", !wide && "line-clamp-2")}>{description}</span>}
        {closed ? (
          <span className="mt-1.5 flex items-start gap-1.5 text-sm text-amber-tac">
            <Wrench className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span className="min-w-0 break-words">ปิดปรับปรุงชั่วคราว{closedNote && `: ${closedNote}`}</span>
          </span>
        ) : (
          <span className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-gold">
            <ExternalLink className="size-4 shrink-0" aria-hidden />
            <span className="truncate">{host ? `ไปที่ ${host}` : "เปิดเว็บ"}</span>
          </span>
        )}
      </span>
    </>
  );
  return closed || !url ? (
    <div className={box}>{body}</div>
  ) : (
    <a href={url} target="_blank" rel="noreferrer" className={box}>{body}</a>
  );
}

/** ส่วนที่แสดงบนหน้าหลัก: ไม่มีลิงก์ก็ไม่กินที่ */
export function SiteLinks({ onManage }: { onManage: () => void }) {
  const [data, setData] = useState<LinkList | null>(null);
  useEffect(() => {
    api<LinkList>("/api/links").then(setData, () => {}); // โหลดไม่ได้: หน้าหลักส่วนอื่นยังใช้ได้ตามปกติ
  }, []);
  if (!data || (!data.items.length && !data.canAdd)) return null;
  const { items, canAdd } = data;
  if (!items.length)
    return (
      <button type="button" data-sound="nav" onClick={onManage} className="mt-4 flex min-h-14 w-full items-center gap-3 rounded-2xl border border-dashed border-white/20 px-4 py-3 text-left text-sm text-mute transition hover:border-gold/60 hover:text-ink">
        <Plus className="size-5 shrink-0 text-gold" aria-hidden />
        เพิ่มลิงก์เว็บตรงนี้ (ช่องนี้เห็นเฉพาะผู้ดูแลลิงก์)
      </button>
    );
  return (
    <section aria-label="เว็บแนะนำ">
      <SectionTitle icon={Globe} aside={canAdd && <Button variant="ghost" icon={Settings2} data-sound="nav" className="!text-xs" onClick={onManage}>จัดการลิงก์</Button>}>
        เว็บแนะนำ
      </SectionTitle>
      <div className={cx("grid gap-3", items.length > 1 && "sm:grid-cols-2", items.length > 2 && "lg:grid-cols-3")}>
        {items.map((l) => <LinkCard key={l.id} link={{ ...l, src: imageOf(l) }} wide={items.length === 1} />)}
      </div>
    </section>
  );
}

// ---------- หน้าจัดการ ----------
/** ภาพย่อของหน้าหลัก ชี้ตำแหน่งที่การ์ดจะขึ้น */
const PlaceMap = () => (
  <div className="flex items-center gap-4 rounded-2xl border border-gold/30 bg-gold/[0.06] p-4">
    <div className="w-24 shrink-0 space-y-1 rounded-lg border border-white/15 bg-obsidian p-1.5" aria-hidden>
      <div className="h-7 rounded bg-white/15" />
      <div className="grid h-5 place-items-center rounded bg-gold"><ArrowDown className="size-3 text-obsidian" /></div>
      <div className="grid grid-cols-3 gap-1"><div className="h-5 rounded bg-white/10" /><div className="h-5 rounded bg-white/10" /><div className="h-5 rounded bg-white/10" /></div>
    </div>
    <p className="min-w-0 text-sm">
      <span className="flex items-center gap-1.5 font-semibold text-gold"><MapPin className="size-4 shrink-0" aria-hidden />แสดงที่ {PLACE}</span>
      <span className="mt-0.5 block text-mute">แถบสีทองในภาพย่อ สมาชิกทุกคนเห็น กดแล้วเปิดเว็บในแท็บใหม่</span>
    </p>
  </div>
);

interface Draft {
  id: number | null;
  title: string;
  description: string;
  url: string;
  closed: boolean;
  closedNote: string;
  /** รูปที่แสดงในตัวอย่าง */
  src: string | null;
  /** รูปใหม่ที่ยังไม่ได้ส่ง */
  file: Blob | null;
  hadImage: boolean;
}
const blank: Draft = { id: null, title: "", description: "", url: "", closed: false, closedNote: "", src: null, file: null, hadImage: false };

const withHttps = (s: string) => {
  const t = s.trim();
  return !t || /^[a-z][a-z\d+.-]*:/i.test(t) ? t : `https://${t}`;
};

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("อ่านรูปไม่ได้ ลองรูปอื่น"));
    reader.readAsDataURL(blob);
  });

async function sendImage(id: number, body: Blob) {
  const res = await fetch(`/api/links/${id}/image`, { method: "PUT", headers: { "content-type": body.type }, body });
  if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? `อัปรูปไม่สำเร็จ (${res.status})`);
}

const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block text-sm">
    {label}
    {children}
    {hint && <span className="mt-1 block text-xs text-mute">{hint}</span>}
  </label>
);

export function LinksPage({ me, onHome }: { me: Me; onHome: () => void }) {
  const [data, setData] = useState<LinkList | null>(null);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [done, setDone] = useState<{ title: string; body: string; warn?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast, confirm } = useFeedback();
  const all = linkPowerOf(me) === "all";

  const load = useCallback(
    () =>
      api<LinkList>("/api/links").then(
        (r) => {
          setData(r);
          setError("");
        },
        (e) => setError(e.message),
      ),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  async function act(action: () => Promise<void>) {
    setBusy(true);
    try {
      await action();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    await load();
    setBusy(false);
  }

  async function pick(file: File | undefined) {
    if (!file) return;
    try {
      const small = await shrink(file);
      const src = await toDataUrl(small);
      setDraft((d) => d && { ...d, file: small, src });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }

  function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    const d = draft;
    const isNew = d.id === null;
    act(async () => {
      const body = { title: d.title, description: d.description, url: withHttps(d.url) };
      const id = d.id ?? (await api<{ id: number }>("/api/links", "POST", body)).id;
      if (!isNew) await api(`/api/links/${id}`, "PUT", body);
      // ข้อมูลหลักบันทึกแล้ว รูปพังแยกกัน จะได้ไม่กดซ้ำจนได้ลิงก์สองอัน
      let warn: string | undefined;
      try {
        if (d.file) await sendImage(id, d.file);
        else if (d.hadImage && !d.src) await api(`/api/links/${id}/image`, "DELETE");
      } catch (err) {
        warn = `บันทึกลิงก์แล้ว แต่รูปยังไม่ขึ้น: ${(err as Error).message} กดแก้ไขแล้วใส่รูปใหม่ได้`;
      }
      setDraft(null);
      setDone({
        title: isNew ? "เพิ่มลิงก์แล้ว" : "แก้ไขแล้ว",
        body: d.closed ? `"${d.title}" อยู่ที่ ${PLACE} แต่ยังปิดชั่วคราวอยู่ คนอื่นกดไม่ได้` : `"${d.title}" แสดงที่ ${PLACE} สมาชิกทุกคนเห็นแล้ว`,
        warn,
      });
    });
  }

  async function toggle(l: SiteLink) {
    if (l.closed)
      return act(async () => {
        await api(`/api/links/${l.id}/state`, "PATCH", { closed: false });
        toast(`เปิด "${l.title}" แล้ว กดได้ตามปกติที่ ${PLACE}`);
      });
    const note = await confirm({
      title: "ปิดลิงก์ชั่วคราว",
      body: `การ์ด "${l.title}" ยังอยู่ที่ ${PLACE} แต่จะเป็นสีจาง กดไม่ได้ และขึ้นว่า "ปิดปรับปรุงชั่วคราว" เปิดกลับได้ทุกเมื่อ`,
      confirmLabel: "ปิดลิงก์",
      inputLabel: "ข้อความเพิ่มเติม เช่น เปิดอีกครั้ง 18:00 น. (ไม่บังคับ)",
    });
    if (note === null) return;
    if (note.length > 120) return toast("ข้อความยาวเกิน 120 ตัวอักษร", "error");
    act(async () => {
      await api(`/api/links/${l.id}/state`, "PATCH", { closed: true, note });
      toast(`ปิด "${l.title}" แล้ว การ์ดที่ ${PLACE} กดไม่ได้จนกว่าจะเปิดกลับ`);
    });
  }

  async function remove(l: SiteLink) {
    const ok = await confirm({
      title: "ลบลิงก์",
      body: `การ์ด "${l.title}" จะหายไปจาก ${PLACE} ทันที และกู้คืนไม่ได้ ถ้าแค่ปิดอัปเดตให้ใช้ปุ่ม "ปิดชั่วคราว" แทน`,
      danger: true,
      confirmLabel: "ลบ",
    });
    if (ok === null) return;
    act(async () => {
      await api(`/api/links/${l.id}`, "DELETE");
      toast(`ลบ "${l.title}" ออกจาก ${PLACE} แล้ว`);
    });
  }

  const full = !!data && data.items.length >= data.max;
  return (
    <>
      <PlaceMap />
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <p className="mr-auto min-w-0 text-sm text-mute">
          {all ? "คุณแก้ได้ทุกลิงก์" : "คุณแก้ได้เฉพาะลิงก์ที่เพิ่มเอง"}
          {data && ` · ใช้ไป ${data.items.length} จาก ${data.max}`}
        </p>
        <Button variant="ghost" icon={Eye} data-sound="nav" onClick={onHome}>ดูบนหน้าหลัก</Button>
        <Button variant="primary" icon={Plus} disabled={!data || full} onClick={() => setDraft(blank)}>เพิ่มลิงก์</Button>
      </div>
      {error && <Notice tone="danger">{error}</Notice>}

      <div className="mt-4 space-y-3">
        {!data ? (
          !error && <SkeletonRows rows={2} />
        ) : !data.items.length ? (
          <Empty>ยังไม่มีลิงก์ กด "เพิ่มลิงก์" เพื่อเริ่ม</Empty>
        ) : (
          data.items.map((l) => (
            <Card key={l.id} className="flex flex-wrap items-center gap-4 p-4">
              <span className={cx("relative grid h-16 w-28 shrink-0 place-items-center overflow-hidden rounded-xl bg-raised", l.closed && "opacity-45 grayscale")}>
                {l.image ? <img src={imageOf(l)!} alt="" className="absolute inset-0 size-full object-cover" /> : <Link2 className="size-6 text-gold" aria-hidden />}
              </span>
              <div className="min-w-0 flex-1 basis-40">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-words font-semibold">{l.title}</h3>
                  <Badge tone={l.closed ? "warn" : "ok"}>{l.closed ? "ปิดชั่วคราว" : "เปิดอยู่"}</Badge>
                </div>
                <p className="truncate text-sm text-mute">{l.url ?? "ลิงก์ถูกซ่อนระหว่างปิด"}</p>
                <p className="break-words text-xs text-mute">เพิ่มโดย {l.author ?? "ไม่ทราบ"}{l.closedNote && ` · ${l.closedNote}`}</p>
              </div>
              {l.canEdit && (
                <div className="flex gap-1 max-sm:w-full max-sm:justify-end">
                  <Button variant="secondary" icon={l.closed ? Power : PowerOff} disabled={busy} onClick={() => toggle(l)}>{l.closed ? "เปิดลิงก์" : "ปิดชั่วคราว"}</Button>
                  <Button variant="ghost" icon={Pencil} aria-label={`แก้ไข ${l.title}`} title="แก้ไข" disabled={busy}
                    onClick={() => setDraft({ ...l, url: l.url ?? "", src: imageOf(l), file: null, hadImage: !!l.image })} />
                  <Button variant="ghost" icon={Trash2} aria-label={`ลบ ${l.title}`} title="ลบ" className="hover:!text-danger" disabled={busy} onClick={() => remove(l)} />
                </div>
              )}
            </Card>
          ))
        )}
      </div>

      {draft && (
        <Modal wide title={draft.id === null ? "เพิ่มลิงก์" : "แก้ไขลิงก์"} onClose={() => !busy && setDraft(null)}>
          <form className="space-y-4" onSubmit={save}>
            <Field label="ลิงก์เว็บ" hint="คัดลอกจากช่องที่อยู่ด้านบนของเบราว์เซอร์ ต้องเป็น https">
              <input className={cx(inputClass, "mt-1")} required inputMode="url" autoCapitalize="none" spellCheck={false} maxLength={500} placeholder="https://" value={draft.url}
                onChange={(e) => setDraft({ ...draft, url: e.target.value })} onBlur={() => setDraft({ ...draft, url: withHttps(draft.url) })} />
            </Field>
            <Field label="ชื่อที่แสดง">
              <input className={cx(inputClass, "mt-1")} required maxLength={60} value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} />
            </Field>
            <Field label="คำอธิบายสั้น ๆ (ไม่บังคับ)">
              <input className={cx(inputClass, "mt-1")} maxLength={140} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} />
            </Field>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-white/20 px-3.5 text-sm focus-within:border-sky-tac/60 hover:border-gold/60">
                  <ImagePlus className="size-4 shrink-0 text-gold" aria-hidden />
                  {draft.src ? "เปลี่ยนรูป" : "ใส่รูป (ไม่บังคับ)"}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={busy}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      pick(file);
                    }} />
                </label>
                {draft.src && <Button variant="ghost" icon={Trash2} disabled={busy} onClick={() => setDraft({ ...draft, src: null, file: null })}>เอารูปออก</Button>}
              </div>
              <p className="mt-1 text-xs text-mute">รูปแนวนอนกว้าง 2 ต่อ สูง 1 พอดีที่สุด รูปทรงอื่นจะถูกตัดขอบ</p>
            </div>
            <div>
              <p className="mb-2 text-sm">ตัวอย่าง</p>
              <LinkCard wide link={{ ...draft, title: draft.title || "ชื่อที่แสดง", url: draft.url && withHttps(draft.url).startsWith("https://") ? withHttps(draft.url) : null }} />
            </div>
            <PlaceMap />
            <div className="flex justify-end gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setDraft(null)}>ยกเลิก</Button>
              <Button type="submit" variant="primary" icon={Save} loading={busy}>{draft.id === null ? "ตกลง เพิ่มลิงก์" : "ตกลง บันทึก"}</Button>
            </div>
          </form>
        </Modal>
      )}

      {done && (
        <Modal title={done.title} onClose={() => setDone(null)}>
          <p className="mb-4 break-words text-sm">{done.body}</p>
          <PlaceMap />
          {done.warn && <Notice>{done.warn}</Notice>}
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDone(null)}>ปิด</Button>
            <Button variant="primary" icon={Eye} data-sound="nav" onClick={onHome}>ไปดูตำแหน่งจริง</Button>
          </div>
        </Modal>
      )}
    </>
  );
}
