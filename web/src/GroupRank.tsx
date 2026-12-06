/** ปรับยศในกลุ่ม Roblox (อยู่ในดรอว์เออร์จัดการสมาชิก) และแผงรายชื่อยศของกลุ่ม */
import { Medal, RefreshCw, Users } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api, type Me, type Member } from "./api";
import { Badge, Button, Card, inputClass, Notice, SectionTitle, Skeleton, useFeedback, type ConfirmOptions } from "./components";
import { time } from "./shared";

interface GroupRole { id: string; name: string; rank: number; ladder: boolean }
interface GroupView { roles: GroupRole[]; fetchedAt: string | null }
type MemberGroup = { linked: false } | { linked: true; inGroup: boolean; roles: GroupRole[] };

export function GroupRankControl({
  member: m,
  busy,
  ask,
}: {
  member: Member;
  busy: boolean;
  ask: (options: ConfirmOptions, done: string, action: () => Promise<unknown>) => void;
}) {
  const [group, setGroup] = useState<GroupView | null>(null);
  const [mine, setMine] = useState<MemberGroup | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setError("");
    return Promise.all([api<GroupView>("/api/group"), api<MemberGroup>(`/api/members/${m.id}/group`)]).then(
      ([g, member]) => {
        setGroup(g);
        setMine(member);
      },
      (e) => setError(e.message),
    );
  }, [m.id]);
  useEffect(() => {
    load();
  }, [load, m.rank]);

  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Users className="size-4 text-gold" aria-hidden />
        ยศในกลุ่ม Roblox
      </h3>
      {error ? (
        <Notice tone="danger">{error}</Notice>
      ) : !group || !mine ? (
        <Skeleton className="h-10" />
      ) : !mine.linked ? (
        <p className="text-sm text-mute">สมาชิกยังไม่ได้เชื่อมบัญชี Roblox</p>
      ) : !mine.inGroup ? (
        <Notice>{m.robloxName} ยังไม่ได้เข้ากลุ่ม Roblox ต้องเข้าร่วมกลุ่มก่อนจึงปรับยศได้</Notice>
      ) : (
        <>
          <div className="mb-2 flex flex-wrap gap-1.5">
            {mine.roles.map((r) => (
              <Badge key={r.id} tone={r.ladder ? "warn" : "neutral"}>{r.name}</Badge>
            ))}
          </div>
          <select
            className={inputClass}
            aria-label={`เปลี่ยนยศในกลุ่มของ ${m.name}`}
            disabled={busy}
            value=""
            onChange={(e) => {
              const role = group.roles.find((r) => r.id === e.target.value);
              if (!role) return;
              ask(
                { title: "ปรับยศในกลุ่ม Roblox", body: `ตั้งยศของ ${m.robloxName} เป็น "${role.name}"? ยศทหารเดิมจะถูกถอด บทบาทอื่นคงเดิม` },
                "ปรับยศในกลุ่มแล้ว",
                async () => {
                  const res = await api<{ warning: string | null }>(`/api/members/${m.id}/group-rank`, "PUT", { roleId: role.id });
                  await load();
                  if (res.warning) throw new Error(res.warning);
                },
              );
            }}
          >
            <option value="">เลื่อน / ลดยศเป็น...</option>
            {group.roles.filter((r) => r.ladder && !mine.roles.some((x) => x.id === r.id)).reverse().map((r) => (
              <option key={r.id} value={r.id}>{r.name}</option>
            ))}
          </select>
        </>
      )}
    </section>
  );
}

export function GroupPanel({ me }: { me: Me }) {
  const [group, setGroup] = useState<GroupView | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { toast } = useFeedback();
  const canRefresh = me.isOwner || me.permissions.includes("group.rank");

  const load = useCallback(() => api<GroupView>("/api/group").then(setGroup, (e) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  async function refresh() {
    setBusy(true);
    setError("");
    try {
      const res = await api<{ linked: number; inGroup: number }>("/api/group/refresh", "POST");
      toast(`อัปเดตแล้ว: สมาชิกที่เชื่อม Roblox ${res.linked} คน อยู่ในกลุ่ม ${res.inGroup} คน`);
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  }

  async function syncRank1() {
    setBusy(true);
    try {
      const r = await api<{ scanned: number; needed: number; granted: number; failed: number; remaining: number; error: string | null }>("/api/admin/sync-rank1", "POST");
      toast(
        r.needed === 0
          ? `สแกน ${r.scanned} คน ทุกคนมียศแล้ว`
          : `ให้พลทหารแล้ว ${r.granted} จาก ${r.needed} คน${r.failed ? ` ไม่สำเร็จ ${r.failed}` : ""}${r.remaining ? ` เหลือ ${r.remaining} คน กดซ้ำเพื่อทำต่อ` : ""}${r.error ? ` (${r.error})` : ""}`,
        r.failed ? "error" : undefined,
      );
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setBusy(false);
  }

  return (
    <>
      <SectionTitle
        icon={Medal}
        aside={
          canRefresh && (
            <div className="flex gap-2">
              <Button icon={Users} loading={busy} onClick={syncRank1}>ซิงค์ยศพลทหาร (สมาชิกใหม่)</Button>
              <Button icon={RefreshCw} loading={busy} onClick={refresh}>รีเฟรชยศจากกลุ่ม</Button>
            </div>
          )
        }
      >
        ยศในกลุ่ม Roblox
      </SectionTitle>
      {error && <Notice tone="danger">{error}</Notice>}
      {!group ? (
        !error && <Skeleton className="h-24" />
      ) : (
        <Card className="p-4">
          {[true, false].map((ladder) => (
            <div key={String(ladder)} className={ladder ? "" : "mt-4"}>
              <h3 className="mb-2 text-xs font-medium text-mute">{ladder ? "ยศทหาร (ปรับจากเว็บได้ เรียงสูงไปต่ำ)" : "บทบาทอื่นในกลุ่ม (จัดการใน Roblox เท่านั้น)"}</h3>
              <ul className={ladder ? "grid gap-x-6 sm:grid-cols-2" : "flex flex-wrap gap-1.5"}>
                {group.roles
                  .filter((r) => r.ladder === ladder)
                  .reverse()
                  .map((r) => (
                    <li key={r.id} className={ladder ? "border-b border-white/5 py-1.5 text-sm" : ""}>
                      {ladder ? r.name : <Badge tone="neutral">{r.name}</Badge>}
                    </li>
                  ))}
              </ul>
            </div>
          ))}
          <p className="mt-3 text-xs text-mute">{group.fetchedAt ? `ดึงจากกลุ่มล่าสุด ${time(group.fetchedAt)} · อัปเดตเองทุก 6 ชั่วโมง` : "ยังไม่ได้ดึงจากกลุ่ม"}</p>
        </Card>
      )}
    </>
  );
}
