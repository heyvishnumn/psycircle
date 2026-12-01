"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useAuth } from "./Auth";
import { Icon } from "./Icon";
import { toast } from "@/lib/toast";
import {
  FEELINGS, FIND_A_HELPLINE, HELPLINES, REPLY, checkIn, helpFor, isDue, loadWellbeing, savePrefs, smsHref, snoozeWeek, telHref,
  type Checkin, type Feeling, type Helpline, type Prefs,
} from "@/lib/wellbeing";

/** The five answers as large, easy-to-tap chips. */
export function FeelingPicker({ onPick, busy }: { onPick: (f: Feeling) => void; busy?: boolean }) {
  return (
    <div role="group" aria-label="How are you doing?" className="flex flex-wrap gap-2">
      {FEELINGS.map((f) => (
        <button key={f.key} type="button" data-haptic="tick" disabled={busy} onClick={() => onPick(f.key)}
          className="chip-off !min-h-11 gap-2 !px-3.5 !text-[15px]">
          <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full ${f.dot}`} />{f.label}
        </button>
      ))}
    </div>
  );
}

function LineRow({ h }: { h: Helpline }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block text-[15px] font-bold">{h.name}{h.call && <span className="font-extrabold"> · {h.call}</span>}</span>
        <span className="block text-[13px] leading-snug text-muted">{h.detail}</span>
      </span>
      {h.call && <a href={telHref(h.call)} className="btn-primary shrink-0 !min-h-9 !px-3.5 !py-1 text-sm" aria-label={`Call ${h.name} on ${h.call}`}><Icon name="phone" size={16} />Call</a>}
      {!h.call && h.text && <a href={smsHref(h.text)} className="btn-primary shrink-0 !min-h-9 !px-3.5 !py-1 text-sm" aria-label={`Text ${h.name} on ${h.text}`}>Text</a>}
      {h.url && <a href={h.url} target="_blank" rel="noopener noreferrer" className="btn-ghost shrink-0 !min-h-9 !px-3.5 !py-1 text-sm">Open</a>}
    </li>
  );
}

/** Free helplines for the member's country, India's Tele MANAS for the pilot, and a directory for everywhere else. */
export function Helplines({ country, allCountries = false }: { country: string | null; allCountries?: boolean }) {
  const mine = helpFor(country);
  const shown = mine || { country: "India", help: HELPLINES.India };
  const others = Object.keys(HELPLINES).filter((c) => c !== shown.country);
  return (
    <div>
      <div className="text-[13px] font-bold text-muted">{mine ? `In ${shown.country}` : "In India"}</div>
      <ul className="divide-y divide-mist">
        {shown.help.lines.map((h) => <LineRow key={h.name} h={h} />)}
        {!mine && <LineRow h={FIND_A_HELPLINE} />}
      </ul>
      <p className="mt-1 text-[13px] text-muted">If you or someone else is in danger right now, call your local emergency number{mine ? ` (${shown.help.emergency} in ${shown.country})` : " (112 in India)"}.</p>
      {allCountries && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-bold text-brandink">Helplines in other countries</summary>
          <div className="mt-2 space-y-3">
            {others.map((c) => (
              <div key={c}>
                <div className="text-[13px] font-bold text-muted">{c} · emergency {HELPLINES[c].emergency}</div>
                <ul className="divide-y divide-mist">{HELPLINES[c].lines.map((h) => <LineRow key={h.name} h={h} />)}</ul>
              </div>
            ))}
            {mine && <ul><LineRow h={FIND_A_HELPLINE} /></ul>}
          </div>
        </details>
      )}
    </div>
  );
}

/** Peer support inside PsyHuddle. */
export function PeerSupport() {
  const item = (href: string, icon: "mic" | "chat" | "cap", title: string, sub: string) => (
    <Link href={href} data-haptic="tick" className="tap flex items-center gap-3 rounded-2xl px-1 py-2 hover:bg-cream/60">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full border-2 border-mist text-ink"><Icon name={icon} size={18} /></span>
      <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold">{title}</span><span className="block text-[13px] leading-snug text-muted">{sub}</span></span>
      <Icon name="back" size={16} className="rotate-180 text-muted" />
    </Link>
  );
  return (
    <div className="space-y-0.5">
      {item("/rooms", "mic", "Join a live huddle", "Listen in or talk with peers who get it. You can stay quiet.")}
      {item("/messages", "chat", "Message someone you trust", "A quick hello to a connection can help.")}
      {item("/mentorship", "cap", "Find a mentor", "Someone more experienced to talk work through with.")}
    </div>
  );
}

/** What we show right after an answer. Harder weeks put the helplines first. */
export function CheckinReply({ feeling, country }: { feeling: Feeling; country: string | null }) {
  const r = REPLY[feeling];
  const hard = feeling === "low" || feeling === "struggling";
  return (
    <div className="space-y-3">
      <div>
        <div className="text-[17px] font-extrabold">{r.title}</div>
        <p className="text-[14px] text-muted">{r.body}</p>
      </div>
      {feeling === "struggling" && <Helplines country={country} />}
      <PeerSupport />
      {feeling === "low" && <Helplines country={country} />}
      {!hard && <Link href="/wellbeing" className="block text-sm font-bold text-brandink underline">Helplines and more support</Link>}
    </div>
  );
}

/** Loads prefs and recent check-ins; null while loading, false when fix 033 isn't run yet. */
export function useWellbeing() {
  const { me } = useAuth();
  const [w, setW] = useState<{ prefs: Prefs; last: Checkin[] } | null | false>(null);
  const load = useCallback(async () => { setW((await loadWellbeing(me!.id)) || false); }, [me]);
  useEffect(() => { load(); }, [load]);
  return { w, setW, reload: load };
}

/** Weekly card on Home. Private: answers are never shown to anyone else, admins included. */
export function WellbeingCard() {
  const { me } = useAuth();
  const { w, setW } = useWellbeing();
  const [answer, setAnswer] = useState<Feeling | null>(null);
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState(false);
  const [gone, setGone] = useState(false);

  if (gone || !w) return null;
  if (!answer && !isDue(me!.created_at, w)) return null;

  const pick = async (f: Feeling) => {
    setBusy(true);
    const { data, error } = await checkIn(me!.id, f);
    setBusy(false);
    if (error) return toast.error("Couldn't save that. Please try again.");
    setAnswer(f);
    setW({ ...w, last: [data as Checkin, ...w.last] });
  };
  const skip = async () => { setGone(true); await snoozeWeek(me!.id); toast("We'll ask again next week"); };
  const off = async () => {
    setGone(true);
    const { error } = await savePrefs(me!.id, { prompts_on: false });
    if (error) toast.error("Couldn't turn it off. Try again in Settings."); else toast("Check-ins off. Turn them back on in Settings.");
  };

  return (
    <section aria-labelledby="wb-h" className="card rise space-y-3" style={{ "--i": 0 } as React.CSSProperties}>
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-c2 text-[#7A2A14]"><Icon name="heart" size={20} /></span>
        <div className="min-w-0 flex-1">
          <h2 id="wb-h" className="font-display text-xl font-extrabold tracking-tight">{answer ? "Thanks for checking in" : "How are you doing this week?"}</h2>
          <p className="text-[13px] text-muted">Private. Only you see your answers, not admins or other members.</p>
        </div>
        {!answer && (
          <div className="relative">
            <button className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink" aria-label="Check-in options" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" size={18} /></button>
            {menu && (
              <div role="menu" className="absolute right-0 top-11 z-10 w-52 rounded-2xl border-[1.5px] border-mist bg-surface p-1.5 shadow-pop">
                <button role="menuitem" className="block w-full rounded-xl px-3 py-2.5 text-left text-[15px] font-semibold hover:bg-cream" onClick={skip}>Not this week</button>
                <button role="menuitem" className="block w-full rounded-xl px-3 py-2.5 text-left text-[15px] font-semibold hover:bg-cream" onClick={off}>Turn off check-ins</button>
              </div>
            )}
          </div>
        )}
      </div>
      {answer
        ? <><CheckinReply feeling={answer} country={me!.country} /><button className="btn-ghost w-full" onClick={() => setGone(true)}>Close</button></>
        : <FeelingPicker onPick={pick} busy={busy} />}
    </section>
  );
}
