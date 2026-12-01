import { ArrowDown, ArrowUp, GripVertical, ImagePlus, LayoutList, Save, Sparkles, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { EFFECTS, FRAMES, IMAGE_KINDS, MAX_UPLOAD_BYTES, type Block, type ImageKind } from "../../src/server/services/profileOptions";
import { api, type Me } from "./api";
import { Button, Card, cx, Notice, SectionTitle, useFeedback } from "./components";
import { Banner, Effects, EFFECT_LABELS, FRAME_LABELS, Framed, imageUrl } from "./decor";
import { Avatar } from "./shared";

export const BLOCK_LABELS: Record<Block, string> = {
  cover: "ปกรอง",
  roblox: "บัญชี Roblox",
  teams: "สังกัดในแมพ",
  history: "ประวัติของคุณ (เห็นเฉพาะคุณ)",
};

/** ลากวางด้วย pointer events (ใช้ได้ทั้งเมาส์และนิ้ว) และมีปุ่มขึ้น/ลงสำหรับคีย์บอร์ด */
function BlockOrder({ order, onChange }: { order: Block[]; onChange: (next: Block[]) => void }) {
  const [dragging, setDragging] = useState<Block | null>(null);
  const list = useRef<HTMLUListElement>(null);

  const move = (block: Block, to: number) => {
    const from = order.indexOf(block);
    if (to < 0 || to >= order.length || to === from) return;
    const next = [...order];
    next.splice(from, 1);
    next.splice(to, 0, block);
    onChange(next);
  };

  function drag(e: React.PointerEvent) {
    if (!dragging) return;
    const rows = [...list.current!.children] as HTMLElement[];
    const to = rows.findIndex((row) => {
      const r = row.getBoundingClientRect();
      return e.clientY >= r.top && e.clientY <= r.bottom;
    });
    if (to >= 0) move(dragging, to);
  }

  return (
    <ul ref={list} className="space-y-2" onPointerMove={drag} onPointerUp={() => setDragging(null)} onPointerCancel={() => setDragging(null)}>
      {order.map((block, i) => (
        <li
          key={block}
          data-block={block}
          className={cx(
            "flex items-center gap-3 rounded-xl border px-3 py-2",
            dragging === block ? "border-emerald-tac bg-emerald-tac/10" : "border-white/10 bg-white/[0.03]",
          )}
        >
          <span
            className="cursor-grab touch-none p-1 text-mute active:cursor-grabbing"
            aria-hidden
            onPointerDown={(e) => {
              e.preventDefault();
              list.current!.setPointerCapture(e.pointerId);
              setDragging(block);
            }}
          >
            <GripVertical className="size-5" />
          </span>
          <span className="flex-1 select-none text-sm">{BLOCK_LABELS[block]}</span>
          <Button variant="ghost" icon={ArrowUp} aria-label={`เลื่อน ${BLOCK_LABELS[block]} ขึ้น`} disabled={i === 0} onClick={() => move(block, i - 1)} />
          <Button variant="ghost" icon={ArrowDown} aria-label={`เลื่อน ${BLOCK_LABELS[block]} ลง`} disabled={i === order.length - 1} onClick={() => move(block, i + 1)} />
        </li>
      ))}
    </ul>
  );
}

export function Customize({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const { profile, user } = me;
  const [frame, setFrame] = useState(profile.frame);
  const [effect, setEffect] = useState(profile.effect);
  const [layout, setLayout] = useState(profile.layout);
  const [busy, setBusy] = useState("");
  const { toast, confirm } = useFeedback();
  const dirty = frame !== profile.frame || effect !== profile.effect || layout.join() !== profile.layout.join();
  const url = (kind: ImageKind) => (profile.images[kind] ? imageUrl(user.id, kind, profile.images[kind]) : undefined);

  async function act(key: string, done: string, action: () => Promise<unknown>) {
    setBusy(key);
    try {
      await action();
      toast(done);
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy("");
  }

  function upload(kind: ImageKind, file: File | undefined) {
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) return toast("รองรับเฉพาะ JPG, PNG หรือ WebP", "error");
    if (file.size > MAX_UPLOAD_BYTES) return toast("ไฟล์ใหญ่เกิน 4 MB", "error");
    act(kind, `อัปโหลด${IMAGE_KINDS[kind].label}แล้ว`, async () => {
      const res = await fetch(`/api/me/images/${kind}`, { method: "PUT", headers: { "content-type": file.type }, body: file });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `อัปโหลดไม่สำเร็จ (${res.status})`);
    });
  }

  async function removeImage(kind: ImageKind) {
    const label = IMAGE_KINDS[kind].label;
    if ((await confirm({ title: `ลบ${label}`, body: `ลบ${label}ของคุณ?`, danger: true, confirmLabel: "ลบ" })) !== null)
      act(kind, `ลบ${label}แล้ว`, () => api(`/api/me/images/${kind}`, "DELETE"));
  }

  const choice = (active: boolean) =>
    cx("flex flex-col items-center gap-2 rounded-xl border p-3 text-xs transition", active ? "border-emerald-tac bg-emerald-tac/10" : "border-white/10 hover:border-white/25");

  return (
    <>
      <Card className="relative overflow-hidden">
        <Banner src={url("banner")} className="h-32 sm:h-40" />
        <Effects effect={effect} />
        <div className="relative -mt-10 flex items-end gap-4 px-5 pb-4">
          <Framed frame={frame}>
            <Avatar m={user} className="size-20 text-2xl" />
          </Framed>
          <span className="truncate pb-1 text-lg font-semibold">{user.name}</span>
        </div>
      </Card>
      <p className="mt-2 text-xs text-mute">ตัวอย่างด้านบนเปลี่ยนทันที กด "บันทึก" เพื่อใช้จริง สมาชิกคนอื่นเห็นได้ในทำเนียบกำลังพล</p>

      <SectionTitle icon={ImagePlus}>รูปภาพ</SectionTitle>
      <div className="grid gap-3 md:grid-cols-3">
        {(Object.keys(IMAGE_KINDS) as ImageKind[]).map((kind) => (
          <Card key={kind} className="overflow-hidden">
            <Banner src={url(kind)} className="h-28" />
            <div className="space-y-2 p-4">
              <div className="text-sm font-semibold">{IMAGE_KINDS[kind].label}</div>
              <div className="font-mono text-xs text-mute">{IMAGE_KINDS[kind].width}×{IMAGE_KINDS[kind].height}</div>
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3.5 py-2 text-sm hover:bg-white/10 focus-within:outline-2">
                  <ImagePlus className="size-4" aria-hidden />
                  {busy === kind ? "กำลังอัปโหลด..." : "เลือกรูป"}
                  <input
                    type="file"
                    className="sr-only"
                    data-kind={kind}
                    accept="image/jpeg,image/png,image/webp"
                    disabled={!!busy}
                    onChange={(e) => {
                      upload(kind, e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
                {url(kind) && <Button variant="danger" icon={Trash2} disabled={!!busy} onClick={() => removeImage(kind)}>ลบ</Button>}
              </div>
            </div>
          </Card>
        ))}
      </div>
      <Notice>ห้ามอัปโหลดรูปไม่เหมาะสม ทีมงานลบได้ และบัญชีอาจถูกระงับ</Notice>

      <SectionTitle icon={Sparkles}>กรอบและเอฟเฟกต์</SectionTitle>
      <Card className="space-y-4 p-5">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">กรอบรูป</legend>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            {FRAMES.map((f) => (
              <button key={f} type="button" aria-pressed={frame === f} className={choice(frame === f)} onClick={() => setFrame(f)}>
                <Framed frame={f}>
                  <Avatar m={user} className="size-10" />
                </Framed>
                {FRAME_LABELS[f]}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">เอฟเฟกต์</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {EFFECTS.map((f) => (
              <button key={f} type="button" aria-pressed={effect === f} className={choice(effect === f)} onClick={() => setEffect(f)}>
                <span className="relative h-12 w-full overflow-hidden rounded-lg bg-obsidian">
                  <Effects effect={f} />
                </span>
                {EFFECT_LABELS[f]}
              </button>
            ))}
          </div>
        </fieldset>
      </Card>

      <SectionTitle icon={LayoutList}>จัดเรียงบล็อก</SectionTitle>
      <Card className="p-4">
        <p className="mb-3 text-xs text-mute">ลากที่ปุ่มจับ หรือใช้ลูกศร</p>
        <BlockOrder order={layout} onChange={setLayout} />
      </Card>

      <div className="sticky bottom-24 z-10 mt-5 flex justify-end gap-2 lg:bottom-3">
        {dirty && (
          <Button
            variant="secondary"
            className="!bg-panel"
            onClick={() => {
              setFrame(profile.frame);
              setEffect(profile.effect);
              setLayout(profile.layout);
            }}
          >
            คืนค่า
          </Button>
        )}
        <Button
          variant="primary"
          icon={Save}
          loading={busy === "settings"}
          disabled={!dirty}
          onClick={() => act("settings", "บันทึกโปรไฟล์แล้ว", () => api("/api/me/profile", "PUT", { frame, effect, layout }))}
        >
          บันทึก
        </Button>
      </div>
      <p className="mt-3 text-xs text-mute">เพื่อความเรียบร้อย ทีมงานที่มีสิทธิ์ดูเวลาเข้าใช้และการใช้คำสั่งบอทได้ ข้อมูลนี้เก็บ 90 วัน</p>
    </>
  );
}
