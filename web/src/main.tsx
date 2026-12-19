import "@fontsource/ibm-plex-sans-thai/400.css";
import "@fontsource/ibm-plex-sans-thai/500.css";
import "@fontsource/ibm-plex-sans-thai/600.css";
import "@fontsource/ibm-plex-sans-thai/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "@fontsource/jetbrains-mono/600.css";
import "./styles.css";

import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Activity } from "./Activity";
import { AssignDesk, MyTasks, ReviewDesk } from "./Assignments";
import { api, ApiError, type Me } from "./api";
import { Control } from "./Control";
import { Customize } from "./Customize";
import { FeedbackProvider, Skeleton, useFeedback } from "./components";
import { Handbook } from "./Handbook";
import { Login } from "./Login";
import { Logs } from "./Logs";
import { Members } from "./Members";
import { News } from "./News";
import { Overview } from "./Overview";
import { MyPoints, Scoreboard, TrainerDesk } from "./Points";
import { Profile } from "./Profile";
import { Regiments } from "./Regiments";
import { Roles } from "./Roles";
import { Roster } from "./Roster";
import { WhatsNew } from "./WhatsNew";
import { TitleRequests } from "./TitleRequests";
import { ScoutReviewPage, ScoutTrainingPage, ScoutWarning } from "./ScoutCamp";
import { Shell, visiblePages, type Page } from "./Shell";
import { GameAnnounce, ZoneLock } from "./Stage";
import { Courses, MyTrainings, TrainingBoardPage, TrainingDesk, TrainingReview } from "./Training";
import { installClickSounds } from "./sound";
import { setCustomTeams } from "./teamInfo";
import { Units } from "./Units";

const LOGIN_ERRORS: Record<string, string> = {
  login: "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่",
  link: "เชื่อม Discord ไม่สำเร็จ กรุณาลองใหม่",
  linktaken: "Discord นี้มีบัญชีในเว็บอยู่แล้ว กรุณาติดต่อทีมงานให้รวมบัญชี",
};

function App() {
  const { toast } = useFeedback();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState(() => {
    const code = new URLSearchParams(location.search).get("error");
    return code ? (LOGIN_ERRORS[code] ?? LOGIN_ERRORS.login!) : "";
  });
  // ?page= ใช้กับลิงก์จาก Discord หน้าที่ไม่มีสิทธิ์จะตกไปหน้าโปรไฟล์เอง
  const [page, setPage] = useState<Page>((new URLSearchParams(location.search).get("page") as Page) || "profile");

  const load = useCallback(() => {
    api<Me>("/api/me").then((data) => {
      setCustomTeams(data.customTeams);
      setMe(data);
    }, (e) => {
      setMe(null);
      if (!(e instanceof ApiError && e.status === 401)) setError(e.message);
    });
  }, []);
  useEffect(load, [load]);
  // กลับมาจากการเชื่อม Discord หรือ error: แจ้งครั้งเดียวแล้วล้างออกจากลิงก์
  useEffect(() => {
    const query = new URLSearchParams(location.search);
    if (query.has("linked")) toast("เชื่อม Discord แล้ว ครั้งหน้าเข้าเว็บด้วย Discord ได้เลย");
    if (query.has("linked") || query.has("error")) history.replaceState(null, "", "/");
  }, []);
  useEffect(installClickSounds, []);

  if (me === undefined)
    return (
      <div className="mx-auto max-w-4xl space-y-3 p-6" role="status" aria-label="กำลังโหลด">
        <Skeleton className="h-40" />
        <Skeleton className="h-24" />
        <Skeleton className="h-64" />
      </div>
    );
  if (!me) return <Login error={error} onDone={() => { setError(""); load(); }} />;

  const current = visiblePages(me).some((p) => p.id === page) ? page : "profile";
  return (
    <>
    {/* อยู่นอก Shell: เปลี่ยนหน้าแล้วคำเตือนไม่เด้งซ้ำ */}
    {me.user.status !== "suspended" && <WhatsNew userId={me.user.id} onProfile={() => setPage("profile")} />}
    {me.user.status !== "suspended" && <ScoutWarning onSubmit={() => setPage("scoutcamp")} />}
    <Shell me={me} page={current} onNavigate={setPage}>
      {current === "scoutcamp" && <ScoutTrainingPage />}
      {current === "titlerequests" && <TitleRequests />}
      {current === "scoutreview" && <ScoutReviewPage />}
      {current === "zones" && <ZoneLock />}
      {current === "gameannounce" && <GameAnnounce />}
      {current === "trainings" && <TrainingBoardPage />}
      {current === "mytrainings" && <MyTrainings />}
      {current === "traindesk" && <TrainingDesk />}
      {current === "courses" && <Courses />}
      {current === "trainreview" && <TrainingReview />}
      {current === "tasks" && <MyTasks />}
      {current === "assign" && <AssignDesk />}
      {current === "review" && <ReviewDesk />}
      {current === "points" && <MyPoints />}
      {current === "scores" && <Scoreboard />}
      {current === "trainer" && <TrainerDesk me={me} />}
      {current === "profile" && <Profile me={me} onChanged={load} error={error} />}
      {current === "customize" && <Customize me={me} onChanged={load} />}
      {current === "activity" && <Activity />}
      {current === "news" && <News me={me} categories={["news", "event"]} />}
      {current === "handbook" && <Handbook me={me} />}
      {current === "roster" && <Roster />}
      {current === "regiments" && <Regiments me={me} />}
      {current === "units" && <Units me={me} onChanged={load} />}
      {current === "control" && <Control />}
      {current === "overview" && <Overview />}
      {current === "members" && <Members me={me} onChanged={load} />}
      {current === "roles" && <Roles me={me} onChanged={load} />}
      {current === "logs" && <Logs />}
    </Shell>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FeedbackProvider>
      <App />
    </FeedbackProvider>
  </StrictMode>,
);
