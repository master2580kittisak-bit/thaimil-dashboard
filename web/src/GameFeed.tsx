/** บันทึกในเกม: ใครสังหารใคร ใครถูกใส่กุญแจมือ และใครเข้า-ออกเกม (สดจากแมพ) */
import { Crosshair, DoorOpen, ExternalLink, Handshake, Link2, ListFilter, Radio, Search, Server, Skull, Trophy, Unlock, Users, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "./api";
import { Badge, Button, Card, CountUp, cx, Empty, inputClass, Notice, SectionTitle, Segmented, SkeletonRows, useFeedback } from "./components";
import { fromNow, time } from "./shared";

type Kind = "kill" | "arrest" | "release" | "join" | "leave";
type Filter = "all" | "fight" | "police" | "presence";

interface FeedItem {
  id: number;
  kind: Kind;
  jobId: string;
  actorId: string | null;
  actorName: string | null;
  actorTeam: string | null;
  targetId: string | null;
  targetName: string | null;
  targetTeam: string | null;
  detail: { weapon?: string; area?: string; distance?: number; seconds?: number; headshot?: boolean } | null;
  at: string;
}
interface Overview {
  servers: { jobId: string; players: { id: string; name: string; team?: string }[]; seenAt: string }[];
  online: number;
  today: { kills: number; arrests: number; joins: number; players: number };
  topKillers: { id: string; name: string; count: number }[];
  topArrests: { id: string; name: string; count: number }[];
  activity24h: number[];
  discord: { ready: boolean; canSetup: boolean; guildId: string | null; channels: { kill: string | null; arrest: string | null; presence: string | null } | null };
}

const FILTERS = [
  ["all", "ทั้งหมด", ListFilter],
  ["fight", "การสังหาร", Skull],
  ["police", "การจับกุม", Link2],
  ["presence", "เข้า-ออก", DoorOpen],
] as const;

const KIND: Record<Kind, { icon: LucideIcon; tone: string; verb: string }> = {
  kill: { icon: Skull, tone: "text-danger bg-danger/12 border-danger/30", verb: "สังหาร" },
  arrest: { icon: Link2, tone: "text-sky-tac bg-sky-tac/12 border-sky-tac/30", verb: "ใส่กุญแจมือ" },
  release: { icon: Unlock, tone: "text-emerald-tac bg-emerald-tac/12 border-emerald-tac/30", verb: "ปล่อยตัว" },
  join: { icon: DoorOpen, tone: "text-emerald-tac bg-emerald-tac/12 border-emerald-tac/30", verb: "เข้าเกม" },
  leave: { icon: DoorOpen, tone: "text-mute bg-white/[0.05] border-white/10", verb: "ออกจากเกม" },
};

const duration = (s: number) => {
  if (s < 60) return `${s} วินาที`;
  const m = Math.round(s / 60);
  return m < 60 ? `${m} นาที` : `${Math.floor(m / 60)} ชม. ${m % 60} นาที`;
};

const clock = (iso: string) => new Date(iso).toLocaleTimeString("th-TH", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

function Who({ name, team }: { name: string | null; team: string | null }) {
  return (
    <span className="font-semibold text-ink">
      {name ?? "ไม่ทราบชื่อ"}
      {team && <span className="ml-1 text-xs font-normal text-mute">({team})</span>}
    </span>
  );
}

function Row({ item, fresh }: { item: FeedItem; fresh: boolean }) {
  const k = KIND[item.kind];
  const d = item.detail ?? {};
  const extra: string[] = [];
  if (item.kind === "kill") {
    if (d.weapon) extra.push(`อาวุธ ${d.weapon}`);
    if (d.distance != null) extra.push(`ระยะ ${Math.round(d.distance)} ม.`);
    if (d.headshot) extra.push("เข้าหัว");
  }
  if (item.kind === "release" && d.seconds != null) extra.push(`ถูกคุม ${duration(d.seconds)}`);
  if (item.kind === "leave" && d.seconds != null) extra.push(`อยู่ในเกม ${duration(d.seconds)}`);
  if (d.area) extra.push(`ที่ ${d.area}`);
  const solo = item.kind === "join" || item.kind === "leave";
  return (
    <li className={cx("flex items-start gap-3 rounded-2xl border border-white/[0.06] bg-panel/70 px-4 py-3", fresh && "feed-in")}>
      <span className={cx("mt-0.5 grid size-10 shrink-0 place-items-center rounded-xl border", k.tone)}>
        <k.icon className={cx("size-5", item.kind === "leave" && "-scale-x-100")} aria-hidden />
      </span>
      <div className="min-w-0 flex-1 text-sm leading-relaxed">
        <p>
          <Who name={item.actorName} team={item.actorTeam} /> <span className="text-mute">{k.verb}</span>
          {!solo && (
            <>
              {" "}
              <Who name={item.targetName} team={item.targetTeam} />
            </>
          )}
        </p>
        {extra.length > 0 && <p className="text-xs text-mute">{extra.join(" · ")}</p>}
      </div>
      <time dateTime={item.at} title={time(item.at)} className="shrink-0 font-mono text-xs text-mute">
        {clock(item.at)}
      </time>
    </li>
  );
}

function Stat({ icon: Icon, label, value, live }: { icon: LucideIcon; label: string; value: number; live?: boolean }) {
  return (
    <Card className="relative overflow-hidden p-4">
      <div className="flex items-center gap-2 text-xs text-mute">
        <Icon className="size-4 text-sky-tac" aria-hidden />
        {label}
        {live && <span className="live-dot ml-auto" aria-label="สด" />}
      </div>
      <p className="mt-2 font-display text-3xl font-bold tabular-nums">
        <CountUp value={value} />
      </p>
    </Card>
  );
}

function Activity({ data }: { data: number[] }) {
  const max = Math.max(1, ...data);
  return (
    <Card className="p-4">
      <div className="mb-3 flex items-center justify-between text-xs text-mute">
        <span>การปะทะและจับกุม 24 ชั่วโมงล่าสุด</span>
        <span>รวม {data.reduce((a, b) => a + b, 0)}</span>
      </div>
      <div className="flex h-24 items-end gap-1" role="img" aria-label="กราฟกิจกรรมรายชั่วโมง">
        {data.map((v, i) => (
          <span
            key={i}
            title={`${23 - i === 0 ? "ชั่วโมงนี้" : `${23 - i} ชม. ก่อน`}: ${v}`}
            className="bar-rise flex-1 rounded-t bg-gradient-to-t from-sky-tac/40 to-sky-tac"
            style={{ height: `${Math.max(4, (v / max) * 100)}%`, animationDelay: `${i * 20}ms`, opacity: v ? 1 : 0.25 }}
          />
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-mute">
        <span>24 ชม. ก่อน</span>
        <span>ตอนนี้</span>
      </div>
    </Card>
  );
}

function Top({ title, icon: Icon, rows, unit }: { title: string; icon: LucideIcon; rows: Overview["topKillers"]; unit: string }) {
  return (
    <Card className="p-4">
      <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
        <Icon className="size-4 text-gold" aria-hidden />
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className="py-3 text-sm text-mute">วันนี้ยังไม่มี</p>
      ) : (
        <ol className="space-y-1.5">
          {rows.map((r, i) => (
            <li key={r.id} className="flex items-center gap-2 text-sm">
              <span className={cx("grid size-6 place-items-center rounded-lg text-xs font-bold", i === 0 ? "bg-gold text-obsidian" : "bg-white/[0.06] text-mute")}>{i + 1}</span>
              <span className="min-w-0 flex-1 truncate">{r.name}</span>
              <span className="font-mono text-xs text-mute">
                {r.count} {unit}
              </span>
            </li>
          ))}
        </ol>
      )}
    </Card>
  );
}

function DiscordCard({ data, reload }: { data: Overview; reload: () => void }) {
  const { toast, confirm } = useFeedback();
  const [busy, setBusy] = useState(false);
  const { discord } = data;
  const link = (id: string | null) => (id && discord.guildId ? `https://discord.com/channels/${discord.guildId}/${id}` : null);
  const setup = async () => {
    const ok = await confirm({
      title: "ตั้งห้องบันทึกใน Discord",
      body: "บอทจะสร้างหมวด 📡 บันทึกในเกม และ 3 ห้อง (สังหาร จับกุม เข้า-ออก) ที่ทุกคนอ่านได้แต่พิมพ์ไม่ได้ ถ้ามีห้องอยู่แล้วจะใช้ห้องเดิม",
      confirmLabel: "ตั้งห้อง",
    });
    if (ok === null) return;
    setBusy(true);
    try {
      await api("/api/feed/discord-setup", "POST");
      toast("ตั้งห้องใน Discord แล้ว");
      reload();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const rooms = [
    ["☠️ บันทึกการสังหาร", discord.channels?.kill ?? null],
    ["🔗 บันทึกการจับกุม", discord.channels?.arrest ?? null],
    ["🚪 เข้า-ออกเกม", discord.channels?.presence ?? null],
  ] as const;
  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center gap-2">
        <Radio className="size-4 text-sky-tac" aria-hidden />
        <h3 className="text-sm font-semibold">ห้องแจ้งใน Discord</h3>
        <span className="ml-auto">{discord.ready ? <Badge tone="ok">ส่งอยู่</Badge> : <Badge tone="warn">ยังไม่ตั้ง</Badge>}</span>
      </div>
      <ul className="space-y-1 text-sm">
        {rooms.map(([name, id]) => {
          const href = link(id);
          return (
            <li key={name} className="flex items-center justify-between gap-2">
              <span className={href ? "" : "text-mute"}>{name}</span>
              {href && (
                <a href={href} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-sky-tac hover:underline">
                  เปิด <ExternalLink className="size-3" aria-hidden />
                </a>
              )}
            </li>
          );
        })}
      </ul>
      <p className="mt-2 text-xs text-mute">ห้องเหล่านี้เป็นห้องประกาศ ทุกคนอ่านได้ แต่พิมพ์ไม่ได้</p>
      {discord.canSetup && (
        <Button className="mt-3 w-full" variant={discord.ready ? "secondary" : "primary"} loading={busy} onClick={setup}>
          {discord.ready ? "ตั้งสิทธิ์ห้องใหม่" : "สร้างห้องใน Discord"}
        </Button>
      )}
    </Card>
  );
}

export function GameFeed() {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [items, setItems] = useState<FeedItem[] | null>(null);
  const [more, setMore] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loadingMore, setLoadingMore] = useState(false);
  const seen = useRef<Set<number>>(new Set());
  const [fresh, setFresh] = useState<Set<number>>(new Set());

  const params = useCallback(
    (before?: number) => {
      const p = new URLSearchParams();
      if (filter !== "all") p.set("kind", filter);
      if (query) p.set("q", query);
      if (before) p.set("before", String(before));
      const s = p.toString();
      return `/api/feed${s ? `?${s}` : ""}`;
    },
    [filter, query],
  );

  const loadOverview = useCallback(() => api<Overview>("/api/feed/overview").then(setOverview, (e) => setError(e.message)), []);

  // โหลดใหม่: ของที่ไม่เคยเห็นจะเลื่อนเข้ามา
  const refresh = useCallback(
    (reset: boolean) =>
      api<{ items: FeedItem[]; more: boolean }>(params()).then(
        (r) => {
          const novel = reset ? new Set<number>() : new Set(r.items.filter((i) => !seen.current.has(i.id)).map((i) => i.id));
          r.items.forEach((i) => seen.current.add(i.id));
          setFresh(novel);
          setItems((old) => {
            if (reset || !old) {
              setMore(r.more);
              return r.items;
            }
            const ids = new Set(r.items.map((i) => i.id));
            return [...r.items, ...old.filter((i) => !ids.has(i.id) && i.id < (r.items.at(-1)?.id ?? 0))];
          });
          setError("");
        },
        (e) => setError(e.message),
      ),
    [params],
  );

  useEffect(() => {
    setItems(null);
    seen.current = new Set();
    refresh(true);
  }, [refresh]);
  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  // อัปเดตเองทุก 10 วินาทีตอนเปิดแท็บนี้อยู่
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      refresh(false);
      loadOverview();
    };
    const t = setInterval(tick, 10_000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh, loadOverview]);

  const loadMore = async () => {
    if (!items?.length) return;
    setLoadingMore(true);
    try {
      const r = await api<{ items: FeedItem[]; more: boolean }>(params(items.at(-1)!.id));
      r.items.forEach((i) => seen.current.add(i.id));
      setItems((old) => [...(old ?? []), ...r.items]);
      setMore(r.more);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoadingMore(false);
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setQuery(search.trim());
  };

  return (
    <>
      <div className="feed-hero relative overflow-hidden rounded-3xl border border-white/[0.07] p-5 sm:p-6">
        <div className="relative flex flex-wrap items-center gap-3">
          <span className="grid size-12 place-items-center rounded-2xl bg-sky-tac/15 text-sky-tac">
            <Crosshair className="size-6" aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-2xl font-bold tracking-wide">ศูนย์ติดตามสนามรบ</h2>
            <p className="text-sm text-mute">ส่งตรงจากแมพ ทหารสยาม | RTA อัปเดตเองทุก 10 วินาที</p>
          </div>
          <span className="ml-auto inline-flex items-center gap-2 rounded-full border border-emerald-tac/30 bg-emerald-tac/10 px-3 py-1 text-xs text-emerald-tac">
            <span className="live-dot" aria-hidden /> สด
          </span>
        </div>
      </div>

      {error && <Notice tone="danger">{error}</Notice>}

      {overview ? (
        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat icon={Users} label="ออนไลน์ตอนนี้" value={overview.online} live />
          <Stat icon={Skull} label="การสังหารวันนี้" value={overview.today.kills} />
          <Stat icon={Link2} label="การจับกุมวันนี้" value={overview.today.arrests} />
          <Stat icon={Handshake} label="ผู้เล่นวันนี้" value={overview.today.players} />
        </div>
      ) : (
        <div className="mt-4">
          <SkeletonRows rows={1} />
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_20rem]">
        <section aria-label="รายการบันทึก" className="min-w-0">
          {overview && <Activity data={overview.activity24h} />}
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Segmented label="ประเภทบันทึก" items={FILTERS} value={filter} onChange={setFilter} />
            <form onSubmit={submit} className="relative ml-auto min-w-48 flex-1 sm:max-w-64" role="search">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-mute" aria-hidden />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ค้นหาชื่อผู้เล่น" aria-label="ค้นหาชื่อผู้เล่น" className={cx(inputClass, "pl-9")} />
            </form>
          </div>
          <div className="mt-3">
            {items === null ? (
              <SkeletonRows rows={6} />
            ) : items.length === 0 ? (
              <Empty>{query ? `ไม่พบบันทึกของ "${query}"` : "ยังไม่มีบันทึกจากในเกม"}</Empty>
            ) : (
              <>
                <ul className="space-y-2" aria-live="polite">
                  {items.map((i) => <Row key={i.id} item={i} fresh={fresh.has(i.id)} />)}
                </ul>
                {more && (
                  <Button className="mt-3 w-full" loading={loadingMore} onClick={loadMore}>
                    โหลดเพิ่ม
                  </Button>
                )}
              </>
            )}
          </div>
        </section>

        <aside className="space-y-4">
          {overview && (
            <>
              <DiscordCard data={overview} reload={loadOverview} />
              <Top title="สังหารมากสุดวันนี้" icon={Trophy} rows={overview.topKillers} unit="ครั้ง" />
              <Top title="จับกุมมากสุดวันนี้" icon={Link2} rows={overview.topArrests} unit="ครั้ง" />
              <Card className="p-4">
                <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                  <Server className="size-4 text-sky-tac" aria-hidden />
                  เซิร์ฟเวอร์ที่เปิดอยู่ ({overview.servers.length})
                </h3>
                {overview.servers.length === 0 ? (
                  <p className="text-sm text-mute">ตอนนี้ไม่มีเซิร์ฟเวอร์ออนไลน์</p>
                ) : (
                  <div className="space-y-3">
                    {overview.servers.map((s) => (
                      <details key={s.jobId} className="group rounded-xl bg-white/[0.03] px-3 py-2">
                        <summary className="flex cursor-pointer list-none items-center gap-2 text-sm">
                          <span className="live-dot" aria-hidden />
                          <span className="font-mono text-xs text-mute">#{s.jobId.slice(0, 6)}</span>
                          <span className="ml-auto">{s.players.length} คน</span>
                        </summary>
                        <ul className="mt-2 flex flex-wrap gap-1.5">
                          {s.players.map((p) => (
                            <li key={p.id} className="rounded-lg bg-white/[0.06] px-2 py-0.5 text-xs" title={p.team}>
                              {p.name}
                            </li>
                          ))}
                        </ul>
                        <p className="mt-1 text-[10px] text-mute">อัปเดต {fromNow(s.seenAt)}</p>
                      </details>
                    ))}
                  </div>
                )}
              </Card>
            </>
          )}
        </aside>
      </div>
    </>
  );
}
