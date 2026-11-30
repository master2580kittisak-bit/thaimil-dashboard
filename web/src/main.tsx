import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, type Me } from "./api";
import { Logs } from "./Logs";
import { Members } from "./Members";
import { Overview } from "./Overview";
import { Roles } from "./Roles";
import { RobloxLink } from "./RobloxLink";
import { Avatar, Chip, LogList, Status } from "./ui";
import "./styles.css";

type Page = "profile" | "overview" | "members" | "roles" | "logs";

function Profile({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const u = me.user;
  return (
    <section>
      <h2>โปรไฟล์</h2>
      <div className="card member">
        <Avatar m={u} />
        <div className="info">
          <strong>{u.name}</strong> <Status s={u.status} />
          <div className="muted">ยศ: {u.rank ?? "ไม่มี"}</div>
          <div className="muted">สมัครเมื่อ {new Date(u.createdAt).toLocaleDateString("th-TH")}</div>
          <div className="chips">{me.roles.map((r) => <Chip key={`${r.id}${r.teamScope}`} role={r} />)}</div>
        </div>
      </div>
      {u.status === "pending" && (
        <p className="notice">บัญชีรอเปิดใช้งาน: เชื่อมบัญชี Roblox และฝึกทหารพื้นฐานในแมพให้จบ หรือรอทีมงานเปิดให้</p>
      )}
      {me.guildRequired && !u.inGuild && (
        <p className="notice">ยังไม่พบคุณในเซิร์ฟเวอร์ Discord ของเรา เข้าร่วมแล้วออกจากระบบและเข้าใหม่</p>
      )}
      {u.status === "suspended" && <p className="error">บัญชีของคุณถูกระงับ กรุณาติดต่อทีมงาน</p>}
      {u.status !== "suspended" && <RobloxLink me={me} onChanged={onChanged} />}
      <h3>ประวัติของคุณ</h3>
      <LogList logs={me.history} />
    </section>
  );
}

function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState(
    new URLSearchParams(location.search).has("error") ? "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่" : "",
  );
  const [page, setPage] = useState<Page>("profile");

  const load = useCallback(() => {
    api<Me>("/api/me").then(setMe, (e) => {
      setMe(null);
      if (!(e instanceof ApiError && e.status === 401)) setError(e.message);
    });
  }, []);
  useEffect(load, [load]);

  if (me === undefined) return <main className="center">กำลังโหลด...</main>;
  if (!me)
    return (
      <main className="center">
        <h1>ชีวิตทหารไทย</h1>
        <p className="muted">ระบบสมาชิก</p>
        {error && <p className="error" role="alert">{error}</p>}
        <a className="button" href="/auth/discord">เข้าสู่ระบบด้วย Discord</a>
      </main>
    );

  const has = (...p: string[]) => p.every((x) => me.permissions.includes(x));
  const tabs: [Page, string, boolean][] = [
    ["profile", "โปรไฟล์", true],
    ["overview", "ภาพรวม", has("page.admin")],
    ["members", "สมาชิก", has("page.members", "member.view")],
    ["roles", "บทบาท", has("page.admin", "role.manage")],
    ["logs", "Log", has("page.logs", "log.view")],
  ];
  const current = tabs.find(([p, , ok]) => p === page && ok) ? page : "profile";

  return (
    <>
      <header>
        <strong>ชีวิตทหารไทย</strong>
        <nav>
          {tabs.filter(([, , ok]) => ok).map(([p, label]) => (
            <button key={p} className={p === current ? "tab on" : "tab"} onClick={() => setPage(p)}>{label}</button>
          ))}
        </nav>
        <button onClick={() => api("/auth/logout", "POST").then(() => location.assign("/"))}>ออกจากระบบ</button>
      </header>
      <main>
        {current === "profile" && <Profile me={me} onChanged={load} />}
        {current === "overview" && <Overview />}
        {current === "roles" && <Roles me={me} onChanged={load} />}
        {current === "members" && <Members me={me} onChanged={load} />}
        {current === "logs" && <Logs />}
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
