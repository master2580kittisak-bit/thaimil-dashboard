/** ในแมพ: ล็อกโซนลานฝึก และประกาศกลางจอ */
import { History, Lock, LockOpen, RadioTower, RefreshCw, Send } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ANNOUNCE_MAX, ANNOUNCE_MIN, ANNOUNCE_SECONDS, DEFAULT_LOCK_MINUTES, LOCK_MINUTES } from "../../src/server/services/stageOptions";
import { api } from "./api";
import { Badge, Button, Card, cx, Empty, inputClass, Notice, SectionTitle, SkeletonRows, useFeedback } from "./components";
import { time } from "./shared";

interface Overview {
  enabled: boolean;
  canAnnounce: boolean;
  canZone: boolean;
  zones: { id: string; name: string; lock: { by: string | null; until: string; trainingId: number | null; training: string | null } | null }[];
  trainings: { id: number; title: string; startsAt: string; applicants: number; unlinked: number }[];
  students: number;
  announcements: { id: number; text: string; sentAt: string; by: string | null }[];
  sync: { pushedAt: string | null; error: string | null; pending: boolean };
}

function useStage() {
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(
    () =>
      api<Overview>("/api/stage").then(
        (r) => {
          setData(r);
          setError("");
        },
        (e) => setError(e.message),
      ),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  return { data, error, load };
}

const NOT_SENT = "บันทึกแล้ว แต่ยังส่งเข้าแมพไม่สำเร็จ ระบบจะลองใหม่เอง";

function SyncBar({ data, reload }: { data: Overview; reload: () => Promise<void> }) {
  const { toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  const { sync } = data;
  const resend = async () => {
    setBusy(true);
    try {
      const r = await api<{ synced: boolean }>("/api/stage/resend", "POST");
      toast(r.synced ? "ส่งสถานะเข้าแมพแล้ว" : "ยังส่งไม่สำเร็จ ลองใหม่อีกครั้ง", r.synced ? "ok" : "error");
      await reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Card className="flex flex-wrap items-center gap-3 p-4 text-sm">
        <Badge tone={sync.error ? "danger" : sync.pending ? "warn" : "ok"}>
          {sync.error ? "ส่งเข้าแมพไม่สำเร็จ" : sync.pending ? "รอส่งเข้าแมพ" : "แมพตรงกับเว็บ"}
        </Badge>
        <span className="text-mute">นักเรียนที่ติดป้ายในเกม {data.students} คน{sync.pushedAt && ` · ส่งล่าสุด ${time(sync.pushedAt)}`}</span>
        <Button className="ml-auto" icon={RefreshCw} loading={busy} disabled={!data.enabled} onClick={resend}>ส่งซ้ำ</Button>
      </Card>
      {!data.enabled && <Notice>ยังไม่ได้ตั้งค่า ROBLOX_API_KEY จึงส่งเข้าแมพไม่ได้</Notice>}
      {sync.error && <Notice tone="danger">{sync.error}</Notice>}
    </>
  );
}

function ZoneCard({ zone, data, reload }: { zone: Overview["zones"][number]; data: Overview; reload: () => Promise<void> }) {
  const { toast, confirm } = useFeedback();
  const [minutes, setMinutes] = useState<number>(DEFAULT_LOCK_MINUTES);
  const [trainingId, setTrainingId] = useState("");
  const [busy, setBusy] = useState(false);
  const selected = data.trainings.find((t) => String(t.id) === trainingId);
  const lock = zone.lock;

  const send = async (action: "lock" | "unlock", body: object | undefined, done: string) => {
    setBusy(true);
    try {
      const r = await api<{ synced: boolean }>(`/api/stage/zones/${zone.id}/${action}`, "POST", body);
      toast(r.synced ? done : NOT_SENT, r.synced ? "ok" : "error");
      await reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await confirm({
      title: `ล็อก${zone.name}`,
      body: `คนนอกจะถูกย้ายออกจากลานทันที เป็นเวลา ${minutes} นาที (ครูฝึก กรมยุทธ และผู้เข้าฝึกที่เชื่อม Roblox แล้วเข้าได้)`,
      confirmLabel: lock ? "เปลี่ยนการล็อก" : "ล็อกโซน",
      danger: true,
    });
    if (ok !== null) await send("lock", { minutes, trainingId: selected?.id ?? null }, "ล็อกโซนแล้ว");
  };

  return (
    <Card className={cx("p-5", lock && "!border-danger/50")}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="mr-auto text-base font-semibold">{zone.name}</h3>
        <Badge tone={lock ? "danger" : "ok"} icon={lock ? Lock : LockOpen}>{lock ? "ล็อกอยู่" : "เปิดให้เข้า"}</Badge>
      </div>
      {lock && (
        <div className="mt-3 rounded-2xl border border-danger/30 bg-danger/10 p-3 text-sm">
          <div>ปลดเองเวลา {time(lock.until)}</div>
          <div className="text-mute">
            {lock.training ? `สำหรับ: ${lock.training}` : "สำหรับการฝึกทุกรอบในช่วงเวลานี้"}
            {lock.by && ` · โดย ${lock.by}`}
          </div>
          <Button className="mt-3 w-full sm:w-auto" icon={LockOpen} loading={busy} disabled={!data.enabled} onClick={() => send("unlock", undefined, "ปลดล็อกแล้ว")}>
            ปลดล็อกเดี๋ยวนี้
          </Button>
        </div>
      )}
      <form onSubmit={submit} className="mt-4 space-y-3">
        <label className="block text-sm">
          <span className="mb-1 block text-mute">ผู้เข้าฝึกที่เข้าลานได้</span>
          <select className={inputClass} value={selected ? trainingId : ""} onChange={(e) => setTrainingId(e.target.value)}>
            <option value="">ทุกการฝึกในช่วงเวลาที่ล็อก</option>
            {data.trainings.map((t) => (
              <option key={t.id} value={t.id}>{t.title} · {time(t.startsAt)} · {t.applicants} คน</option>
            ))}
          </select>
        </label>
        {selected && selected.unlinked > 0 && <Notice>ผู้สมัคร {selected.unlinked} คนยังไม่เชื่อมบัญชี Roblox เกมจะนับเป็นคนนอก</Notice>}
        <fieldset>
          <legend className="mb-1 text-sm text-mute">ระยะเวลา</legend>
          <div className="grid grid-cols-5 gap-1.5">
            {LOCK_MINUTES.map((m) => (
              <Button key={m} variant={m === minutes ? "primary" : "secondary"} aria-pressed={m === minutes} className="!min-h-11 !px-1" onClick={() => setMinutes(m)}>
                {m} น.
              </Button>
            ))}
          </div>
        </fieldset>
        <Button type="submit" variant="danger" icon={Lock} loading={busy} disabled={!data.enabled} className="!min-h-11 w-full">
          {lock ? "เปลี่ยนการล็อก / ต่อเวลา" : "ล็อกโซน"}
        </Button>
      </form>
    </Card>
  );
}

export function ZoneLock() {
  const { data, error, load } = useStage();
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <SkeletonRows rows={4} />;
  if (!data.canZone) return <Empty>ล็อกโซนได้เฉพาะครูฝึก กรมยุทธศึกษาทหารบก หรือลำดับ 800 ขึ้นไป</Empty>;
  return (
    <>
      <SyncBar data={data} reload={load} />
      <SectionTitle icon={Lock} aside={<Button variant="ghost" icon={RefreshCw} onClick={load}>รีเฟรช</Button>}>ลานฝึก</SectionTitle>
      <div className="grid gap-4 md:grid-cols-2">
        {data.zones.map((z) => <ZoneCard key={z.id} zone={z} data={data} reload={load} />)}
      </div>
      <p className="mt-4 text-sm text-mute">ผู้เล่นที่กำลังฝึกทหารใหม่กับครูฝึก AI จะไม่ถูกย้ายออก</p>
    </>
  );
}

export function GameAnnounce() {
  const { data, error, load } = useStage();
  const { toast, confirm } = useFeedback();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!data) return <SkeletonRows rows={4} />;
  if (!data.canAnnounce) return <Empty>ประกาศในแมพได้เฉพาะครูฝึก หรือลำดับ 500 ขึ้นไป</Empty>;
  const clean = text.replace(/\s+/g, " ").trim();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await confirm({ title: "ประกาศเข้าแมพ", body: `ผู้เล่นทุกคนในเซิร์ฟเวอร์ที่เปิดอยู่จะเห็นกลางจอ ${ANNOUNCE_SECONDS} วินาที: "${clean}"`, confirmLabel: "ประกาศ" });
    if (ok === null) return;
    setBusy(true);
    try {
      await api("/api/stage/announce", "POST", { text: clean });
      toast("ส่งประกาศแล้ว เซิร์ฟเวอร์ที่เปิดอยู่จะแสดงภายในไม่กี่วินาที");
      setText("");
      await load();
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {!data.enabled && <Notice>ยังไม่ได้ตั้งค่า ROBLOX_API_KEY จึงส่งเข้าแมพไม่ได้</Notice>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <form onSubmit={submit} className="space-y-3">
            <label className="block text-sm">
              <span className="mb-1 flex justify-between text-mute">
                <span>ข้อความประกาศ</span>
                <span className="font-mono">{clean.length}/{ANNOUNCE_MAX}</span>
              </span>
              <textarea className={cx(inputClass, "min-h-28 resize-y")} maxLength={ANNOUNCE_MAX} value={text} onChange={(e) => setText(e.target.value)} placeholder="เช่น รวมพลลานหน้ากรมยุทธ เวลา 20.00 น." />
            </label>
            <Button type="submit" variant="gold" icon={Send} loading={busy} disabled={!data.enabled || clean.length < ANNOUNCE_MIN} className="!min-h-11 w-full">
              ประกาศในแมพ
            </Button>
            <p className="text-xs text-mute">เห็นเฉพาะคนที่เล่นอยู่ตอนนี้ ข้อความผ่านตัวกรองของ Roblox ก่อนแสดง</p>
          </form>
        </Card>
        <Card className="flex flex-col p-5">
          <div className="mb-3 text-sm text-mute">ตัวอย่างบนจอผู้เล่น</div>
          <div className="grid flex-1 place-items-center rounded-2xl border border-white/10 bg-obsidian/60 p-4">
            <div className="w-full max-w-sm overflow-hidden rounded-xl border border-gold/50 bg-panel text-center">
              <div className="flex items-center justify-center gap-2 bg-gold/15 px-3 py-1.5 text-xs font-semibold text-gold">
                <RadioTower className="size-3.5" aria-hidden />ประกาศจากกองบัญชาการ
              </div>
              <p className="break-words px-4 py-3 text-base font-semibold">{clean || "ข้อความของคุณจะอยู่ตรงนี้"}</p>
              <div className="h-1 bg-gold" />
            </div>
          </div>
        </Card>
      </div>
      <SectionTitle icon={History}>ประกาศล่าสุด</SectionTitle>
      {data.announcements.length === 0 ? (
        <Empty>ยังไม่เคยประกาศ</Empty>
      ) : (
        <Card className="divide-y divide-white/10">
          {data.announcements.map((a) => (
            <div key={a.id} className="px-4 py-3">
              <div className="break-words text-sm">{a.text}</div>
              <div className="text-xs text-mute">{a.by ?? "-"} · {time(a.sentAt)}</div>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}
