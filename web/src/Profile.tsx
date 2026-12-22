import { ArrowRight, Check, Clock, Gamepad2, GraduationCap, Image as ImageIcon, Lock, LockOpen, Shield } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Block, ImageKind } from "../../src/server/services/profileOptions";
import type { Me } from "./api";
import { Badge, Card, cx, Notice, SectionTitle } from "./components";
import { PasskeyManager } from "./Passkey";
import { Banner, Effects, Framed, imageUrl } from "./decor";
import { TEAM_INFO, teamNames } from "./teamInfo";
import { DiscordMark } from "./Login";
import parade from "./assets/parade.webp";
import { RobloxLink } from "./RobloxLink";
import { MyScoutBadge } from "./ScoutCamp";
import { Avatar, Rank, RoleChip, StatusBadge, Timeline } from "./shared";

/** สิ่งที่เหลือก่อนบัญชีเปิดใช้งาน ทำครบแล้วระบบเปิดให้เอง */
export function Checklist({ me }: { me: Me }) {
  const steps: [string, string, boolean][] = [
    ["เชื่อมบัญชี Roblox", "ยืนยันในกล่องบัญชี Roblox ด้านล่าง", !!me.roblox],
    ["ฝึกทหารพื้นฐานในแมพให้จบ", "ฝึกจบแล้วกดตรวจสถานะจากแมพ", !!me.roblox?.trainingDone],
    ...(me.guildRequired ? [["อยู่ในเซิร์ฟเวอร์ Discord ของเรา", me.user.discordId ? "เข้าร่วมแล้วออกจากระบบและเข้าใหม่" : "ไม่สะดวกใช้ Discord ให้แจ้งทีมงานเปิดบัญชีให้ได้", !!me.user.inGuild] as [string, string, boolean]] : []),
  ];
  const next = steps.findIndex(([, , done]) => !done);
  return (
    <Card className="mt-4 p-5">
      <h3 className="font-semibold">บัญชียังไม่เปิดใช้งาน</h3>
      <p className="mt-0.5 text-sm text-mute">ทำครบแล้วระบบเปิดให้เอง หรือให้ทีมงานเปิดให้ก็ได้</p>
      <ol className="mt-4 grid gap-3 md:grid-cols-3">
        {steps.map(([title, hint, done], i) => (
          <li key={title} className={cx("flex gap-3 rounded-xl border p-3.5", i === next ? "border-sky-tac/50 bg-sky-tac/8" : "border-white/10")}>
            <span className={cx("grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold", done ? "bg-emerald-tac text-obsidian" : "bg-white/10")}>
              {done ? <Check className="size-4" aria-label="เสร็จแล้ว" /> : i + 1}
            </span>
            <span className="min-w-0 text-sm">
              <span className={cx("block font-medium", done && "text-mute")}>{title}</span>
              {!done && <span className="block text-mute">{hint}</span>}
            </span>
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function Profile({ me, onChanged, error }: { me: Me; onChanged: () => void; error?: string }) {
  const u = me.user;
  const roblox = me.roblox;
  const look = me.profile;
  const unlocked = new Set(roblox?.unlockedTeams ?? []);
  const synced = !!roblox?.syncedAt;
  const url = (kind: ImageKind) => (look.images[kind] ? imageUrl(u.id, kind, look.images[kind]) : undefined);

  const blocks: Record<Block, ReactNode> = {
    cover: url("cover") && (
      <>
        <SectionTitle icon={ImageIcon}>ปกรอง</SectionTitle>
        <Card className="overflow-hidden">
          <Banner src={url("cover")} className="max-h-64" />
        </Card>
      </>
    ),
    roblox: u.status !== "suspended" && (
      <>
        <SectionTitle icon={Gamepad2}>บัญชี Roblox</SectionTitle>
        <RobloxLink me={me} onChanged={onChanged} />
        <PasskeyManager />
        {!u.discordId && (
          <Card className="mt-3 flex flex-wrap items-center gap-3 p-5">
            <DiscordMark className="size-6 text-[#8b95ff]" />
            <div className="mr-auto min-w-48 flex-1 text-sm">
              <div className="font-semibold">ยังไม่ได้เชื่อม Discord</div>
              <div className="text-mute">เชื่อมแล้วจะใช้คำสั่งบอทและเข้าเว็บด้วย Discord ได้ บัญชีเดิมไม่หาย</div>
            </div>
            <a href="/auth/discord?link=1" className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#5865F2] px-4 text-sm font-semibold text-white transition hover:brightness-110">
              เชื่อม Discord <ArrowRight className="size-4" aria-hidden />
            </a>
          </Card>
        )}
      </>
    ),
    teams: (
      <>
        <SectionTitle
          icon={Shield}
          aside={synced && <Badge tone="ok" icon={LockOpen}>ปลดล็อก {teamNames().filter((t) => unlocked.has(t)).length}/{teamNames().length}</Badge>}
        >
          สังกัดในแมพ
        </SectionTitle>
        {!synced && <p className="mb-3 text-sm text-mute">เชื่อมบัญชีและตรวจสถานะจากแมพเพื่อดูสังกัดที่ปลดล็อก</p>}
        <ul className="stagger grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-3 xl:grid-cols-4">
          {teamNames().map((team) => {
            const open = unlocked.has(team);
            const Icon = open ? LockOpen : Lock;
            const color = TEAM_INFO[team]?.color ?? "#e4bb5b";
            return (
              <li
                key={team}
                className={cx("card flex flex-col gap-2 overflow-hidden p-3.5 transition duration-300 sm:flex-row sm:items-center sm:gap-3", open ? "hover:-translate-y-1" : "text-mute opacity-70")}
                style={open ? { borderColor: `${color}88`, boxShadow: `0 14px 34px -22px ${color}` } : undefined}
              >
                {open && <span className="pointer-events-none absolute -left-6 -top-8 size-24 rounded-full opacity-30 blur-2xl" style={{ background: color }} aria-hidden />}
                <span className="relative grid size-9 shrink-0 place-items-center rounded-xl" style={open ? { background: `${color}33`, color: "#fff" } : { background: "rgb(255 255 255 / 0.05)" }}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="relative min-w-0">
                  <span className="block text-sm font-medium leading-snug">{team}</span>
                  <span className={cx("text-xs", open ? "text-emerald-tac" : "text-mute/70")}>{open ? "ปลดล็อกแล้ว" : "ยังล็อก"}</span>
                </span>
              </li>
            );
          })}
        </ul>
      </>
    ),
    history: (
      <>
        <SectionTitle icon={Clock}>ประวัติของคุณ</SectionTitle>
        <Card className="p-5">
          <Timeline logs={me.history} />
        </Card>
      </>
    ),
  };

  return (
    <>
      {/* พื้นหลังของเจ้าของโปรไฟล์ หรี่ลงให้ตัวหนังสือยังอ่านง่าย */}
      {/* ต้องวางที่ body: อนิเมชันของ <main> ทำให้ position:fixed อ้างอิงกล่องหน้าแทนจอ */}
      {url("background") && createPortal(
        <div className="pointer-events-none fixed inset-0 -z-10 lg:left-24" aria-hidden>
          <img src={url("background")} alt="" className="size-full object-cover opacity-35" />
          <div className="absolute inset-0 bg-obsidian/50" />
        </div>,
        document.body,
      )}

      <Card className="orbit overflow-hidden">
        {url("banner") ? <Banner src={url("banner")} className="h-36 sm:h-52" /> : <Banner src={parade} className="h-32 object-[50%_42%] sm:h-44" />}
        <Effects effect={look.effect} />
        <div className={"relative -mt-14 flex flex-col items-center gap-5 p-6 text-center sm:flex-row sm:items-start sm:text-left"}>
          <Framed frame={look.frame}>
            <Avatar m={u} className={cx("size-24 text-3xl", look.frame === "none" && "ring-2 !ring-gold/50")} />
          </Framed>
          {/* ให้ตัวหนังสืออยู่ใต้รูปปก มีแค่รูปโปรไฟล์ที่คร่อมขอบ */}
          <div className={"min-w-0 flex-1 sm:pt-12"}>
            <div className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
              <h2 className="text-gradient break-all text-2xl font-bold sm:text-3xl">{u.name}</h2>
              <StatusBadge s={u.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 sm:justify-start">
              <Rank name={u.rank} />
              {u.discordId && <span className="font-mono text-xs text-mute">ID {u.discordId}</span>}
              <span className="text-xs text-mute">สมัครเมื่อ {new Date(u.createdAt).toLocaleDateString("th-TH")}</span>
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5 sm:justify-start">
              {me.roles.map((r) => (
                <RoleChip key={`${r.id}${r.teamScope}`} role={r} />
              ))}
            </div>
            <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
              <MyScoutBadge />
              {me.student && <Badge tone="warn" icon={GraduationCap}>นักเรียนเตรียมฝึก {me.student}</Badge>}
              <Badge tone={roblox ? "ok" : "neutral"} icon={Gamepad2}>{roblox ? `Roblox: ${roblox.username}` : "ยังไม่เชื่อม Roblox"}</Badge>
              <Badge tone={synced && roblox!.trainingDone ? "ok" : "warn"} icon={GraduationCap}>
                {!synced ? "ยังไม่ได้ตรวจการฝึก" : roblox!.trainingDone ? "ฝึกจบแล้ว" : "ยังไม่พบว่าฝึกจบ"}
              </Badge>
            </div>
          </div>
        </div>
      </Card>

      {error && <Notice tone="danger">{error}</Notice>}
      {u.status === "pending" && <Checklist me={me} />}
      {u.status === "active" && me.guildRequired && u.discordId && !u.inGuild && <Notice>ยังไม่พบคุณในเซิร์ฟเวอร์ Discord ของเรา เข้าร่วมแล้วออกจากระบบและเข้าใหม่</Notice>}
      {u.status === "suspended" && <Notice tone="danger">บัญชีของคุณถูกระงับ กรุณาติดต่อทีมงาน</Notice>}

      {look.layout.map((block) => (
        <Fragment key={block}>{blocks[block]}</Fragment>
      ))}
    </>
  );
}
