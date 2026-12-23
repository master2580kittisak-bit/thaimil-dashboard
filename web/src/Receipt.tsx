/** ใบเสร็จกองทุน: ดูบนเว็บและบันทึกเป็นรูป */
import { Download } from "lucide-react";
import type { Receipt } from "../../src/server/services/salary";
import emblem from "./assets/favicon.png";
import { Button, Modal, useFeedback } from "./components";
import { time } from "./shared";

export const money = (n: number) => `฿${n.toLocaleString("en-US")}`;
export const ENTRY_KIND: Record<Receipt["kind"], string> = {
  weekly: "งบประจำสัปดาห์", topup: "เติมกองทุนหลัก", cut: "ลดกองทุนหลัก", fund: "โอนบัญชีกองทุน", salary: "จ่ายเงินเดือน", bonus: "จ่ายเงินช่วยเหลือ",
};
const STATUS: Record<Receipt["status"], string> = { done: "สำเร็จ", waiting: "รอผู้อนุมัติ", rejected: "ไม่อนุมัติ คืนเงินแล้ว" };

const lines = (r: Receipt): [string, string][] => [
  ["เลขที่", r.receipt],
  ["ประเภท", ENTRY_KIND[r.kind]],
  ["ผู้จ่าย", r.from],
  ["ผู้รับ", r.to],
  ["หมวดรายจ่าย", r.category],
  ...(r.reason ? [["เหตุผล", r.reason] as [string, string]] : []),
  ...(r.document ? [["หนังสืออ้างอิง", r.document] as [string, string]] : []),
  ["วันเวลา", time(r.doneAt ?? r.createdAt)],
  ...(r.decider ? [["ผู้ตรวจคนที่สอง", r.decider] as [string, string]] : []),
  ...(r.note ? [["บันทึกผู้ตรวจ", r.note] as [string, string]] : []),
  ["สถานะ", STATUS[r.status]],
];

/** ตัดบรรทัดทีละตัวอักษรที่มองเห็น สระและวรรณยุกต์ไทยไม่หลุดจากพยัญชนะ */
function wrap(c: CanvasRenderingContext2D, text: string, width: number) {
  const out = [""];
  for (const { segment } of new Intl.Segmenter("th", { granularity: "word" }).segment(text)) {
    if (c.measureText(out.at(-1)! + segment).width <= width) out[out.length - 1] += segment;
    else out.push(segment.trimStart());
  }
  return out;
}

async function save(r: Receipt) {
  await document.fonts.ready;
  const font = getComputedStyle(document.body).fontFamily;
  const W = 900, c = document.createElement("canvas"), g = c.getContext("2d")!;
  g.font = `26px ${font}`;
  const rows = lines(r).map(([k, v]) => [k, wrap(g, v, 520)] as const);
  c.width = W;
  c.height = 430 + rows.reduce((h, [, v]) => h + v.length * 38 + 16, 0) + 110;
  g.fillStyle = "#fbf8ef";
  g.fillRect(0, 0, W, c.height);
  g.strokeStyle = "#a9822f";
  g.lineWidth = 4;
  g.strokeRect(24, 24, W - 48, c.height - 48);
  const img = new Image();
  img.src = emblem;
  await img.decode();
  g.drawImage(img, W / 2 - 60, 52, 120, 120);
  g.textAlign = "center";
  g.fillStyle = "#1c2430";
  g.font = `700 34px ${font}`;
  g.fillText("ใบเสร็จกองทุน ทหารสยาม | RTA", W / 2, 224);
  g.font = `20px ${font}`;
  g.fillStyle = "#6a6455";
  g.fillText("เงินในเกมเท่านั้น ไม่ใช่เอกสารราชการจริง", W / 2, 258);
  g.fillStyle = "#1c2430";
  g.font = `700 64px ${font}`;
  g.fillText(money(r.amount), W / 2, 344);
  let y = 420;
  for (const [k, v] of rows) {
    g.font = `24px ${font}`;
    g.textAlign = "left";
    g.fillStyle = "#6a6455";
    g.fillText(k, 72, y);
    g.font = `26px ${font}`;
    g.fillStyle = "#1c2430";
    for (const line of v) { g.fillText(line, 300, y); y += 38; }
    y += 16;
  }
  const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/png"));
  if (!blob) throw new Error("บันทึกรูปไม่ได้");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${r.receipt}.png`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export function ReceiptModal({ items, onClose }: { items: Receipt[]; onClose: () => void }) {
  const { toast } = useFeedback();
  const total = items.reduce((s, r) => s + r.amount, 0);
  return (
    <Modal title={items.length > 1 ? `ใบเสร็จ ${items.length} ใบ รวม ${money(total)}` : "ใบเสร็จ"} onClose={onClose}>
      <div className="space-y-4">
        {items.map((r) => (
          <article key={r.id} className="rounded-2xl border-2 border-[#a9822f] bg-[#fbf8ef] p-5 text-[#1c2430]">
            <header className="text-center">
              <img src={emblem} alt="" className="mx-auto size-14 rounded-xl" />
              <h3 className="mt-2 text-sm font-bold">ใบเสร็จกองทุน ทหารสยาม | RTA</h3>
              <p className="text-xs text-[#6a6455]">เงินในเกมเท่านั้น ไม่ใช่เอกสารราชการจริง</p>
              <p className="mt-2 font-display text-3xl font-bold tabular-nums">{money(r.amount)}</p>
            </header>
            <dl className="mt-4 space-y-1.5 border-t border-dashed border-[#a9822f]/60 pt-4 text-sm">
              {lines(r).map(([k, v]) => (
                <div key={k} className="flex gap-3"><dt className="w-28 shrink-0 text-[#6a6455]">{k}</dt><dd className="min-w-0 break-words font-medium">{v}</dd></div>
              ))}
            </dl>
            <button type="button" className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#a9822f] text-sm font-semibold hover:bg-[#a9822f]/10"
              onClick={() => save(r).catch((e: Error) => toast(e.message, "error"))}>
              <Download className="size-4" aria-hidden />บันทึกเป็นรูป
            </button>
          </article>
        ))}
      </div>
      <Button className="mt-4 w-full" onClick={onClose}>ปิด</Button>
    </Modal>
  );
}
