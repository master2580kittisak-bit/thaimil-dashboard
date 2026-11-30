import { api, type Member } from "./api";

export function TeamPanel({
  member,
  teams,
  canUnlock,
  canLock,
  run,
}: {
  member: Member;
  teams: string[];
  canUnlock: (team: string) => boolean;
  canLock: (team: string) => boolean;
  run: (question: string, action: () => Promise<unknown>) => void;
}) {
  function change(team: string, unlocked: boolean) {
    const verb = unlocked ? "ปลดล็อก" : "ล็อก";
    run(`${verb} "${team}" ให้ ${member.name} (Roblox: ${member.robloxName})?`, async () => {
      const res = await api<{ error: string | null }>(`/api/members/${member.id}/teams`, "POST", { team, unlocked });
      if (res.error) throw new Error(`บันทึกคำสั่งแล้ว แต่ยังส่งเข้าแมพไม่ได้ ระบบจะลองใหม่เอง: ${res.error}`);
    });
  }

  return (
    <details>
      <summary>สังกัดในแมพ ({member.unlockedTeams?.length ?? 0} ปลดล็อก)</summary>
      <ul className="teams">
        {teams.map((team) => {
          const open = member.unlockedTeams?.includes(team) ?? false;
          const job = member.teamJobs?.find((j) => j.team === team);
          return (
            <li key={team}>
              <span className="name">{team}</span>
              <span className={`status ${open ? "active" : ""}`}>{open ? "ปลดล็อก" : "ล็อก"}</span>
              {job?.status === "pending" && (
                <span className="status pending">กำลังซิงก์: {job.unlocked ? "ปลดล็อก" : "ล็อก"}</span>
              )}
              {job?.status === "failed" && <span className="status suspended">ซิงก์ไม่สำเร็จ: {job.error}</span>}
              {canUnlock(team) && (!open || job?.status === "failed") && <button onClick={() => change(team, true)}>ปลดล็อก</button>}
              {canLock(team) && (open || job?.status === "failed") && (
                <button className="danger" onClick={() => change(team, false)}>ล็อก</button>
              )}
            </li>
          );
        })}
      </ul>
      <p className="muted">
        ค่าที่แสดงเป็นสำเนาล่าสุดที่เว็บทราบ หมายเหตุ: ล็อกสังกัดที่ผู้เล่นกำลังสังกัดอยู่จะมีผลหลังเปลี่ยนทีม
      </p>
    </details>
  );
}
