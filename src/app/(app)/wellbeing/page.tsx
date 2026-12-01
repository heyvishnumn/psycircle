"use client";
import Link from "next/link";
import { useState } from "react";
import { sb } from "@/lib/supabase";
import { toast } from "@/lib/toast";
import { useAuth } from "@/components/Auth";
import { CheckinReply, FeelingPicker, Helplines, PeerSupport, useWellbeing } from "@/components/Wellbeing";
import { FEELINGS, checkIn, feelingLabel, savePrefs, type Checkin, type Feeling } from "@/lib/wellbeing";

/** Your wellbeing: check in any time, see your own recent answers, and find peer support and helplines. */
export default function Wellbeing() {
  const { me } = useAuth();
  const { w, setW } = useWellbeing();
  const [answer, setAnswer] = useState<Feeling | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (f: Feeling) => {
    if (!w) return;
    setBusy(true);
    const { data, error } = await checkIn(me!.id, f);
    setBusy(false);
    if (error) return toast.error(error.message.includes("a lot today") ? error.message : "Couldn't save that. Please try again.");
    setAnswer(f);
    setW({ ...w, last: [data as Checkin, ...w.last].slice(0, 12) });
  };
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
  const dot = (f: Feeling) => FEELINGS.find((x) => x.key === f)?.dot || "bg-mist";

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <h1 className="h1">Your wellbeing</h1>
        <p className="text-[15px] text-muted">Caring for others all day is heavy work. This is a private space to pause, notice how you are, and find support.</p>
      </div>

      {w !== false && (
        <section className="card space-y-3" aria-labelledby="ci-h">
          <h2 id="ci-h" className="sec">How are you doing?</h2>
          <p className="-mt-2 text-[13px] text-muted">Private. Only you see your answers, not admins or other members.</p>
          {answer ? <><CheckinReply feeling={answer} country={me!.country} /><button className="btn-ghost w-full" onClick={() => setAnswer(null)}>Done</button></>
            : <FeelingPicker onPick={pick} busy={busy || w === null} />}
        </section>
      )}

      <section className="card space-y-2" aria-labelledby="peer-h">
        <h2 id="peer-h" className="sec">Peer support</h2>
        <PeerSupport />
      </section>

      <section className="card space-y-2" aria-labelledby="help-h">
        <h2 id="help-h" className="sec">Talk to someone now</h2>
        <p className="text-[13px] text-muted">Free and confidential. You don&apos;t need to be in crisis to call.</p>
        <Helplines country={me!.country} allCountries />
      </section>

      {w && (
        <section className="card space-y-3" aria-labelledby="hist-h">
          <h2 id="hist-h" className="sec">Your recent check-ins</h2>
          {w.last.length === 0 ? <p className="muted">No check-ins yet. Your answers will show here, only to you.</p> : (
            <ul className="space-y-1.5">
              {w.last.map((c) => (
                <li key={c.id} className="flex items-center gap-3 text-[15px]">
                  <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full ${dot(c.feeling)}`} />
                  <span className="flex-1 font-semibold">{feelingLabel(c.feeling)}</span>
                  <span className="text-[13px] text-muted">{new Date(c.created_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                </li>
              ))}
            </ul>
          )}
          <label className="flex items-center justify-between gap-3 border-t border-mist pt-3 text-[15px]">
            <span>Weekly check-in on Home <span className="block text-[13px] text-muted">A gentle &quot;How are you doing?&quot; once a week. You can skip any week.</span></span>
            <input type="checkbox" role="switch" checked={w.prefs.prompts_on} onChange={(e) => toggle(e.target.checked)} />
          </label>
          {w.last.length > 0 && <button className="btn-ghost text-danger" onClick={clear}>Delete my check-in history</button>}
          <p className="text-[13px] text-muted">Answers older than a year are deleted automatically. They&apos;re included in <Link href="/settings" className="underline">Download my data</Link>.</p>
        </section>
      )}

      <p className="px-1 text-[13px] text-muted">This check-in is not a clinical tool and doesn&apos;t give scores or advice. It only points you to support.</p>
    </div>
  );
}
