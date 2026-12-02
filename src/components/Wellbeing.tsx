"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuth } from "./Auth";
import { Icon } from "./Icon";
import { toast } from "@/lib/toast";
import { MoodFace, CalmScene } from "./MoodArt";
import {
  FEELING_PHRASE, FIND_A_HELPLINE, HELPLINES, MAX_REASONS, REASONS, REPLY, SCALE, checkIn, dueTo, editCheckin, feelingLabel,
  helpFor, isDue, isToday, loadWellbeing, savePrefs, smsHref, snoozeToday, telHref,
  type Checkin, type Feeling, type Helpline, type Prefs,
} from "@/lib/wellbeing";

function LineRow({ h }: { h: Helpline }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <span className="min-w-0 flex-1">
        <span className="block text-[0.9375rem] font-bold">{h.name}{h.call && <span className="font-extrabold"> · {h.call}</span>}</span>
        <span className="block text-[0.8125rem] leading-snug text-muted">{h.detail}</span>
      </span>
      {h.call && <a href={telHref(h.call)} className="btn-primary shrink-0 !min-h-10 !px-3.5 !py-1 text-sm" aria-label={`Call ${h.name} on ${h.call}`}><Icon name="phone" size={16} />Call</a>}
      {!h.call && h.text && <a href={smsHref(h.text)} className="btn-primary shrink-0 !min-h-10 !px-3.5 !py-1 text-sm" aria-label={`Text ${h.name} on ${h.text}`}>Text</a>}
      {h.url && <a href={h.url} target="_blank" rel="noopener noreferrer" className="btn-ghost shrink-0 !min-h-10 !px-3.5 !py-1 text-sm">Open</a>}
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
      <div className="text-[0.8125rem] font-bold text-muted">{mine ? `In ${shown.country}` : "In India"}</div>
      <ul className="divide-y divide-mist">
        {shown.help.lines.map((h) => <LineRow key={h.name} h={h} />)}
        {!mine && <LineRow h={FIND_A_HELPLINE} />}
      </ul>
      <p className="mt-1 text-[0.8125rem] text-muted">If you or someone else is in danger right now, call your local emergency number{mine ? ` (${shown.help.emergency} in ${shown.country})` : " (112 in India)"}.</p>
      {allCountries && (
        <details className="mt-3">
          <summary className="cursor-pointer text-sm font-bold text-brandink">Helplines in other countries</summary>
          <div className="mt-2 space-y-3">
            {others.map((c) => (
              <div key={c}>
                <div className="text-[0.8125rem] font-bold text-muted">{c} · emergency {HELPLINES[c].emergency}</div>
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
      <span className="min-w-0 flex-1"><span className="block text-[0.9375rem] font-bold">{title}</span><span className="block text-[0.8125rem] leading-snug text-muted">{sub}</span></span>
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

/** What we show right after an answer. Harder days put the helplines first. */
export function CheckinReply({ feeling, country }: { feeling: Feeling; country: string | null }) {
  const r = REPLY[feeling];
  const hard = feeling === "low" || feeling === "struggling";
  return (
    <div className="space-y-3">
      <div>
        <div className="text-[1.0625rem] font-extrabold">{r.title}</div>
        <p className="text-[0.875rem] text-muted">{r.body}</p>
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

const firstName = (full: string) => (full || "").trim().split(/\s+/)[0] || "there";
const timeOf = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

/** The row of five faces, hardest to best. Tapping one opens the full check-in with it chosen. */
export function MoodRow({ onPick }: { onPick: (f: Feeling) => void }) {
  return (
    <div role="group" aria-label="How are you feeling?" className="flex justify-between gap-1.5">
      {SCALE.map((f) => (
        <button key={f} type="button" data-haptic="tick" onClick={() => onPick(f)} aria-label={feelingLabel(f)}
          className="tap grid aspect-square w-full max-w-[64px] place-items-center rounded-full bg-cream transition hover:scale-105 hover:bg-c1">
          <MoodFace feeling={f} size={46} />
        </button>
      ))}
    </div>
  );
}

/** Scenic header with a greeting, and a white card that overlaps it (as on Home and the wellbeing page). */
export function MoodHeader({ title, sub, children, menu }: { title: string; sub: string; children: React.ReactNode; menu?: React.ReactNode }) {
  return (
    <section className="relative overflow-hidden rounded-[26px] bg-surface shadow-card" aria-label="Mood check-in">
      <CalmScene className="absolute inset-x-0 top-0 h-[150px] w-full" />
      {menu && <div className="absolute right-2 top-2 z-10">{menu}</div>}
      <div className="relative px-4 pb-4 pt-6 text-center">
        <p className="text-[0.9375rem] font-semibold text-ink2">{sub}</p>
        <h2 className="font-display text-[1.625rem] font-extrabold leading-tight tracking-tight">{title}</h2>
        <div className="mt-5 rounded-[22px] bg-surface p-4 shadow-pop">{children}</div>
      </div>
    </section>
  );
}

/** Today's answer as a pill: face, "I'm feeling good", "Due to Work", time, and a pencil to change it. */
export function TodaySummary({ c, onEdit }: { c: Checkin; onEdit?: () => void }) {
  return (
    <div className="relative pt-3">
      <span className="absolute left-5 top-0 rounded-full bg-c1 px-3 py-0.5 text-[0.8125rem] font-bold text-ink">{timeOf(c.created_at)}</span>
      <div className="flex items-center gap-3 rounded-full border-[1.5px] border-mist bg-surface py-2 pl-2 pr-2 text-left">
        <MoodFace feeling={c.feeling} size={48} />
        <span className="min-w-0 flex-1">
          <span className="block text-[1.0625rem] font-extrabold leading-tight">I&apos;m feeling {FEELING_PHRASE[c.feeling]}</span>
          {dueTo(c.reasons) && <span className="line-clamp-2 block text-[0.8125rem] leading-snug text-muted">{dueTo(c.reasons)}</span>}
        </span>
        {onEdit && <button type="button" onClick={onEdit} aria-label="Change today's check-in" className="grid h-11 w-11 shrink-0 place-items-center rounded-full border-[1.5px] border-mist text-ink hover:bg-cream">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M14 6l4 4" /></svg>
        </button>}
      </div>
    </div>
  );
}

/**
 * Full-screen "Mood check-in": swipe or tap through the five faces, pick up to three reasons, Continue.
 * Then a short, kind reply with peer support (and helplines first on harder days).
 */
export function MoodCheckinSheet({ start, editing, onClose, onSaved }: {
  start: Feeling; editing?: Checkin | null; onClose: () => void; onSaved: (c: Checkin) => void;
}) {
  const { me } = useAuth();
  const [idx, setIdx] = useState(Math.max(0, SCALE.indexOf(editing?.feeling || start)));
  const [reasons, setReasons] = useState<string[]>(editing?.reasons || []);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Checkin | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const feeling = SCALE[idx];
  const closeRef = useRef(onClose); closeRef.current = onClose;

  useEffect(() => {
    const prev = document.body.style.overflow; document.body.style.overflow = "hidden";
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") closeRef.current(); };
    window.addEventListener("keydown", esc);
    return () => { document.body.style.overflow = prev; window.removeEventListener("keydown", esc); };
  }, []);
  // Start centred on the chosen face.
  useEffect(() => {
    const el = strip.current?.children[idx] as HTMLElement | undefined;
    el?.scrollIntoView({ inline: "center", block: "nearest", behavior: "instant" as ScrollBehavior });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const onScroll = () => {
    const box = strip.current; if (!box) return;
    const mid = box.scrollLeft + box.clientWidth / 2;
    let best = 0, dist = Infinity;
    Array.from(box.children).forEach((c, i) => { const el = c as HTMLElement; const d = Math.abs(el.offsetLeft + el.offsetWidth / 2 - mid); if (d < dist) { dist = d; best = i; } });
    if (best !== idx) setIdx(best);
  };
  const go = (i: number) => {
    setIdx(i);
    (strip.current?.children[i] as HTMLElement | undefined)?.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
  };
  const toggle = (k: string) => setReasons((r) => r.includes(k) ? r.filter((x) => x !== k) : r.length >= MAX_REASONS ? r : [...r, k]);

  const save = async () => {
    setBusy(true);
    const { data, error } = editing ? await editCheckin(editing.id, feeling, reasons) : await checkIn(me!.id, feeling, reasons);
    setBusy(false);
    if (error) {
      if (/a lot today/.test(error.message)) return toast.error(error.message);
      return toast.error(editing ? "Couldn't change it. Please try again." : "Couldn't save that. Please try again.");
    }
    onSaved(data as Checkin);
    setDone(data as Checkin);
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex flex-col bg-surface" role="dialog" aria-modal="true" aria-labelledby="mc-h"
      style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}>
      <div className="relative flex items-center justify-center px-4 pb-2 pt-4">
        <h2 id="mc-h" className="font-display text-2xl font-extrabold tracking-tight">{done ? "Thanks for checking in" : "Mood check-in"}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full border-[1.5px] border-mist hover:bg-cream"><Icon name="x" size={18} /></button>
      </div>

      {done ? (
        <div className="mx-auto w-full max-w-xl flex-1 space-y-4 overflow-y-auto px-4 pb-6">
          <TodaySummary c={done} />
          <CheckinReply feeling={done.feeling} country={me!.country} />
          <button className="btn-primary w-full" onClick={onClose}>Done</button>
        </div>
      ) : (
        <>
          <div className="flex-1 overflow-y-auto pb-4">
            <div ref={strip} onScroll={onScroll} className="no-bar flex snap-x snap-mandatory overflow-x-auto px-[calc(50%-80px)] py-4" aria-label="Swipe to choose a mood">
              {SCALE.map((f, i) => (
                <button key={f} type="button" onClick={() => go(i)} aria-pressed={i === idx} aria-label={feelingLabel(f)}
                  className="flex w-[160px] shrink-0 snap-center flex-col items-center gap-2">
                  <span className={`transition-transform duration-300 ${i === idx ? "scale-100" : "scale-[0.6] opacity-80"}`}><MoodFace feeling={f} size={140} /></span>
                  <span className={`-mt-4 text-[0.875rem] text-muted transition-opacity ${i === idx ? "opacity-0" : "opacity-100"}`}>{feelingLabel(f)}</span>
                </button>
              ))}
            </div>
            <div className="flex justify-center"><span className="rounded-full bg-soft px-5 py-2 text-[1rem] font-extrabold" aria-live="polite">{feelingLabel(feeling)}</span></div>

            <div className="mx-auto mt-8 max-w-xl px-4 text-center">
              <h3 className="text-[1.1875rem] font-extrabold">What is making you feel this way?</h3>
              <p className="text-[0.875rem] text-muted">Pick up to {MAX_REASONS}, or skip. Only you will see this.</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                {REASONS.map((r) => {
                  const on = reasons.includes(r.key);
                  return (
                    <button key={r.key} type="button" data-haptic="tick" aria-pressed={on} onClick={() => toggle(r.key)}
                      disabled={!on && reasons.length >= MAX_REASONS}
                      className={`min-h-11 rounded-full border-[1.5px] px-4 text-[0.9375rem] transition disabled:opacity-40 ${on ? "border-brandink bg-c1 font-bold text-brandink" : "border-mist bg-surface text-ink2 hover:border-ink/40"}`}>
                      {r.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="mx-auto w-full max-w-xl px-4 pb-4 pt-2">
            <button type="button" data-haptic="soft" className="btn-primary w-full py-3.5 text-[1.0625rem]" disabled={busy} onClick={save}>{busy ? "Saving…" : editing ? "Save changes" : "Continue"}</button>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}

/**
 * Daily check-in on Home. Before today's answer: greeting, calm scene and the five faces. After it: today's
 * summary with a pencil to change it. Private: answers are never shown to anyone else, admins included.
 */
export function WellbeingCard() {
  const { me } = useAuth();
  const { w, setW } = useWellbeing();
  const [sheet, setSheet] = useState<{ start: Feeling; editing: Checkin | null } | null>(null);
  const [menu, setMenu] = useState(false);
  const [gone, setGone] = useState(false);
  const [hiddenToday, setHiddenToday] = useState(true);
  const key = `psy_mood_hide:${me!.id}:${new Date().toDateString()}`;
  useEffect(() => { try { setHiddenToday(localStorage.getItem(key) === "1"); } catch { setHiddenToday(false); } }, [key]);

  if (gone || !w) return null;
  const today = w.last[0] && isToday(w.last[0].created_at) ? w.last[0] : null;
  const showAsk = !today && isDue(me!.created_at, w);
  const showSummary = !!today && w.prefs.prompts_on && !hiddenToday;

  const saved = (c: Checkin) => setW({ ...w, last: [c, ...w.last.filter((x) => x.id !== c.id)] });
  const skip = async () => { setGone(true); await snoozeToday(me!.id); toast("We'll ask again tomorrow"); };
  const off = async () => {
    setGone(true);
    const { error } = await savePrefs(me!.id, { prompts_on: false });
    if (error) toast.error("Couldn't turn it off. Try again in Settings."); else toast("Check-ins off. Turn them back on in Settings.");
  };
  const hideToday = () => { setHiddenToday(true); try { localStorage.setItem(key, "1"); } catch { /* ignore */ } };

  const menuEl = (
    <div className="relative">
      <button className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink" aria-label="Check-in options" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="more" size={18} /></button>
      {menu && (
        <div role="menu" className="absolute right-0 top-11 z-10 w-52 rounded-2xl border-[1.5px] border-mist bg-surface p-1.5 text-left shadow-pop">
          {showAsk
            ? <button role="menuitem" className="block w-full rounded-xl px-3 py-2.5 text-left text-[0.9375rem] font-semibold hover:bg-cream" onClick={skip}>Not today</button>
            : <button role="menuitem" className="block w-full rounded-xl px-3 py-2.5 text-left text-[0.9375rem] font-semibold hover:bg-cream" onClick={() => { setMenu(false); hideToday(); }}>Hide for today</button>}
          <Link role="menuitem" href="/wellbeing" className="block w-full rounded-xl px-3 py-2.5 text-[0.9375rem] font-semibold hover:bg-cream">Past moods and support</Link>
          <button role="menuitem" className="block w-full rounded-xl px-3 py-2.5 text-left text-[0.9375rem] font-semibold hover:bg-cream" onClick={off}>Turn off check-ins</button>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Slim on purpose: one row on wide screens, two short rows on phones, so the feed stays the focus. */}
      {showAsk && (
        <section aria-label="Daily mood check-in" className="card rise flex flex-col gap-2 !py-3 sm:flex-row sm:items-center sm:gap-3" style={{ "--i": 0 } as React.CSSProperties}>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span className="min-w-0 flex-1">
              <span className="block text-[0.9375rem] font-extrabold leading-tight">How are you feeling, {firstName(me!.full_name)}?</span>
              <span className="block text-[0.75rem] text-muted">Private. Only you see it.</span>
            </span>
            <span className="sm:hidden">{menuEl}</span>
          </div>
          <div role="group" aria-label="How are you feeling?" className="flex shrink-0 justify-between gap-1 sm:justify-end">
            {SCALE.map((f) => (
              <button key={f} type="button" data-haptic="tick" onClick={() => setSheet({ start: f, editing: null })} aria-label={feelingLabel(f)}
                className="tap grid h-11 w-11 place-items-center rounded-full transition hover:scale-110 hover:bg-c1">
                <MoodFace feeling={f} size={34} />
              </button>
            ))}
          </div>
          <span className="hidden sm:block">{menuEl}</span>
        </section>
      )}
      {showSummary && today && (
        <section aria-label="Today's mood" className="card rise flex items-center gap-2.5 !py-2" style={{ "--i": 0 } as React.CSSProperties}>
          <MoodFace feeling={today.feeling} size={32} />
          <Link href="/wellbeing" className="min-w-0 flex-1 truncate text-[0.875rem]">
            <span className="font-bold">Feeling {FEELING_PHRASE[today.feeling]}</span>
            {dueTo(today.reasons) && <span className="text-muted"> · {dueTo(today.reasons).replace(/^Due to /, "")}</span>}
          </Link>
          <button type="button" onClick={() => setSheet({ start: today.feeling, editing: today })} aria-label="Change today's check-in"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="M14 6l4 4" /></svg>
          </button>
          {menuEl}
        </section>
      )}
      {sheet && <MoodCheckinSheet start={sheet.start} editing={sheet.editing} onClose={() => setSheet(null)} onSaved={saved} />}
    </>
  );
}
