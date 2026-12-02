"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";

/*
 * First-run tour: three swipe cards that explain Rooms, Referrals and Circles. Shown once per member on
 * this device, on Home, a moment after it loads. Settings has "Replay the tour" (it fires psy:tour).
 * While it is open, html[data-tour="on"] tells the install pop-up to wait its turn.
 */

const KEY = "psy_tour_done";
export const TOUR_EVENT = "psy:tour";
export const TOUR_DONE_EVENT = "psy:tour-done";

const CARDS = [
  {
    key: "rooms", icon: "mic", blob: "bg-brand text-onbrand", dot: "bg-accent",
    title: "Talk it through, live",
    body: "Voice rooms are live audio huddles. Drop in to listen, raise a hand to speak, or start your own. Nothing is recorded.",
    href: "/rooms", cta: "See live rooms",
  },
  {
    key: "referrals", icon: "send", blob: "bg-accent text-onaccent", dot: "bg-brand",
    title: "Refer with care",
    body: "Send a client to a registered psychologist who fits, by speciality, language and city. Never include anything that identifies the client.",
    href: "/referrals", cta: "Open Referrals",
  },
  {
    key: "circles", icon: "circle", blob: "bg-ink text-brand", dot: "bg-accent",
    title: "Your small, safe circle",
    body: "Supervision circles are private groups of up to 8 that meet on a regular slot to talk through difficult cases, with clients kept anonymous.",
    href: "/circles", cta: "See supervision circles",
  },
];

const doneKey = (id: string) => `${KEY}:${id}`;
export function tourDone(id: string) { try { return localStorage.getItem(doneKey(id)) === "1"; } catch { return true; } }

export function FirstRunTour({ userId, auto }: { userId: string; auto: boolean }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);

  // Show once, a moment after Home settles. Replay any time from Settings.
  useEffect(() => {
    const replay = () => { setAt(0); setOpen(true); };
    window.addEventListener(TOUR_EVENT, replay);
    let t: ReturnType<typeof setTimeout> | undefined;
    if (auto && !tourDone(userId)) t = setTimeout(() => setOpen(true), 900);
    return () => { clearTimeout(t); window.removeEventListener(TOUR_EVENT, replay); };
  }, [auto, userId]);

  useEffect(() => {
    if (!open) return;
    document.documentElement.dataset.tour = "on";
    box.current?.focus();
    return () => { delete document.documentElement.dataset.tour; };
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
    try { localStorage.setItem(doneKey(userId), "1"); } catch { /* private mode */ }
    window.dispatchEvent(new Event(TOUR_DONE_EVENT));
  }, [userId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if (e.key === "ArrowRight") go(Math.min(at + 1, CARDS.length - 1));
      if (e.key === "ArrowLeft") go(Math.max(at - 1, 0));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  // Cards sit in a scroll-snap row, so a swipe moves between them; the dots and buttons scroll it too.
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    el.scrollTo({ left: i * el.clientWidth, behavior: document.documentElement.dataset.motion === "off" ? "auto" : "smooth" });
    setAt(i);
  };
  const onScroll = () => {
    const el = track.current;
    if (el) setAt(Math.round(el.scrollLeft / el.clientWidth));
  };

  if (!open) return null;
  const last = at === CARDS.length - 1;
  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center bg-ink/50 backdrop-blur-sm md:items-center" onClick={close}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-roledescription="carousel" onClick={(e) => e.stopPropagation()}
        className="slidein relative w-full max-w-md outline-none overflow-hidden rounded-t-[32px] bg-surface pb-[calc(1rem+env(safe-area-inset-bottom))] shadow-pop md:rounded-[32px] md:pb-5">
        <div className="flex items-center justify-between px-5 pt-4">
          <span id="tour-title" className="text-[0.8125rem] font-bold uppercase tracking-wide text-muted">Welcome to PsyHuddle · {at + 1} of {CARDS.length}</span>
          <button type="button" className="min-h-11 rounded-full px-3 text-[0.9375rem] font-bold text-muted hover:bg-soft hover:text-ink" onClick={close}>Skip</button>
        </div>

        <div ref={track} onScroll={onScroll} className="no-bar flex snap-x snap-mandatory overflow-x-auto" aria-live="polite">
          {CARDS.map((c, i) => (
            <section key={c.key} aria-roledescription="slide" aria-label={`${i + 1} of ${CARDS.length}: ${c.title}`} aria-hidden={i !== at}
              className="w-full shrink-0 snap-center px-6 pb-2 pt-3 text-center">
              <div className="relative mx-auto mb-5 grid h-40 w-40 place-items-center" aria-hidden>
                <span className={`morph absolute inset-2 ${c.blob}`} />
                <span className={`bob absolute right-2 top-4 h-4 w-4 rounded-full ${c.dot}`} />
                <span className="bob absolute bottom-5 left-1 h-3 w-3 rounded-full border-2 border-ink/30" style={{ animationDelay: "-1.4s" }} />
                <span className={`relative ${c.blob.split(" ").slice(1).join(" ")}`}><Icon name={c.icon} size={64} /></span>
              </div>
              <h2 className="font-display text-[1.625rem] font-extrabold leading-tight tracking-tight">{c.title}</h2>
              <p className="mx-auto mt-2 max-w-xs text-base leading-relaxed text-ink2">{c.body}</p>
              <Link href={c.href} onClick={close} tabIndex={i === at ? 0 : -1} className="mt-3 inline-flex min-h-11 items-center gap-1 text-[0.9375rem] font-bold text-brandink hover:underline">{c.cta}<Icon name="arrow" size={16} /></Link>
            </section>
          ))}
        </div>

        <div className="mt-2 flex items-center gap-3 px-5">
          <div className="flex flex-1 gap-1" role="tablist" aria-label="Choose a card">
            {CARDS.map((c, i) => (
              <button key={c.key} type="button" role="tab" aria-selected={i === at} aria-label={`Card ${i + 1}: ${c.title}`} onClick={() => go(i)}
                className="grid h-11 w-8 place-items-center">
                <span className={`block h-2.5 rounded-full transition-all ${i === at ? "w-7 bg-ink" : "w-2.5 bg-mist"}`} />
              </button>
            ))}
          </div>
          {at > 0 && <button type="button" className="btn-ghost" onClick={() => go(at - 1)}>Back</button>}
          <button type="button" data-haptic={last ? "soft" : "tick"} className="btn-primary px-6" onClick={() => (last ? close() : go(at + 1))}>{last ? "Let's go" : "Next"}</button>
        </div>
      </div>
    </div>
  );
}
