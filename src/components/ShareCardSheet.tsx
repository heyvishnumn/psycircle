"use client";
import { useEffect, useRef, useState } from "react";
import { renderCard, type CardFormat, type CardInput } from "@/lib/shareCard";
import { dayText, timeText, zoneAbbr, placeText as eventPlace, costText, KIND_LABEL, FORMAT_LABEL, type PsyEvent } from "@/lib/events";
import { closingText, placeText as jobPlace, TYPE_SHORT, type Job } from "@/lib/jobs";
import type { Planned } from "@/lib/scheduled";
import { displayName, ROLE_LABEL, type Profile } from "@/lib/types";
import { toast } from "@/lib/toast";
import { Icon } from "./Icon";

// Who can make a picture of what (the card goes outside PsyHuddle, so it is stricter than a link):
//  - posts: only your own. Other members' words and names never leave the app as a picture.
//  - events and jobs: anyone who can see them, while they are not hidden after reports and not over.
//  - rooms: only public scheduled rooms that are still to come or live now.
// Cards never name anyone except the person sharing. Blocks need nothing extra here: anything you can
// open has already passed them.

export type ShareTarget = { card: CardInput; url: string; text: string; file: string };

const myZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { return undefined; } };

export function postCard(p: { id: string; body: string; topic: string }, me: Profile, topicName: string): ShareTarget {
  return {
    card: { kind: "post", tag: `#${topicName}`, body: p.body, byline: { name: displayName(me), sub: me.team_title || ROLE_LABEL[me.role], avatar: me.avatar_url }, cta: "Join the conversation" },
    url: `${location.origin}/posts/${p.id}`,
    text: "From my post on PsyHuddle, a trusted circle for the psychology community.",
    file: "psyhuddle-post",
  };
}

export function eventCard(e: PsyEvent): ShareTarget {
  const tz = e.time_zone || "Asia/Kolkata";
  const s = e.starts_at;
  const sameDay = e.ends_at && dayText(s, tz) === dayText(e.ends_at, tz);
  const when = `${dayText(s, tz)}, ${timeText(s, tz)}${sameDay ? ` to ${timeText(e.ends_at!, tz)}` : ""} ${zoneAbbr(tz, new Date(s))}`;
  const facts = [{ icon: "calendar", text: when }, { icon: "pin", text: eventPlace(e) || FORMAT_LABEL[e.format] }, { icon: "ticket", text: costText(e) }];
  return {
    card: { kind: "event", tag: `${KIND_LABEL[e.kind]} · ${FORMAT_LABEL[e.format]}`, title: e.title, body: e.organiser || undefined, facts, cta: "RSVP" },
    url: `${location.origin}/events/${e.id}`,
    text: `${e.title}, ${when}. Details and RSVP on PsyHuddle:`,
    file: "psyhuddle-event",
  };
}

export function roomCard(r: Planned, me: Profile, live: boolean): ShareTarget {
  const d = new Date(r.starts_at);
  const tz = myZone();
  const when = live ? "Live now" : `${dayText(r.starts_at, tz)}, ${timeText(r.starts_at, tz)} ${zoneAbbr(tz || "Asia/Kolkata", d)}`;
  const mine = r.host === me.id;
  return {
    card: {
      kind: "room", tag: live ? "Live voice room" : "Voice room", title: r.title, body: r.about || undefined,
      facts: [{ icon: "calendar", text: `${when} · ${r.duration_min} min` }, { icon: "mic", text: "Listen in, raise your hand to speak" }],
      byline: mine ? { name: displayName(me), sub: "Host", avatar: me.avatar_url } : undefined,
      cta: live ? "Join live" : "RSVP",
    },
    url: `${location.origin}/rooms/upcoming/${r.id}`,
    text: `${mine ? "I'm hosting" : "Join"} "${r.title}", a voice room on PsyHuddle${live ? ", live now" : `, ${when}`}:`,
    file: "psyhuddle-room",
  };
}

export function jobCard(j: Job): ShareTarget {
  const facts = [{ icon: "pin", text: jobPlace(j) }];
  if (j.pay) facts.push({ icon: "ticket", text: j.pay });
  if (j.experience) facts.push({ icon: "briefcase", text: j.experience });
  const close = closingText(j);
  if (close) facts.push({ icon: "calendar", text: close });
  return {
    card: { kind: "job", tag: `Hiring · ${TYPE_SHORT[j.job_type]}`, title: j.title, body: j.organisation, facts, cta: "Apply" },
    url: `${location.origin}/jobs/${j.id}`,
    text: `${j.title} at ${j.organisation}. Apply on PsyHuddle:`,
    file: "psyhuddle-job",
  };
}

/** Pop-up with a preview of the card, Square or Story, and Share / Save / Copy link. */
export function ShareCardSheet({ target, onClose }: { target: ShareTarget; onClose: () => void }) {
  const [format, setFormat] = useState<CardFormat>("square");
  const [img, setImg] = useState<{ format: CardFormat; url: string; file: File } | null>(null);
  const [err, setErr] = useState("");
  const made = useRef<Record<string, { url: string; file: File }>>({});

  useEffect(() => {
    let live = true;
    const have = made.current[format];
    if (have) { setImg({ format, ...have }); return; }
    setImg(null); setErr("");
    renderCard(target.card, format, location.host).then((blob) => {
      const file = new File([blob], `${target.file}-${format}.png`, { type: "image/png" });
      const url = URL.createObjectURL(blob);
      made.current[format] = { url, file };
      if (live) setImg({ format, url, file });
    }, () => live && setErr("Couldn't make the picture. Try again."));
    return () => { live = false; };
  }, [format, target]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    const urls = made.current;
    return () => { document.removeEventListener("keydown", esc); Object.values(urls).forEach((m) => URL.revokeObjectURL(m.url)); };
  }, [onClose]);

  const ready = img && img.format === format;
  const canShareFile = typeof navigator !== "undefined" && !!ready && !!navigator.canShare?.({ files: [img.file] });

  const share = async () => {
    if (!ready) return;
    try {
      // The link goes in the text: some apps drop a separate url when a file is attached.
      await navigator.share({ files: [img.file], text: `${target.text}\n${target.url}` });
    } catch (e) {
      if ((e as Error)?.name !== "AbortError") save();
    }
  };
  const save = () => {
    if (!ready) return;
    const a = document.createElement("a");
    a.href = img.url; a.download = img.file.name;
    document.body.appendChild(a); a.click(); a.remove();
    toast.ok("Picture saved", "Post it on WhatsApp or Instagram, and paste the link with it.");
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(target.url); toast("Link copied"); } catch { toast(target.url); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="Share as a picture" className="slidein max-h-[94vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-surface p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-lg sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h2 className="font-display text-xl font-extrabold tracking-tight">Share as a picture</h2>
          <button className="ml-auto grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink" aria-label="Close" onClick={onClose}><Icon name="x" size={20} /></button>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-1 rounded-full bg-cream p-1 text-sm font-bold" role="tablist" aria-label="Picture size">
          {(["square", "story"] as const).map((f) => (
            <button key={f} role="tab" aria-selected={format === f} className={`h-10 rounded-full transition-colors ${format === f ? "bg-ink text-brand" : "text-ink2"}`} onClick={() => setFormat(f)}>
              {f === "square" ? "Square" : "Story"}
            </button>
          ))}
        </div>
        <p className="mt-2 text-center text-[0.8125rem] text-muted">{format === "square" ? "For feed posts and WhatsApp chats" : "For Instagram stories and WhatsApp status"}</p>
        <div className="mt-2 grid place-items-center rounded-3xl bg-soft p-3">
          <div className={`grid w-full place-items-center ${format === "story" ? "max-w-[190px]" : "max-w-[300px]"}`} style={{ aspectRatio: format === "story" ? "9 / 16" : "1 / 1" }}>
            {ready
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={img.url} alt="Preview of the picture" className="h-full w-full rounded-2xl object-contain shadow-md" />
              : <span className="text-sm text-muted">{err || "Making your picture…"}</span>}
          </div>
        </div>
        <div className="mt-3 grid gap-2">
          {canShareFile
            ? <button className="btn-primary w-full justify-center" disabled={!ready} onClick={share} data-haptic="send"><Icon name="share" size={18} />Share picture</button>
            : <button className="btn-primary w-full justify-center" disabled={!ready} onClick={save}><Icon name="download" size={18} />Save picture</button>}
          <div className="grid grid-cols-2 gap-2">
            {canShareFile && <button className="btn-ghost justify-center" disabled={!ready} onClick={save}><Icon name="download" size={18} />Save</button>}
            <button className={`btn-ghost justify-center ${canShareFile ? "" : "col-span-2"}`} onClick={copy}><Icon name="link" size={18} />Copy link</button>
          </div>
        </div>
        <p className="mt-3 text-[0.8125rem] text-muted">The picture links back to this page on PsyHuddle. People who aren&apos;t members yet are asked to join first.</p>
      </div>
    </div>
  );
}
