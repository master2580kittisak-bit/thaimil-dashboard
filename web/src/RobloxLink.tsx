import { useState, type FormEvent } from "react";
import { api, type Me } from "./api";

export function RobloxLink({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const [username, setUsername] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const { roblox, pendingLink } = me;

  async function post(path: string, body?: object) {
    setBusy(true);
    setMessage("");
    try {
      const res = await api<{ warning?: string }>(`/api/me/roblox/${path}`, "POST", body);
      setMessage(res.warning ?? "");
      onChanged();
    } catch (e) {
      setMessage((e as Error).message);
    }
    setBusy(false);
  }

  function start(e: FormEvent) {
    e.preventDefault();
    post("start", { username: username.trim() });
  }

  const form = (
    <form className="row" onSubmit={start}>
      <input type="text" aria-label="Roblox Username" placeholder="Roblox Username" value={username} onChange={(e) => setUsername(e.target.value)} />
      <button disabled={busy || !username.trim()}>{pendingLink ? "ขอรหัสใหม่" : "ขอรหัสยืนยัน"}</button>
    </form>
  );

  return (
    <>
      <h3>บัญชี Roblox</h3>
      <div className="card">
        {roblox ? (
          <>
            <strong>{roblox.displayName}</strong> <span className="muted">@{roblox.username}</span>
            <div>การฝึกทหารพื้นฐาน: {!roblox.syncedAt ? "ยังไม่ได้ตรวจ" : roblox.trainingDone ? "ฝึกจบแล้ว" : "ยังไม่พบว่าฝึกจบ"}</div>
            {roblox.syncedAt && <div>สังกัดที่ปลดล็อก: {["ประชาชน", ...roblox.unlockedTeams].join(", ")}</div>}
            <div className="row">
              <button disabled={busy} onClick={() => post("sync")}>ตรวจสถานะจากแมพ</button>
              {roblox.syncedAt && <span className="muted">ล่าสุด {new Date(roblox.syncedAt).toLocaleString("th-TH")}</span>}
            </div>
          </>
        ) : pendingLink ? (
          <>
            <p>
              1. เปิด{" "}
              <a href={`https://www.roblox.com/users/${pendingLink.robloxId}/profile`} target="_blank" rel="noreferrer">
                โปรไฟล์ Roblox ของ {pendingLink.username}
              </a>{" "}
              แล้วแก้ช่อง About
            </p>
            <p>2. วางคำชุดนี้แล้วกด Save</p>
            <code className="code">{pendingLink.code}</code>
            <p>3. กลับมากดยืนยัน (รหัสหมดอายุ {new Date(pendingLink.expiresAt).toLocaleTimeString("th-TH")}) เสร็จแล้วลบคำชุดนี้ออกได้</p>
            <p className="notice">ใส่รหัสนี้ในบัญชีของคุณเองเท่านั้น ถ้ามีคนขอให้คุณใส่ อย่าทำ</p>
            <div className="row">
              <button disabled={busy} onClick={() => post("verify")}>ยืนยันบัญชี</button>
            </div>
            <p className="muted">พิมพ์ชื่อผิด หรือรหัสโดนเปลี่ยนเป็น #### ให้ขอรหัสใหม่</p>
            {form}
          </>
        ) : (
          <>
            <p>เชื่อมบัญชีเพื่อยืนยันตัวตนในแมพ</p>
            {form}
          </>
        )}
        {message && <p className="error" role="alert">{message}</p>}
      </div>
    </>
  );
}
