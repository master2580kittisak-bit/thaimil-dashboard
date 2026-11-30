import type { Member, Role } from "./api";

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
    {onRemove && <button className="x" aria-label={`ถอดบทบาท ${role.name}`} onClick={onRemove}>×</button>}
  </span>
);
