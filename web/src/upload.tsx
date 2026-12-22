/** ของใช้ร่วมของหน้าที่มีรูปหลักฐานและรายการจากเซิร์ฟเวอร์ (งานที่มอบหมาย, การฝึก) */
import { ImagePlus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, ApiError } from "./api";

export function useList<T>(path: string) {
  const [items, setItems] = useState<T[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(
    () =>
      api<{ items: T[] }>(path).then(
        (r) => {
          setItems(r.items);
          setError("");
        },
        (e) => setError(e.message),
      ),
    [path],
  );
  useEffect(() => {
    load();
  }, [load]);
  return { items, error, load };
}

/** รูปจากมือถือมักใหญ่เกินที่เซิร์ฟเวอร์รับ จึงย่อในเครื่องก่อน */
export async function shrink(file: File): Promise<Blob> {
  if (file.size <= 1_500_000) return file;
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) return file;
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? file), "image/jpeg", 0.85));
}

export async function uploadImages(url: string, files: File[]) {
  for (const file of files) {
    const body = await shrink(file);
    const res = await fetch(url, { method: "POST", headers: { "content-type": body.type }, body });
    if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? `อัปรูปไม่สำเร็จ (${res.status})`);
  }
}

export function Images({ ids, url, onRemove }: { ids: number[]; url: (id: number) => string; onRemove?: (id: number) => void }) {
  if (!ids.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {ids.map((id) => (
        <div key={id} className="relative z-10">
          <a href={url(id)} target="_blank" rel="noreferrer" title="เปิดรูปเต็ม">
            <img src={url(id)} alt="รูปหลักฐาน" loading="lazy" className="size-24 rounded-xl object-cover ring-1 ring-white/10" />
          </a>
          {onRemove && (
            <button type="button" aria-label="ลบรูป" onClick={() => onRemove(id)} className="absolute -right-2 -top-2 grid size-8 place-items-center rounded-full border border-white/15 bg-raised">
              <X className="size-4" aria-hidden />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

export function AddImages({ count, max, busy, onPick }: { count: number; max: number; busy: boolean; onPick: (files: File[]) => void }) {
  if (count >= max) return null;
  return (
    <label className="relative z-10 flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-dashed border-white/15 px-3.5 text-sm text-mute">
      <ImagePlus className="size-4 shrink-0" aria-hidden />
      แนบรูป ({count}/{max})
      <input
        type="file"
        multiple
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        disabled={busy}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])].slice(0, max - count);
          e.target.value = "";
          if (files.length) onPick(files);
        }}
      />
    </label>
  );
}
