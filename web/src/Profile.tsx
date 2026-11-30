import { Clock, Gamepad2, GraduationCap, Image as ImageIcon, Lock, LockOpen, Shield } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { createPortal } from "react-dom";
// รายชื่อสังกัดชุดเดียวกับเซิร์ฟเวอร์ (ไฟล์ค่าคงที่ล้วน) จะได้ไม่ต้องแก้สองที่
import type { Block, ImageKind } from "../../src/server/services/profileOptions";
import { TEAMS } from "../../src/server/services/teams";
import type { Me } from "./api";
import { Badge, Card, cx, Notice, SectionTitle } from "./components";
import { Banner, Effects, Framed, imageUrl } from "./decor";
import { RobloxLink } from "./RobloxLink";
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
          aside={synced && <Badge tone="ok" icon={LockOpen}>ปลดล็อก {TEAMS.filter((t) => unlocked.has(t)).length}/{TEAMS.length}</Badge>}
        >
          สังกัดในแมพ
        </SectionTitle>
        {!synced && <p className="mb-3 text-sm text-mute">เชื่อมบัญชีและตรวจสถานะจากแมพเพื่อดูสังกัดที่ปลดล็อก</p>}
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {TEAMS.map((team) => {
            const open = unlocked.has(team);
            const Icon = open ? LockOpen : Lock;
            return (
              <li
                key={team}
                className={cx(
                  "flex items-center gap-3 rounded-xl border p-4 transition",
                  open ? "border-emerald-tac/35 bg-emerald-tac/10 shadow-glow" : "border-white/10 bg-panel/80 text-mute",
                )}
              >
                <span className={cx("grid size-9 shrink-0 place-items-center rounded-lg", open ? "bg-emerald-tac/20 text-emerald-tac" : "bg-white/5")}>
                  <Icon className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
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

      <Card className="relative overflow-hidden">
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
              <h2 className="break-all text-2xl font-bold">{u.name}</h2>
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
