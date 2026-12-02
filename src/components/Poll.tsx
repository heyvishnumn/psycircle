"use client";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { friendlyError, toast } from "@/lib/toast";
import { Icon } from "./Icon";
import type { Post } from "./PostCard";
import type { Profile } from "@/lib/types";

/** How long a poll can run (SQL 032 allows exactly these). */
export const POLL_DAYS: [number, string][] = [[1, "1 day"], [3, "3 days"], [7, "1 week"], [14, "2 weeks"]];
export const POLL_MAX = 4;
export const POLL_LABEL_MAX = 80;

function timeLeft(closes: string) {
  const ms = new Date(closes).getTime() - Date.now();
  if (ms <= 0) return "Poll closed";
  const h = Math.floor(ms / 3600000);
  if (h >= 48) return `${Math.floor(h / 24)} days left`;
  if (h >= 1) return `${h} ${h === 1 ? "hour" : "hours"} left`;
  const m = Math.max(1, Math.floor(ms / 60000));
  return `${m} ${m === 1 ? "minute" : "minutes"} left`;
}

/**
 * A poll on a feed post. Before you vote you see the choices as buttons; after voting (or once the poll
 * closes) you see the totals as bars, with your own choice ticked. Votes are anonymous: the database only
 * ever returns totals plus your own vote. The author can peek at the totals before voting.
 */
export function Poll({ p, me, onChanged }: { p: Post; me: Profile; onChanged: () => unknown }) {
  const options = [...(p.poll_options || [])].sort((a, b) => a.position - b.position);
  const serverMine = (p.poll_votes || []).find((v) => v.user_id === me.id)?.option_id ?? null;
  const serverKey = JSON.stringify([serverMine, options.map((o) => o.votes)]);
  // Optimistic: the choice and totals move the moment you tap, then the server's numbers take over.
  const [local, setLocal] = useState<{ mine: string | null; votes: Record<string, number> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [peek, setPeek] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!busy) setLocal(null); }, [serverKey]);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 60000); return () => clearInterval(t); }, []);

  const mine = local ? local.mine : serverMine;
  const votesOf = (id: string) => local ? local.votes[id] ?? 0 : options.find((o) => o.id === id)?.votes ?? 0;
  const total = options.reduce((n, o) => n + votesOf(o.id), 0);
  const closed = new Date(p.poll_closes_at!).getTime() <= Date.now();
  const isAuthor = p.author.id === me.id;
  const showResults = closed || !!mine || peek;
  const top = Math.max(...options.map((o) => votesOf(o.id)));

  const vote = async (option: string | null) => {
    if (busy || closed) return;
    const votes = Object.fromEntries(options.map((o) => [o.id, votesOf(o.id)]));
    if (mine) votes[mine] = Math.max(0, votes[mine] - 1);
    if (option) votes[option] = (votes[option] || 0) + 1;
    const before = local;
    setLocal({ mine: option, votes });
    setPeek(false);
    setBusy(true);
    const { error } = await sb().rpc("poll_vote", { p_post: p.id, p_option: option });
    setBusy(false);
    if (error) { setLocal(before); toast.error(friendlyError(error, "save your vote")); return; }
    if (!option) toast("Vote taken back. Pick again any time before it closes");
    await onChanged();
  };

  return (
    <section className="mb-3 rounded-[22px] bg-cream p-3" aria-label="Poll">
      <div className="mb-2 flex items-center gap-1.5 px-1 text-[0.8125rem] font-bold text-brandink">
        <Icon name="chart" size={15} /> Poll <span className="font-normal text-muted">· Votes are anonymous</span>
      </div>
      <div className="space-y-2">
        {options.map((o) => {
          const n = votesOf(o.id);
          const pct = total ? Math.round((n / total) * 100) : 0;
          const chosen = mine === o.id;
          if (!showResults) {
            return (
              <button key={o.id} data-haptic="tick" disabled={busy} onClick={() => vote(o.id)}
                className="tap flex min-h-12 w-full items-center rounded-2xl border-[1.5px] border-brandink/40 bg-surface px-4 py-2 text-left text-[0.9375rem] font-semibold text-ink transition-colors hover:border-brandink hover:bg-soft disabled:opacity-60">
                {o.label}
              </button>
            );
          }
          return (
            <div key={o.id} className="relative flex min-h-12 items-center gap-2 overflow-hidden rounded-2xl bg-surface px-4 py-2 text-[0.9375rem]"
              aria-label={`${o.label}: ${pct}%${chosen ? ", your vote" : ""}`}>
              <span aria-hidden className={`absolute inset-y-0 left-0 transition-[width] duration-500 ease-out ${chosen ? "bg-brand" : n === top && n > 0 ? "bg-brand/45" : "bg-soft"}`} style={{ width: `${pct}%` }} />
              <span className={`relative min-w-0 flex-1 ${chosen || (closed && n === top && n > 0) ? "font-bold" : "font-medium"}`}>
                {o.label}{chosen && <span className="ml-1.5 inline-flex translate-y-0.5 text-brandink"><Icon name="check" size={16} /></span>}
              </span>
              <span className="relative shrink-0 font-bold tabular-nums">{pct}%</span>
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-[0.8125rem] text-muted">
        <span>{total} {total === 1 ? "vote" : "votes"}</span>
        <span aria-hidden>·</span>
        <span className={closed ? "font-semibold text-ink2" : ""}>{timeLeft(p.poll_closes_at!)}</span>
        {!closed && mine && <button className="ml-auto min-h-8 font-semibold text-brandink hover:underline" disabled={busy} onClick={() => vote(null)}>Change vote</button>}
        {!closed && !mine && isAuthor && <button className="ml-auto min-h-8 font-semibold text-brandink hover:underline" onClick={() => setPeek(!peek)}>{peek ? "Vote" : "See results"}</button>}
      </div>
    </section>
  );
}
