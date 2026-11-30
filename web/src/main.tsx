import "@fontsource/ibm-plex-sans-thai/400.css";
import "@fontsource/ibm-plex-sans-thai/500.css";
import "@fontsource/ibm-plex-sans-thai/600.css";
import "@fontsource/ibm-plex-sans-thai/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import "./styles.css";

import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api, ApiError, type Me } from "./api";
import { FeedbackProvider, Skeleton } from "./components";
import { Login } from "./Login";
import { Logs } from "./Logs";
import { Members } from "./Members";
import { Overview } from "./Overview";
import { Profile } from "./Profile";
import { Roles } from "./Roles";
import { Shell, visiblePages, type Page } from "./Shell";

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

  if (me === undefined)
    return (
      <div className="mx-auto max-w-4xl space-y-3 p-6" role="status" aria-label="กำลังโหลด">
        <Skeleton className="h-40" />
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  if (!me) return <Login error={error} />;

  const current = visiblePages(me).some((p) => p.id === page) ? page : "profile";
  return (
    <Shell me={me} page={current} onNavigate={setPage}>
      {current === "profile" && <Profile me={me} onChanged={load} />}
      {current === "overview" && <Overview />}
      {current === "members" && <Members me={me} onChanged={load} />}
      {current === "roles" && <Roles me={me} onChanged={load} />}
      {current === "logs" && <Logs />}
    </Shell>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FeedbackProvider>
      <App />
    </FeedbackProvider>
  </StrictMode>,
);
