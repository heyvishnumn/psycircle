"use client";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { toast } from "@/lib/toast";
import { timeAgo } from "@/lib/types";
import { REASON_LABEL, STEPS, STEP_LABEL, type SignupStep } from "@/lib/signupSteps";

type Stuck = { user_id: string; email: string | null; full_name: string | null; signup_method: string; step: SignupStep; started_at: string; last_activity: string;
  sent_count: number; last_sent_at: string | null; opted_out: boolean; reason: string | null; note: string | null; answered_at: string | null; next_auto_at: string | null };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

/** Admin > Sign-ups: people who started joining but never reached "Enter PsyHuddle" (fix 036), which step they
 *  stopped at, what they told us, and a button to send them the help email now. */
export function StuckSignupsPanel({ onCount }: { onCount?: (n: number) => void }) {
  const [list, setList] = useState<Stuck[] | null>(null);
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<SignupStep | "all">("all");

  const load = useCallback(async () => {
    const { data, error } = await sb().rpc("admin_stuck_signups");
    if (error) { setMissing(true); return; }
    const rows = (data || []) as Stuck[];
    setList(rows); onCount?.(rows.length);
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  if (missing) return <div className="card muted">Stuck sign-ups need database fix 036 (supabase/fixes/036-signup-help-emails.sql). Run it in Supabase, then reload this page.</div>;
  if (!list) return <div className="card muted">Loading…</div>;

  const send = async (s: Stuck) => {
    if (s.sent_count >= 2 && !confirm(`${s.email} has already had ${s.sent_count} help emails. Send another?`)) return;
    setBusy(s.user_id);
    const { data: { session } } = await sb().auth.getSession();
    const res = await fetch("/api/signup-help/send", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session?.access_token || ""}` }, body: JSON.stringify({ uid: s.user_id }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setBusy(null);
    if (res?.ok) toast.ok(`Help email sent to ${j.email}`); else toast.error(j.error || "Couldn't send it. Please try again.");
    load();
  };

  const counts = STEPS.map((s) => [s.key, list.filter((x) => x.step === s.key).length] as const);
  const shown = list.filter((x) => filter === "all" || x.step === filter);

  return (
    <div className="space-y-3">
      <div className="card space-y-2">
        <div className="font-bold">People who started signing up but didn&apos;t finish</div>
        <p className="muted">About 3 hours after someone stops, they get one email with a step-by-step guide and a &quot;Where did you get stuck?&quot; question, and at most one follow-up 3 days later (only for sign-ups from the last 14 days, sent 9 AM to 9 PM India time). Replies come to the team Gmail. Use &quot;Send help email&quot; for anyone older, or to nudge someone now.</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <button className={filter === "all" ? "chip-on" : "chip-off"} onClick={() => setFilter("all")}>All · {list.length}</button>
          {counts.map(([k, n]) => <button key={k} className={filter === k ? "chip-on" : "chip-off"} onClick={() => setFilter(k)}>{STEP_LABEL[k]} · {n}</button>)}
        </div>
      </div>
      {shown.length === 0 ? <div className="card muted">{list.length ? "Nobody is stuck at this step." : "Nobody is stuck at sign-up right now."}</div> : (
        <div className="card divide-y divide-mist p-0">
          {shown.map((s) => (
            <div key={s.user_id} className="space-y-1.5 px-4 py-3 text-sm">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-semibold">{s.full_name || s.email || "No name yet"}</span>
                <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-bold text-accentink">Stopped at: {STEP_LABEL[s.step]}</span>
                {s.signup_method === "linkedin_oidc" && <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-bold">LinkedIn</span>}
              </div>
              {s.email && <a href={`mailto:${s.email}`} className="block truncate text-xs underline">{s.email}</a>}
              <div className="text-xs text-muted">Started {timeAgo(s.started_at)} · last active {timeAgo(s.last_activity)}</div>
              <div className="text-xs text-muted">
                {s.opted_out ? <span className="font-semibold text-danger">Asked for no more emails</span>
                  : s.sent_count ? `${s.sent_count} help email${s.sent_count === 1 ? "" : "s"} sent, last ${timeAgo(s.last_sent_at!)}` : "No help email yet"}
                {!s.opted_out && s.next_auto_at && ` · next automatic one ${new Date(s.next_auto_at) < new Date() ? "soon" : when(s.next_auto_at)}`}
              </div>
              {(s.reason || s.note) && (
                <div className="rounded-xl bg-soft px-3 py-2">
                  {s.reason && <div><b>They said:</b> {REASON_LABEL[s.reason] || s.reason}</div>}
                  {s.note && <div className="mt-0.5 whitespace-pre-wrap">“{s.note}”</div>}
                  {s.answered_at && <div className="mt-0.5 text-xs text-muted">{timeAgo(s.answered_at)}</div>}
                </div>
              )}
              {!s.opted_out && s.email && (
                <div className="pt-1"><button className="btn-ghost !px-3 !py-1.5 text-xs" disabled={busy === s.user_id} onClick={() => send(s)}>{busy === s.user_id ? "Sending…" : s.sent_count ? "Send help email again" : "Send help email"}</button></div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
