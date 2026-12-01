/** ตรวจความพร้อมของกลุ่ม Roblox, บอท Discord และการเชื่อมเกม (เฉพาะเจ้าของเว็บ) */
import { Activity, CircleCheck, CircleX, RefreshCw, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { api } from "./api";
import { Badge, Button, Card, Notice, SectionTitle, SkeletonRows } from "./components";

interface Result {
  checks: { id: string; label: string; status: "ok" | "warn" | "fail"; detail: string }[];
  botInvite: string;
}
const LOOK = {
  ok: ["ok", CircleCheck, "ผ่าน"],
  warn: ["warn", TriangleAlert, "ควรตรวจ"],
  fail: ["danger", CircleX, "ไม่ผ่าน"],
} as const;

export function SystemCheck() {
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function run() {
    setBusy(true);
    setError("");
    try {
      setResult(await api<Result>("/api/system-check", "POST"));
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  const botProblem = result?.checks.some((c) => c.id === "discord.permissions" && c.status === "fail");
  return (
    <>
      <SectionTitle icon={Activity} aside={<Button variant="primary" icon={RefreshCw} loading={busy} onClick={run}>เริ่มตรวจ</Button>}>
        ตรวจระบบ
      </SectionTitle>
      <p className="mb-3 text-sm text-mute">
        ไม่แก้ยศหรือบทบาทของใคร ข้อเชื่อมเกมต้องมีเซิร์ฟเวอร์เกมเปิดอยู่อย่างน้อย 1 และอาจใช้เวลาราว 15 วินาที
      </p>
      {error && <Notice tone="danger">{error}</Notice>}
      {busy && !result && <SkeletonRows />}
      {result && (
        <Card className="divide-y divide-white/5">
          {result.checks.map((c) => {
            const [tone, icon, text] = LOOK[c.status];
            return (
              <div key={c.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{c.label}</div>
                  <div className="break-words text-sm text-mute">{c.detail}</div>
                </div>
                <Badge tone={tone} icon={icon}>{text}</Badge>
              </div>
            );
          })}
        </Card>
      )}
      {botProblem && (
        <p className="mt-3 text-sm">
          <a className="text-emerald-tac underline" href={result!.botInvite} target="_blank" rel="noreferrer">เปิดลิงก์ให้สิทธิ์บอท Discord</a>{" "}
          <span className="text-mute">(ต้องเป็นผู้ดูแลเซิร์ฟเวอร์)</span>
        </p>
      )}
    </>
  );
}
