import { BadgeCheck, Copy, ExternalLink, KeyRound, RefreshCw } from "lucide-react";
import { useState, type FormEvent } from "react";
import { api, type Me } from "./api";
import { Button, Card, cx, inputClass, useFeedback } from "./components";
import { time } from "./shared";

/** ตั้งรหัสครั้งแรก เพื่อเข้าเว็บด้วยชื่อ Roblox ได้โดยไม่ต้องผ่าน Discord */
function SetPassword({ username, onChanged }: { username: string; onChanged: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/api/me/password", "POST", { password });
      toast("ตั้งรหัสผ่านแล้ว ครั้งหน้าเข้าด้วยชื่อ Roblox ได้เลย");
      onChanged();
    } catch (err) {
      toast((err as Error).message, "error");
    }
    setBusy(false);
  }
  return (
    <form onSubmit={save} className="mt-4 border-t border-white/10 pt-4">
      <input type="hidden" name="username" autoComplete="username" value={username} />
      <label htmlFor="set-password" className="text-sm font-medium">ตั้งรหัสผ่าน เพื่อเข้าเว็บครั้งหน้าโดยไม่ต้องใช้ Discord</label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input id="set-password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required value={password}
          onChange={(e) => setPassword(e.target.value)} placeholder="อย่างน้อย 8 ตัว" className={cx(inputClass, "min-w-48 flex-1")} />
        <Button type="submit" variant="primary" icon={KeyRound} loading={busy}>ตั้งรหัสผ่าน</Button>
      </div>
      <p className="mt-2 text-xs text-mute">ห้ามใช้รหัสเดียวกับ Roblox หรือ Discord</p>
    </form>
  );
}

export function RobloxLink({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  const { roblox, pendingLink } = me;

  async function post(path: "start" | "verify" | "sync", body?: object) {
    setBusy(true);
    try {
      const res = await api<{ warning?: string }>(`/api/me/roblox/${path}`, "POST", body);
      if (res.warning) toast(res.warning, "error");
      else toast({ start: "สร้างรหัสยืนยันแล้ว", verify: "เชื่อมบัญชีสำเร็จ", sync: "อัปเดตสถานะจากแมพแล้ว" }[path]);
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  }

  function start(e: FormEvent) {
    e.preventDefault();
    post("start", { username: username.trim() });
  }

  const form = (
    <form className="mt-3 flex flex-wrap gap-2" onSubmit={start}>
      <input
        className={cx(inputClass, "min-w-48 flex-1")}
        aria-label="Roblox Username"
        placeholder="Roblox Username"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
      />
      <Button type="submit" variant={pendingLink ? "secondary" : "primary"} icon={KeyRound} disabled={busy || !username.trim()}>
        {pendingLink ? "ขอรหัสใหม่" : "ขอรหัสยืนยัน"}
      </Button>
    </form>
  );

  return (
    <Card className="p-5">
      {roblox ? (
        <>
        <div className="flex flex-wrap items-center gap-3">
          <BadgeCheck className="size-8 text-emerald-tac" aria-hidden />
          <div className="mr-auto">
            <div className="font-semibold">{roblox.displayName}</div>
            <div className="font-mono text-xs text-mute">@{roblox.username} · {roblox.robloxId}</div>
          </div>
          {roblox.syncedAt && <span className="font-mono text-xs text-mute">ล่าสุด {time(roblox.syncedAt)}</span>}
          <Button icon={RefreshCw} loading={busy} onClick={() => post("sync")}>ตรวจสถานะจากแมพ</Button>
        </div>
        {!roblox.hasPassword && <SetPassword username={roblox.username} onChanged={onChanged} />}
        </>
      ) : pendingLink ? (
        <div className="space-y-3 text-sm">
          <p>
            <b>1.</b> เปิด{" "}
            <a
              className="inline-flex items-center gap-1 text-emerald-tac underline underline-offset-4"
              href={`https://www.roblox.com/users/${pendingLink.robloxId}/profile`}
              target="_blank"
              rel="noreferrer"
            >
              โปรไฟล์ Roblox ของ {pendingLink.username}
              <ExternalLink className="size-3.5" aria-hidden />
            </a>{" "}
            แล้วแก้ช่อง About
          </p>
          <p><b>2.</b> วางคำชุดนี้แล้วกด Save</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="flex-1 select-all break-words rounded-lg border border-dashed border-emerald-tac/50 bg-obsidian px-4 py-3 font-mono text-lg font-semibold">
              {pendingLink.code}
            </code>
            <Button
              icon={Copy}
              onClick={() => navigator.clipboard.writeText(pendingLink.code).then(() => toast("คัดลอกแล้ว"), () => toast("คัดลอกไม่ได้", "error"))}
            >
              คัดลอก
            </Button>
          </div>
          <p>
            <b>3.</b> กลับมากดยืนยัน (รหัสหมดอายุ {new Date(pendingLink.expiresAt).toLocaleTimeString("th-TH")}) เสร็จแล้วลบคำชุดนี้ออกได้
          </p>
          <p className="text-gold">ใส่รหัสนี้ในบัญชีของคุณเองเท่านั้น ถ้ามีคนขอให้คุณใส่ อย่าทำ</p>
          <Button variant="primary" icon={BadgeCheck} loading={busy} onClick={() => post("verify")}>ยืนยันบัญชี</Button>
          <p className="text-xs text-mute">พิมพ์ชื่อผิด หรือรหัสโดนเปลี่ยนเป็น #### ให้ขอรหัสใหม่</p>
          {form}
        </div>
      ) : (
        <>
          <p className="text-sm text-mute">เชื่อมบัญชีเพื่อยืนยันตัวตนในแมพ</p>
          {form}
        </>
      )}
    </Card>
  );
}
