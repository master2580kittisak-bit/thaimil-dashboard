import type { Log, Member, Role } from "./api";

export const STATUS = { pending: "รอเปิดใช้งาน", active: "ใช้งานได้", suspended: "ถูกระงับ" } as const;

export function Avatar({ m }: { m: Pick<Member, "discordId" | "avatar" | "name"> }) {
  return m.avatar ? (
    <img className="avatar" src={`https://cdn.discordapp.com/avatars/${m.discordId}/${m.avatar}.png?size=96`} alt="" />
  ) : (
    <span className="avatar">{m.name.slice(0, 1)}</span>
  );
}

export const Status = ({ s }: { s: Member["status"] }) => <span className={`status ${s}`}>{STATUS[s]}</span>;

export const Chip = ({ role, onRemove }: { role: Role; onRemove?: () => void }) => (
  <span className="chip" style={{ borderColor: role.color }}>
    {role.name}
    {role.teamScope ? ` (${role.teamScope})` : ""}
    {onRemove && <button className="x" aria-label={`ถอดบทบาท ${role.name}`} onClick={onRemove}>×</button>}
  </span>
);

const ACTIONS: Record<string, string> = {
  "member.register": "ลงทะเบียน",
  "member.status": "เปลี่ยนสถานะ",
  "role.assign": "มอบบทบาท",
  "role.remove": "ถอดบทบาท",
  "role.create": "สร้างบทบาท",
  "role.update": "แก้ไขบทบาท",
  "role.delete": "ลบบทบาท",
  "rank.change": "เปลี่ยนยศ",
  "owner.bootstrap": "ตั้งเจ้าของเว็บคนแรก",
  "roblox.link": "เชื่อมบัญชี Roblox",
  "roblox.unlink": "ยกเลิกการเชื่อม Roblox",
  "team.unlock": "ปลดล็อกสังกัด",
  "team.lock": "ล็อกสังกัด",
  "team.resync": "ซิงก์สังกัดซ้ำ (ค่าในแมพไม่ตรง)",
  "team.sync_failed": "ซิงก์เข้าแมพไม่สำเร็จ",
};

const describe = (l: Log) =>
  l.action === "member.status"
    ? `${STATUS[l.detail.from as keyof typeof STATUS]} → ${STATUS[l.detail.to as keyof typeof STATUS]}`
    : l.action === "rank.change"
      ? [`${l.detail.from} → ${l.detail.to}`, l.detail.reason].filter(Boolean).join(" · ")
      : [l.detail.team, l.detail.role, l.detail.roblox, l.detail.error].filter(Boolean).join(" · ");

export const LogList = ({ logs }: { logs: Log[] }) => (
  <ul className="list">
    {logs.map((l) => (
      <li key={l.id} className="card">
        <strong>{ACTIONS[l.action] ?? l.action}</strong> {describe(l)}
        <div className="muted">
          {l.actor ?? "ระบบ"}{l.target ? ` → ${l.target}` : ""} · {l.source} · {new Date(l.createdAt).toLocaleString("th-TH")}
        </div>
      </li>
    ))}
  </ul>
);
