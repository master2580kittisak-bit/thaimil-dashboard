import { Eye, ImageOff, Trash2 } from "lucide-react";
import { IMAGE_KINDS, type ImageKind } from "../../src/server/services/profileOptions";
import { api, type Member } from "./api";
import { Button, type ConfirmOptions } from "./components";
import { imageUrl } from "./decor";

/** ลบรูปไม่เหมาะสมของสมาชิก (อยู่ในดรอว์เออร์จัดการสมาชิก) */
export function Moderation({
  member: m,
  busy,
  ask,
}: {
  member: Member;
  busy: boolean;
  ask: (options: ConfirmOptions, done: string, action: (input: string) => Promise<unknown>) => void;
}) {
  const kinds = (Object.keys(IMAGE_KINDS) as ImageKind[]).filter((k) => m.images?.[k]);

  const remove = (what: string, label: string) =>
    ask(
      { title: `ลบ${label}`, body: `ลบ${label}ของ ${m.name}?`, inputLabel: "เหตุผล (เว้นว่างได้)", danger: true, confirmLabel: "ลบ" },
      `ลบ${label}แล้ว`,
      (reason) => api(`/api/members/${m.id}/images/${what}?reason=${encodeURIComponent(reason)}`, "DELETE"),
    );

  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <ImageOff className="size-4 text-danger" aria-hidden />
        รูปของสมาชิก
      </h3>
      <div className="space-y-2">
        {kinds.map((kind) => (
          <div key={kind} className="flex items-center gap-3 rounded-xl border border-white/10 p-2">
            <img src={imageUrl(m.id, kind, m.images![kind]!)} alt="" className="h-14 w-28 rounded-lg object-cover" />
            <span className="flex-1 text-sm">{IMAGE_KINDS[kind].label}</span>
            <Button variant="danger" icon={Trash2} disabled={busy} onClick={() => remove(kind, IMAGE_KINDS[kind].label)}>ลบ</Button>
          </div>
        ))}
        {!kinds.length && <p className="text-sm text-mute">ไม่มีรูปที่อัปโหลด</p>}
        {m.avatarHidden ? (
          <Button
            icon={Eye}
            disabled={busy}
            onClick={() =>
              ask({ title: "คืนรูปโปรไฟล์", body: `แสดงรูปโปรไฟล์ Discord ของ ${m.name} อีกครั้ง?` }, "คืนรูปโปรไฟล์แล้ว", () =>
                api(`/api/members/${m.id}/avatar/restore`, "POST"),
              )
            }
          >
            คืนรูปโปรไฟล์
          </Button>
        ) : (
          m.avatar && <Button variant="danger" icon={ImageOff} disabled={busy} onClick={() => remove("avatar", "รูปโปรไฟล์")}>ซ่อนรูปโปรไฟล์ Discord</Button>
        )}
      </div>
    </section>
  );
}
