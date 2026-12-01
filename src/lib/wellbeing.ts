import { sb } from "./supabase";

/**
 * Private wellbeing check-in (fix 033). A once-a-day "How are you doing?" card on Home with five plain
 * answers. It is not a clinical tool: no scores, no diagnoses. Answers are stored in tables only the
 * member can read (no admin access), and each answer just changes which support we point to.
 */
export type Feeling = "good" | "okay" | "stretched" | "low" | "struggling";

export const FEELINGS: { key: Feeling; label: string; dot: string }[] = [
  { key: "good", label: "Doing well", dot: "bg-brand" },
  { key: "okay", label: "Okay", dot: "bg-[#C9DE7A]" },
  { key: "stretched", label: "Stretched", dot: "bg-[#FFD166]" },
  { key: "low", label: "Running low", dot: "bg-[#F4A261]" },
  { key: "struggling", label: "Having a hard time", dot: "bg-accent" },
];
export const feelingLabel = (f: Feeling) => FEELINGS.find((x) => x.key === f)?.label || f;

/** What we say back. Plain, warm, no clinical words. */
export const REPLY: Record<Feeling, { title: string; body: string }> = {
  good: { title: "Glad to hear it", body: "If you have a little room today, a live huddle is a nice way to give some of that back." },
  okay: { title: "Thanks for checking in", body: "Okay is a fine place to be. The circle is here if the day gets heavier." },
  stretched: { title: "That sounds like a lot", body: "Holding space for others takes energy. A short break or a chat with peers can help." },
  low: { title: "Thanks for being honest", body: "You look after others every day. Let someone look after you too, even a little." },
  struggling: { title: "We're glad you told us", body: "You don't have to carry this alone. Free, confidential support is a call away, any time." },
};

export type Helpline = { name: string; detail: string; call?: string; text?: string; url?: string };
export type CountryHelp = { lines: Helpline[]; emergency: string };

/** Free, confidential helplines. Keyed by the country names in countries.ts. Checked 1 Dec 2026. */
export const HELPLINES: Record<string, CountryHelp> = {
  India: {
    lines: [
      { name: "Tele MANAS", detail: "Government of India · free · 24 hours · many Indian languages", call: "14416" },
      { name: "Tele MANAS (toll free)", detail: "Same service, other number", call: "1-800-891-4416" },
    ],
    emergency: "112",
  },
  "United States": { lines: [{ name: "988 Suicide & Crisis Lifeline", detail: "Free · 24 hours · call or text", call: "988", text: "988" }], emergency: "911" },
  Canada: { lines: [{ name: "988 Suicide Crisis Helpline", detail: "Free · 24 hours · call or text", call: "988", text: "988" }], emergency: "911" },
  "United Kingdom": { lines: [{ name: "Samaritans", detail: "Free · 24 hours", call: "116 123" }, { name: "Shout", detail: "Free · 24 hours · text SHOUT", text: "85258" }], emergency: "999" },
  Ireland: { lines: [{ name: "Samaritans", detail: "Free · 24 hours", call: "116 123" }], emergency: "112" },
  Australia: { lines: [{ name: "Lifeline", detail: "24 hours", call: "13 11 14" }], emergency: "000" },
  "New Zealand": { lines: [{ name: "Need to talk? 1737", detail: "Free · 24 hours · call or text", call: "1737", text: "1737" }], emergency: "111" },
  "United Arab Emirates": { lines: [{ name: "National mental support line", detail: "Free · Arabic and English", call: "800 4673" }], emergency: "999" },
  Singapore: { lines: [{ name: "Samaritans of Singapore (SOS)", detail: "24 hours", call: "1767" }], emergency: "995" },
};

/** Directory of free helplines in many more countries, for members elsewhere. */
export const FIND_A_HELPLINE: Helpline = { name: "Find A Helpline", detail: "Free, confidential helplines in many countries", url: "https://findahelpline.com" };

export function helpFor(country: string | null | undefined): { country: string; help: CountryHelp } | null {
  if (country && HELPLINES[country]) return { country, help: HELPLINES[country] };
  return null;
}

export const telHref = (n: string) => `tel:${n.replace(/[^\d+]/g, "")}`;
export const smsHref = (n: string) => `sms:${n.replace(/[^\d+]/g, "")}`;

export type Prefs = { prompts_on: boolean; snoozed_until: string | null };
export type Checkin = { id: string; feeling: Feeling; created_at: string };
const DAY = 864e5;
/** Start of the next day on this device, so "Not today" lasts until midnight. */
const tomorrow = () => { const d = new Date(); d.setHours(24, 0, 0, 0); return d; };
const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();

/** null = fix 033 not run yet (tables missing), so the feature stays out of the way. */
export async function loadWellbeing(uid: string): Promise<{ prefs: Prefs; last: Checkin[] } | null> {
  const [p, c] = await Promise.all([
    sb().from("wellbeing_prefs").select("prompts_on, snoozed_until").eq("user_id", uid).maybeSingle(),
    sb().from("wellbeing_checkins").select("id, feeling, created_at").eq("user_id", uid).order("created_at", { ascending: false }).limit(14),
  ]);
  if (p.error || c.error) return null;
  return { prefs: (p.data as Prefs) || { prompts_on: true, snoozed_until: null }, last: (c.data || []) as Checkin[] };
}

/** Show the Home card? From a member's second day, once a day, and never when off or snoozed for today. */
export function isDue(joined: string, w: { prefs: Prefs; last: Checkin[] }, now = Date.now()) {
  if (!w.prefs.prompts_on) return false;
  if (now - new Date(joined).getTime() < DAY) return false;
  if (w.prefs.snoozed_until && new Date(w.prefs.snoozed_until).getTime() > now) return false;
  const last = w.last[0];
  return !last || !sameDay(new Date(last.created_at), new Date(now));
}

export async function savePrefs(uid: string, patch: Partial<Prefs>) {
  return sb().from("wellbeing_prefs").upsert({ user_id: uid, ...patch }, { onConflict: "user_id" });
}

export async function checkIn(uid: string, feeling: Feeling) {
  return sb().from("wellbeing_checkins").insert({ user_id: uid, feeling }).select("id, feeling, created_at").single();
}

export const snoozeToday = (uid: string) => savePrefs(uid, { snoozed_until: tomorrow().toISOString() });
