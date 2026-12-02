"use client";
import Link from "next/link";
import { useState } from "react";
import { sb } from "@/lib/supabase";
import { toast } from "@/lib/toast";
import { useAuth } from "@/components/Auth";
import { Helplines, MoodCheckinSheet, MoodHeader, MoodRow, PeerSupport, TodaySummary, useWellbeing } from "@/components/Wellbeing";
import { MoodFace } from "@/components/MoodArt";
import { dueTo, feelingLabel, greeting, isToday, savePrefs, type Checkin, type Feeling } from "@/lib/wellbeing";

/** Your wellbeing: check in any time, see your own recent answers, and find peer support and helplines. */
export default function Wellbeing() {
  const { me } = useAuth();
  const { w, setW } = useWellbeing();
  const [sheet, setSheet] = useState<{ start: Feeling; editing: Checkin | null } | null>(null);
  const saved = (c: Checkin) => { if (w) setW({ ...w, last: [c, ...w.last.filter((x) => x.id !== c.id)].slice(0, 14) }); };
  const today = w && w.last[0] && isToday(w.last[0].created_at) ? w.last[0] : null;
  const first = (me!.full_name || "").trim().split(/\s+/)[0] || "there";
  const toggle = async (on: boolean) => {
    if (!w) return;
    setW({ ...w, prefs: { ...w.prefs, prompts_on: on } });
    const { error } = await savePrefs(me!.id, { prompts_on: on, snoozed_until: null });
    if (error) toast.error("Couldn't save. Please try again.");
  };
  const clear = async () => {
    if (!w || !confirm("Delete all your check-in answers? This can't be undone.")) return;
    const { error } = await sb().from("wellbeing_checkins").delete().eq("user_id", me!.id);
    if (error) return toast.error("Couldn't delete. Please try again.");
    setW({ ...w, last: [] }); toast.ok("Your check-in history is deleted");
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <h1 className="h1">Your wellbeing</h1>
        <p className="text-[0.9375rem] text-muted">Caring for others all day is heavy work. This is a private space to pause, notice how you are, and find support.</p>
      </div>

      {w !== false && (
        today
          ? <MoodHeader sub={`Hey ${first},`} title="Today's check-in"><TodaySummary c={today} onEdit={() => setSheet({ start: today.feeling, editing: today })} /></MoodHeader>
          : <MoodHeader sub={`${greeting()},`} title={first}>
              <p className="mb-3 text-[0.8125rem] font-bold uppercase tracking-wide text-muted">How are you feeling?</p>
              <MoodRow onPick={(f) => setSheet({ start: f, editing: null })} />
              <p className="mt-3 text-[0.75rem] text-muted">Private. Only you see your answers, not admins or other members.</p>
            </MoodHeader>
      )}
      {sheet && <MoodCheckinSheet start={sheet.start} editing={sheet.editing} onClose={() => setSheet(null)} onSaved={saved} />}

      <section className="card space-y-2" aria-labelledby="peer-h">
        <h2 id="peer-h" className="sec">Peer support</h2>
        <PeerSupport />
      </section>

      <section className="card space-y-2" aria-labelledby="help-h">
        <h2 id="help-h" className="sec">Talk to someone now</h2>
        <p className="text-[0.8125rem] text-muted">Free and confidential. You don&apos;t need to be in crisis to call.</p>
        <Helplines country={me!.country} allCountries />
      </section>

      {w && (
        <section className="card space-y-3" aria-labelledby="hist-h">
          <h2 id="hist-h" className="sec">Your past moods</h2>
          {w.last.length === 0 ? <p className="muted">No check-ins yet. Your answers will show here, only to you.</p> : (
            <ul className="space-y-2">
              {w.last.map((c) => (
                <li key={c.id} className="flex items-center gap-3 rounded-full border-[1.5px] border-mist py-1.5 pl-1.5 pr-4">
                  <MoodFace feeling={c.feeling} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[0.9375rem] font-bold leading-tight">{feelingLabel(c.feeling)}</span>
                    {dueTo(c.reasons) && <span className="block truncate text-[0.8125rem] text-muted">{dueTo(c.reasons)}</span>}
                  </span>
                  <span className="shrink-0 text-right text-[0.75rem] leading-tight text-muted">{new Date(c.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}<br />{new Date(c.created_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</span>
                </li>
              ))}
            </ul>
          )}
          <label className="flex items-center justify-between gap-3 border-t border-mist pt-3 text-[0.9375rem]">
            <span>Daily check-in on Home <span className="block text-[0.8125rem] text-muted">A gentle &quot;How are you doing?&quot; once a day. You can skip any day.</span></span>
            <input type="checkbox" role="switch" checked={w.prefs.prompts_on} onChange={(e) => toggle(e.target.checked)} />
          </label>
          {w.last.length > 0 && <button className="btn-ghost text-danger" onClick={clear}>Delete my check-in history</button>}
          <p className="text-[0.8125rem] text-muted">Answers older than a year are deleted automatically. They&apos;re included in <Link href="/settings" className="underline">Download my data</Link>.</p>
        </section>
      )}

      <p className="px-1 text-[0.8125rem] text-muted">This check-in is not a clinical tool and doesn&apos;t give scores or advice. It only points you to support.</p>
    </div>
  );
}
