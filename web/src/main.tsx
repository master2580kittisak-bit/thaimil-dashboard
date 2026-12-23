import "@fontsource/ibm-plex-sans-thai/400.css";
import "@fontsource/ibm-plex-sans-thai/500.css";
import "@fontsource/ibm-plex-sans-thai/600.css";
import "@fontsource/ibm-plex-sans-thai/700.css";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/chakra-petch/700.css";
import "@fontsource/jetbrains-mono/600.css";
import "./styles.css";

import { StrictMode, useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Activity } from "./Activity";
import { AssignDesk, MyTasks, ReviewDesk } from "./Assignments";
import { api, ApiError, type Me } from "./api";
import { AppUpdate } from "./appShell";
import { Control } from "./Control";
import { Customize } from "./Customize";
import { FeedbackProvider, useFeedback } from "./components";
import { BankPage } from "./Bank";
import { CourtDeskPage, CourtPage, MissionsPage } from "./Court";
import { SalaryPage } from "./Salary";
import { MoneyWatchPage, TreasuryPage } from "./Treasury";
import { PrizesPage } from "./Prizes";
import { GameFeed } from "./GameFeed";
import { Handbook } from "./Handbook";
import { Home } from "./Home";
import { Install } from "./Install";
import { CardDeskPage } from "./CardDesk";
import { CardVerify } from "./CardVerify";
import { CardCheckPage, IdCardPage } from "./IdCard";
import { LinksPage } from "./Links";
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
import { visiblePages, type Page } from "./pages";
import { Shell } from "./Shell";
import { Shrine } from "./Shrine";
import { GameAnnounce, ZoneLock } from "./Stage";
import { Courses, MyTrainings, TrainingBoardPage, TrainingDesk, TrainingReview } from "./Training";
import { installClickSounds, play } from "./sound";
import { installSpotlight } from "./spotlight";
import { setCustomTeams } from "./teamInfo";
import { Units } from "./Units";
import logo from "./assets/logo.webp";

const LOGIN_ERRORS: Record<string, string> = {
  login: "เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่",
  link: "เชื่อม Discord ไม่สำเร็จ กรุณาลองใหม่",
  linktaken: "Discord นี้มีบัญชีในเว็บอยู่แล้ว กรุณาติดต่อทีมงานให้รวมบัญชี",
};

/** ลิงก์เปล่า (/) = หน้าภาพที่ระลึกศาล ส่วนที่กลับมาจาก Discord ไปหน้าหลักเลย */
const pageFromUrl = (): Page => {
  const query = new URLSearchParams(location.search);
  return (query.get("page") as Page) || (query.has("error") || query.has("linked") ? "home" : "shrine");
};

function App() {
  const { toast } = useFeedback();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [error, setError] = useState(() => {
    const code = new URLSearchParams(location.search).get("error");
    return code ? (LOGIN_ERRORS[code] ?? LOGIN_ERRORS.login!) : "";
  });
  // ?page= ใช้กับลิงก์จาก Discord หน้าที่ไม่มีสิทธิ์จะตกไปหน้าโปรไฟล์เอง
  const [page, setPage] = useState<Page>(pageFromUrl);
  const [scan, setScan] = useState(() => new URLSearchParams(location.search).get("card"));
  // หน้าอยู่ในลิงก์: ปุ่มย้อนกลับของมือถือและเบราว์เซอร์พากลับหน้าก่อน ไม่หลุดออกจากเว็บ
  const navigate = useCallback((next: Page) => {
    if (next !== pageFromUrl()) history.pushState(null, "", next === "shrine" ? "/" : `/?page=${next}`);
    setPage(next);
    window.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    const back = () => setPage(pageFromUrl());
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, []);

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
    if (query.has("linked") || query.has("error")) history.replaceState(null, "", "/?page=home");
  }, []);
  useEffect(installClickSounds, []);
  useEffect(installSpotlight, []);

  // สแกน QR บนบัตร
  if (scan) return <CardVerify token={scan} onEnter={() => { setScan(null); navigate("home"); }} />;
  // ไม่ต้องเข้าสู่ระบบ และไม่ต้องรอข้อมูลบัญชี
  if (page === "install") return <Install onEnter={() => navigate("home")} />;
  if (page === "shrine") return <Shrine signedIn={!!me} onEnter={() => navigate("home")} />;
  if (me === undefined)
    return (
      <div className="grid min-h-dvh place-items-center p-6" role="status" aria-label="กำลังโหลด">
        <div className="w-64">
          <img src={logo} alt="ทหารสยาม | RTA" width={720} height={276} className="h-auto w-full" />
          <div className="mt-6 flex" aria-hidden>
            {Array.from({ length: 10 }, (_, i) => <span key={i} className="chevron chevron-load" style={{ animationDelay: `${i * 90}ms` }} />)}
          </div>
        </div>
      </div>
    );
  if (!me) return <Login error={error} onDone={() => { setError(""); play("fanfare"); load(); }} />;

  const allowed = visiblePages(me);
  const current = allowed.some((p) => p.id === page) ? page : allowed[0]!.id;
  return (
    <>
    {/* อยู่นอก Shell: เปลี่ยนหน้าแล้วคำเตือนไม่เด้งซ้ำ */}
    {me.user.status !== "suspended" && <WhatsNew userId={me.user.id} onOpen={() => navigate("missions")} />}
    {me.user.status !== "suspended" && <ScoutWarning onSubmit={() => navigate("scoutcamp")} />}
    <Shell me={me} page={current} onNavigate={navigate}>
      {current === "home" && <Home me={me} onNavigate={navigate} onChanged={load} />}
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
      {current === "salary" && <SalaryPage onIdCard={() => navigate("idcard")} />}
      {current === "treasury" && <TreasuryPage onIdCard={() => navigate("idcard")} />}
      {current === "moneywatch" && <MoneyWatchPage />}
      {current === "missions" && <MissionsPage />}
      {current === "court" && <CourtPage />}
      {current === "courtdesk" && <CourtDeskPage />}
      {current === "bank" && <BankPage onProfile={() => navigate("profile")} onPrizes={() => navigate("prizes")} />}
      {current === "prizes" && <PrizesPage onProfile={() => navigate("profile")} onBank={() => navigate("bank")} />}
      {current === "gamefeed" && <GameFeed />}
      {current === "handbook" && <Handbook me={me} />}
      {current === "roster" && <Roster />}
      {current === "regiments" && <Regiments me={me} />}
      {current === "units" && <Units me={me} onChanged={load} />}
      {current === "control" && <Control />}
      {current === "overview" && <Overview />}
      {current === "members" && <Members me={me} onChanged={load} />}
      {current === "roles" && <Roles me={me} onChanged={load} />}
      {current === "idcard" && <IdCardPage me={me} onNavigate={navigate} />}
      {current === "cardcheck" && <CardCheckPage />}
      {current === "carddesk" && <CardDeskPage isOwner={me.isOwner} />}
      {current === "links" && <LinksPage me={me} onHome={() => navigate("home")} />}
      {current === "logs" && <Logs />}
    </Shell>
    </>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <FeedbackProvider>
      <AppUpdate />
      <App />
    </FeedbackProvider>
  </StrictMode>,
);
