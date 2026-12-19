import { BookOpen, Compass, KeyRound, Medal, Shield } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type Me } from "./api";
import { Button, Card, cx, Notice, SkeletonRows } from "./components";
import { News } from "./News";
import { RoleGuide } from "./RoleGuide";
import { TEAM_INFO, teamNames } from "./teamInfo";

const STEPS = [
  ["เข้าแมพ", "เริ่มต้นเป็นประชาชน เลือกอุปกรณ์แล้วเข้าสู่เมนูเลือกสังกัด"],
  ["สมัครเป็นทหาร", "ไปหาจ่าประเสริฐที่หน้าค่ายเพื่อเริ่มการฝึกทหารใหม่"],
  ["ฝึกให้ครบ 6 ขั้น", "ระเบียบวินัย, กายบริหาร, การหัน, สมรรถภาพร่างกาย, เครื่องแต่งกาย และพิธีปิดการฝึก"],
  ["ประจำการกองทัพบก", "ฝึกจบแล้วย้ายเข้ากองทัพบก และปลดล็อกสังกัดกองทัพบกให้"],
  ["ลงทะเบียนบนเว็บ", "เข้าสู่ระบบด้วยชื่อ Roblox หรือ Discord ก็ได้ ถ้าใช้ Discord ให้เชื่อมบัญชี Roblox ในหน้าโปรไฟล์"],
  ["ย้ายสังกัด", "กรมอื่นต้องให้ทีมงานปลดล็อกผ่านเว็บหรือบอท Discord ก่อน จึงเลือกได้ในเกม"],
];

const TIERS = [
  ["general", "ชั้นนายพล"],
  ["field", "นายทหารชั้นนายพัน"],
  ["officer", "นายทหารสัญญาบัตร"],
  ["nco", "นายทหารประทวน"],
  ["private", "พลทหาร"],
] as const;

function RankTable() {
  const [ranks, setRanks] = useState<{ id: number; name: string; order: number; tier: string }[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ ranks: { id: number; name: string; order: number; tier: string }[] }>("/api/handbook").then((r) => setRanks(r.ranks), (e) => setError(e.message));
  }, []);
  if (error) return <Notice tone="danger">{error}</Notice>;
  if (!ranks) return <SkeletonRows />;
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {TIERS.map(([key, tier]) => {
        const rows = ranks.filter((r) => r.tier === key).sort((a, b) => b.order - a.order);
        if (!rows.length) return null;
        return (
          <Card key={tier} className="p-5">
            <h3 className={cx("mb-3 font-semibold", ["general", "field", "officer"].includes(key) ? "text-gold" : "text-olive")}>{tier}</h3>
            <ol className="divide-y divide-white/5">
              {rows.map((r) => (
                <li key={r.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-7 font-mono text-xs text-mute">{r.order}</span>
                  {r.name}
                </li>
              ))}
            </ol>
          </Card>
        );
      })}
    </div>
  );
}

const TABS = [
  ["guide", "คู่มือทหารใหม่", Compass],
  ["powers", "สิทธิ์ตามตำแหน่ง", KeyRound],
  ["ranks", "ตารางยศ", Medal],
  ["teams", "ข้อมูลกรม", Shield],
  ["articles", "สาระ", BookOpen],
] as const;

export function Handbook({ me }: { me: Me }) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>("guide");
  return (
    <>
      <div className="mb-5 flex flex-wrap gap-2" role="tablist" aria-label="หมวดข้อมูล">
        {TABS.map(([id, label, icon]) => (
          <Button key={id} role="tab" aria-selected={tab === id} data-sound="nav" icon={icon} variant={tab === id ? "primary" : "secondary"} onClick={() => setTab(id)}>
            {label}
          </Button>
        ))}
      </div>

      {tab === "guide" && (
        <ol className="space-y-3">
          {STEPS.map(([title, text], i) => (
            <li key={title}>
              <Card className="flex gap-4 p-5">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-gold/40 bg-gold/10 font-mono font-semibold text-gold">{i + 1}</span>
                <div>
                  <h3 className="font-semibold">{title}</h3>
                  <p className="mt-0.5 text-sm text-mute">{text}</p>
                </div>
              </Card>
            </li>
          ))}
        </ol>
      )}
      {tab === "powers" && <RoleGuide me={me} />}
      {tab === "ranks" && (
        <>
          <p className="mb-3 text-sm text-mute">ยศทหารไม่ได้ให้สิทธิ์บนเว็บ สิทธิ์ดูที่แท็บ "สิทธิ์ตามตำแหน่ง"</p>
          <RankTable />
        </>
      )}
      {tab === "teams" && (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {teamNames().map((name) => {
            const info = TEAM_INFO[name];
            return (
              <li key={name}>
                <Card className="h-full overflow-hidden">
                  <div className="h-1.5" style={{ background: info?.color }} />
                  <div className="p-5">
                    <h3 className="font-semibold">{name}</h3>
                    <p className="font-mono text-[11px] uppercase tracking-wider" style={{ color: info?.color }}>{info?.en}</p>
                    <p className="mt-2 text-sm text-mute">{info?.desc}</p>
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
      {tab === "articles" && <News me={me} categories={["knowledge"]} />}
    </>
  );
}
