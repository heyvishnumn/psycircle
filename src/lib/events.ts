"use client";
import { useEffect } from "react";
import { sb } from "./supabase";
import type { Profile } from "./types";

export type EventKind = "webinar" | "workshop" | "conference" | "talk" | "other";
export type EventFormat = "online" | "in_person" | "hybrid";
export type Remind = "none" | "1h" | "1d";
export type PsyEvent = {
  id: string; host: string; title: string; description: string; kind: EventKind;
  starts_at: string; ends_at: string | null; time_zone: string; format: EventFormat;
  venue: string | null; city: string | null; country: string | null; link: string | null;
  topics: string[]; is_free: boolean; cost_note: string | null; organiser: string | null;
  going_count: number; hidden: boolean; created_at: string;
  host_profile?: Profile;
};

export const KIND_LABEL: Record<EventKind, string> = { webinar: "Webinar", workshop: "Workshop", conference: "Conference", talk: "Talk", other: "Event" };
export const FORMAT_LABEL: Record<EventFormat, string> = { online: "Online", in_person: "In person", hybrid: "Online + in person" };
export const REMIND_LABEL: Record<Remind, string> = { none: "No reminder", "1h": "1 hour before", "1d": "1 day before" };
export const EVENT_REPORT_REASONS = ["Spam or promotion", "Misleading or fake", "Not related to psychology", "Offensive", "Other"];
/** Feed topics that make sense as event topics (the feed's "Events" and "Jobs" topics are left out). */
export const SKIP_TOPICS = ["events", "jobs"];

/** When an event stops being "upcoming": its end time, or 3 hours after the start if it has none. */
export const endOf = (e: Pick<PsyEvent, "starts_at" | "ends_at">) => new Date(e.ends_at || new Date(new Date(e.starts_at).getTime() + 3 * 3600e3).toISOString());
export const isLiveNow = (e: PsyEvent) => new Date(e.starts_at) <= new Date() && endOf(e) > new Date();

export const myZone = () => { try { const z = Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata"; return z === "Asia/Calcutta" ? "Asia/Kolkata" : z; } catch { return "Asia/Kolkata"; } };

/** Common zones first, then every zone the browser knows. */
export function zoneList(): string[] {
  const common = ["Asia/Kolkata", "Asia/Dubai", "Asia/Singapore", "Asia/Dhaka", "Asia/Kathmandu", "Asia/Colombo", "Europe/London", "Europe/Berlin", "America/New_York", "America/Chicago", "America/Los_Angeles", "Australia/Sydney", "UTC"];
  let all: string[] = [];
  try { all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone") || []; } catch { /* old browser */ }
  return [...new Set([myZone(), ...common, ...all])];
}

/** Short name of a zone at a moment, e.g. "IST" or "GMT+1". */
export function zoneAbbr(tz: string, at = new Date()) {
  try { return new Intl.DateTimeFormat("en-IN", { timeZone: tz, timeZoneName: "short" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value || tz; } catch { return tz; }
}
export function zoneLabel(tz: string) {
  const city = tz.split("/").pop()!.replace(/_/g, " ").replace("Calcutta", "Kolkata");
  return `${city} (${zoneAbbr(tz)})`;
}

// Wall-clock parts of a moment in a zone.
function partsIn(ms: number, tz: string) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(ms));
  const g = (t: string) => +(p.find((x) => x.type === t)?.value || 0);
  return { y: g("year"), mo: g("month"), d: g("day"), h: g("hour") % 24, mi: g("minute"), s: g("second") };
}
const offsetMs = (ms: number, tz: string) => { const p = partsIn(ms, tz); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(ms / 1000) * 1000; };

/** "2026-12-05" + "18:30" in "Asia/Kolkata" -> the real moment (as an ISO string). */
export function zonedToIso(date: string, time: string, tz: string) {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offsetMs(guess, tz);
  const o2 = offsetMs(t, tz);
  if (guess - o2 !== t) t = guess - o2;
  return new Date(t).toISOString();
}
/** The reverse, for filling the edit form: the date and time inputs' values in a zone. */
export function isoToZoned(iso: string, tz: string) {
  const p = partsIn(new Date(iso).getTime(), tz);
  const z = (n: number) => String(n).padStart(2, "0");
  return { date: `${p.y}-${z(p.mo)}-${z(p.d)}`, time: `${z(p.h)}:${z(p.mi)}` };
}

/** "Sat, 6 Dec" in the viewer's own zone (or the given one). */
export const dayText = (iso: string, tz?: string) => new Date(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: tz });
export const timeText = (iso: string, tz?: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).replace(/\s?(am|pm)$/i, (m) => " " + m.trim().toUpperCase());
/** Calendar block: month + day number in the viewer's zone. */
export const dateBlock = (iso: string) => {
  const d = new Date(iso);
  return { mon: d.toLocaleDateString("en-IN", { month: "short" }).toUpperCase(), day: d.getDate() };
};
export function whenText(e: Pick<PsyEvent, "starts_at" | "ends_at">) {
  const s = e.starts_at; const en = e.ends_at;
  const z = zoneAbbr(myZone(), new Date(s));
  if (!en) return `${dayText(s)}, ${timeText(s)} ${z}`;
  if (dayText(s) === dayText(en)) return `${dayText(s)}, ${timeText(s)} to ${timeText(en)} ${z}`;
  return `${dayText(s)}, ${timeText(s)} to ${dayText(en)}, ${timeText(en)} ${z}`;
}
/** "In the host's time: 7:00 PM GMT", shown only when the host's zone differs from the viewer's. */
export function hostTimeText(e: Pick<PsyEvent, "starts_at" | "time_zone">) {
  const mine = myZone();
  if (!e.time_zone || e.time_zone === mine || offsetMs(new Date(e.starts_at).getTime(), e.time_zone) === offsetMs(new Date(e.starts_at).getTime(), mine)) return "";
  return `${dayText(e.starts_at, e.time_zone)}, ${timeText(e.starts_at, e.time_zone)} ${zoneAbbr(e.time_zone, new Date(e.starts_at))} where it's hosted`;
}
export function placeText(e: Pick<PsyEvent, "format" | "venue" | "city" | "country">) {
  const where = [e.venue, e.city, e.country].filter(Boolean).join(", ");
  if (e.format === "online") return "Online";
  return e.format === "hybrid" ? `Online + ${where}` : where;
}
export const costText = (e: Pick<PsyEvent, "is_free" | "cost_note">) => (e.is_free ? "Free" : e.cost_note || "Paid");

// ---------- Add to calendar ----------
const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const icsEsc = (s: string) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/[,;]/g, (m) => "\\" + m);
export function googleCalUrl(e: PsyEvent, url: string) {
  const q = new URLSearchParams({ action: "TEMPLATE", text: e.title, dates: `${icsDate(e.starts_at)}/${icsDate(endOf(e).toISOString())}`, details: [e.description, e.link, url].filter(Boolean).join("\n\n"), location: e.format === "online" ? e.link || "Online" : placeText(e) });
  return `https://calendar.google.com/calendar/render?${q}`;
}
export function downloadIcs(e: PsyEvent, url: string) {
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//PsyHuddle//Events//EN", "BEGIN:VEVENT", `UID:${e.id}@psyhuddle`, `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(e.starts_at)}`, `DTEND:${icsDate(endOf(e).toISOString())}`, `SUMMARY:${icsEsc(e.title)}`,
    `DESCRIPTION:${icsEsc([e.description, e.link, url].filter(Boolean).join("\n\n"))}`, `LOCATION:${icsEsc(e.format === "online" ? e.link || "Online" : placeText(e))}`, `URL:${url}`,
    "BEGIN:VALARM", "TRIGGER:-PT1H", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(e.title)}`, "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  a.download = e.title.replace(/[^\w ]+/g, "").trim().slice(0, 40).replace(/ +/g, "-") + ".ics";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Turns due event reminders (for everyone) into notifications every few minutes while the app is open,
 *  then asks the server to send their phone pushes. The free plan has no clock job, so open apps do it. */
export function useEventReminders(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const run = async () => {
      if (document.visibilityState !== "visible") return;
      const { data, error } = await sb().rpc("deliver_event_reminders");
      if (!error && (data as number) > 0) import("./push").then((m) => m.pushSoon()).catch(() => {});
    };
    const first = setTimeout(run, 4000);
    const t = setInterval(run, 5 * 60 * 1000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [on]);
}
