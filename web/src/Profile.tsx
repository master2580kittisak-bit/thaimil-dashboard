import { Clock, Gamepad2, GraduationCap, Lock, LockOpen, Shield } from "lucide-react";
// รายชื่อสังกัดชุดเดียวกับเซิร์ฟเวอร์ (ไฟล์ค่าคงที่ล้วน) จะได้ไม่ต้องแก้สองที่
import { TEAMS } from "../../src/server/services/teams";
import type { Me } from "./api";
import { Badge, Card, cx, Notice, SectionTitle } from "./components";
import { RobloxLink } from "./RobloxLink";
import { Avatar, Rank, RoleChip, StatusBadge, Timeline } from "./shared";

export function Profile({ me, onChanged }: { me: Me; onChanged: () => void }) {
  const u = me.user;
  const roblox = me.roblox;
  const unlocked = new Set(roblox?.unlockedTeams ?? []);
  const synced = !!roblox?.syncedAt;

  return (
    <>
      <Card className="relative overflow-hidden">
        <div className="radar absolute inset-0" aria-hidden />
        <div className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-olive via-emerald-tac to-gold" aria-hidden />
        <div className="relative flex flex-col items-center gap-5 p-6 text-center sm:flex-row sm:text-left">
          <Avatar m={u} className="size-24 text-3xl ring-2 !ring-gold/50" />
          <div className="min-w-0 flex-1">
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

      {u.status !== "suspended" && (
        <>
          <SectionTitle icon={Gamepad2}>บัญชี Roblox</SectionTitle>
          <RobloxLink me={me} onChanged={onChanged} />
        </>
      )}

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
                open ? "border-emerald-tac/35 bg-emerald-tac/10 shadow-glow" : "border-white/10 bg-panel/60 text-mute",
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

      <SectionTitle icon={Clock}>ประวัติของคุณ</SectionTitle>
      <Card className="p-5">
        <Timeline logs={me.history} />
      </Card>
    </>
  );
}
