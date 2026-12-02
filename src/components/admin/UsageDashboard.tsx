"use client";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { Seg } from "@/components/Seg";

type Day = { day: string; signups: number; active: number; rooms: number; posts: number; messages: number; referrals: number };
type Usage = { days: number; since: string; totals: Record<string, number>; daily: Day[] };
type Key = Exclude<keyof Day, "day">;

const METRICS: { key: Key; label: string; note: (u: Usage) => string }[] = [
  { key: "signups", label: "Sign-ups", note: (u) => `${u.totals.members} members in total` },
  { key: "active", label: "Daily active members", note: (u) => `${u.totals.active} different members opened the app` },
  { key: "rooms", label: "Rooms started", note: () => "Public and private voice rooms" },
  { key: "posts", label: "Posts", note: () => "New posts in the feed" },
  { key: "messages", label: "Messages", note: () => "Sent in chats and groups (count only)" },
  { key: "referrals", label: "Referrals", note: () => "Referral requests sent" },
];

const fmtDay = (d: string, long = false) => new Date(d + "T00:00:00").toLocaleDateString("en-IN", long ? { weekday: "short", day: "numeric", month: "short" } : { day: "numeric", month: "short" });

/** One bar per day; hover or tap a bar to read its exact count. */
function Bars({ days, k, label }: { days: Day[]; k: Key; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...days.map((d) => d[k]));
  const W = 300, H = 64, gap = 2, bw = (W - gap * (days.length - 1)) / days.length;
  const h = hover !== null ? days[hover] : null;
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="block h-16 w-full" role="img" aria-label={`${label} per day, highest ${max}`} onMouseLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} className="stroke-mist" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        {days.map((d, i) => {
          const bh = d[k] === 0 ? 0 : Math.max(3, (d[k] / max) * (H - 4));
          const x = i * (bw + gap);
          return (
            <g key={d.day} onMouseEnter={() => setHover(i)} onClick={() => setHover(i)}>
              <rect x={x} y={0} width={bw + gap} height={H} fill="transparent" />
              <rect x={x} y={H - bh} width={bw} height={bh} rx={Math.min(4, bw / 2)} className={hover === i ? "fill-accent" : "fill-brandink"} />
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex justify-between text-[0.75rem] text-muted">
        {h ? <span className="font-semibold text-ink">{fmtDay(h.day, true)}: {h[k]}</span> : <><span>{fmtDay(days[0].day)}</span><span>Today</span></>}
      </div>
    </div>
  );
}

export function UsageDashboard() {
  const [range, setRange] = useState<"7" | "30">("7");
  const [data, setData] = useState<Usage | null>(null);
  const [err, setErr] = useState("");
  const [table, setTable] = useState(false);

  useEffect(() => {
    setErr("");
    sb().rpc("admin_usage", { days: Number(range) }).then(({ data, error }: { data: Usage | null; error: { message: string } | null }) => {
      if (error) setErr(error.message.includes("admin_usage") ? "Usage counts aren't set up yet. Run SQL fix 020 in Supabase." : error.message);
      else setData(data);
    });
  }, [range]);

  const avg = (k: Key) => (data ? Math.round((data.daily.reduce((s, d) => s + d[k], 0) / data.daily.length) * 10) / 10 : 0);

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <Seg items={[["7", "7 days"], ["30", "30 days"]]} value={range} onChange={setRange} className="w-44 shrink-0" />
        <button className="btn-ghost ml-auto !min-h-10 !px-4 !py-1.5 text-sm" onClick={() => setTable((t) => !t)}>{table ? "Charts" : "Table"}</button>
      </div>
      {err && <div className="card text-sm text-danger">{err}</div>}
      {data && !table && (
        <div className="grid gap-3 sm:grid-cols-2">
          {METRICS.map((m) => (
            <div key={m.key} className="card space-y-2">
              <div className="text-[0.8125rem] font-bold uppercase tracking-wide text-muted">{m.label}</div>
              <div className="flex items-baseline gap-2">
                <span className="font-display text-[2rem] font-extrabold leading-none">{m.key === "active" ? avg("active") : data.totals[m.key]}</span>
                <span className="text-sm text-muted">{m.key === "active" ? "a day on average" : `in ${data.days} days`}</span>
              </div>
              <Bars days={data.daily} k={m.key} label={m.label} />
              <div className="text-[0.8125rem] text-muted">{m.note(data)}</div>
            </div>
          ))}
        </div>
      )}
      {data && table && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full min-w-[520px] text-sm">
            <thead><tr className="border-b border-mist text-left text-[0.75rem] uppercase tracking-wide text-muted">
              <th className="px-3 py-2">Day</th>{METRICS.map((m) => <th key={m.key} className="px-2 py-2 text-right">{m.label.replace("Daily active members", "Active")}</th>)}</tr></thead>
            <tbody>
              {[...data.daily].reverse().map((d) => (
                <tr key={d.day} className="border-b border-mist/60 last:border-0"><td className="px-3 py-1.5">{fmtDay(d.day, true)}</td>{METRICS.map((m) => <td key={m.key} className="px-2 py-1.5 text-right tabular-nums">{d[m.key]}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-[0.8125rem] text-muted">Counts only. No names, message text or post content are read for this page. A member counts as active on a day they open the app; those daily ticks are deleted after 90 days. Days follow India time. Counting starts from the day SQL fix 020 was run, so active members before that show as 0.</p>
    </div>
  );
}
