import { Clock, Gamepad2, GraduationCap, Image as ImageIcon, Lock, LockOpen, Shield } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Block, ImageKind } from "../../src/server/services/profileOptions";
import type { Me } from "./api";
import { Badge, Card, cx, Notice, SectionTitle } from "./components";
import { Banner, Effects, Framed, imageUrl } from "./decor";
import { TEAM_INFO, teamNames } from "./teamInfo";
import { RobloxLink } from "./RobloxLink";
import { MyScoutBadge } from "./ScoutCamp";
import { Avatar, Rank, RoleChip, StatusBadge, Timeline } from "./shared";

export function Profile({ me, onChanged }: { me: Me; onChanged: () => void }) {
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
            const color = TEAM_INFO[team]?.color ?? "#4cc9ff";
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
        <div className="pointer-events-none fixed inset-0 -z-10 lg:left-64" aria-hidden>
          <img src={url("background")} alt="" className="size-full object-cover opacity-35" />
          <div className="absolute inset-0 bg-obsidian/50" />
        </div>,
        document.body,
      )}

      <Card className="orbit overflow-hidden">
        {url("banner") ? <Banner src={url("banner")} className="h-36 sm:h-52" /> : <div className="radar absolute inset-0" aria-hidden />}
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-olive via-emerald-tac to-gold" aria-hidden />
        <Effects effect={look.effect} />
        <div className={cx("relative flex flex-col items-center gap-5 p-6 text-center sm:flex-row sm:text-left", url("banner") && "-mt-12 sm:items-end")}>
          <Framed frame={look.frame}>
            <Avatar m={u} className={cx("size-24 text-3xl", look.frame === "none" && "ring-2 !ring-gold/50")} />
          </Framed>
          {/* ให้ตัวหนังสืออยู่ใต้รูปปก มีแค่รูปโปรไฟล์ที่คร่อมขอบ */}
          <div className={cx("min-w-0 flex-1", url("banner") && "sm:pt-12")}>
            <div className="flex flex-wrap items-center justify-center gap-3 sm:justify-start">
              <h2 className="text-gradient break-all text-3xl font-bold">{u.name}</h2>
              <StatusBadge s={u.status} />
            </div>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-4 sm:justify-start">
              <Rank name={u.rank} />
              <span className="font-mono text-xs text-mute">ID {u.discordId}</span>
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

      {u.status === "pending" && <Notice>บัญชีรอเปิดใช้งาน: เชื่อมบัญชี Roblox และฝึกทหารพื้นฐานในแมพให้จบ หรือรอทีมงานเปิดให้</Notice>}
      {me.guildRequired && !u.inGuild && <Notice>ยังไม่พบคุณในเซิร์ฟเวอร์ Discord ของเรา เข้าร่วมแล้วออกจากระบบและเข้าใหม่</Notice>}
      {u.status === "suspended" && <Notice tone="danger">บัญชีของคุณถูกระงับ กรุณาติดต่อทีมงาน</Notice>}

      {look.layout.map((block) => (
        <Fragment key={block}>{blocks[block]}</Fragment>
      ))}
    </>
  );
}
