"use client";
import { sb } from "./supabase";
import type { Profile } from "./types";

export type Rsvp = { user_id: string; going: boolean; user?: Profile };
export type Planned = {
  id: string; host: string; title: string; about: string | null; is_private: boolean;
  starts_at: string; duration_min: number; room_id: string | null; cancelled_at: string | null; created_at: string; circle_id?: string | null;
  hostp: Profile; scheduled_room_rsvps: Rsvp[]; room?: { live: boolean } | null;
};

export const PLAN_SELECT = "*, hostp:profiles!scheduled_rooms_host_fkey(*), scheduled_room_rsvps(user_id,going), room:rooms!scheduled_rooms_room_id_fkey(live)";

/** Plans still worth showing: not cancelled, not finished, and started no more than 2 hours ago (or live now). */
export async function loadUpcoming(limit = 30) {
  // Also nudges the reminder job, so in-app reminders arrive even if the database timer is off.
  sb().rpc("room_reminder_tick").then(() => {}, () => {});
  const since = new Date(Date.now() - 2 * 3600_000).toISOString();
  const { data } = await sb().from("scheduled_rooms").select(PLAN_SELECT).is("cancelled_at", null).gte("starts_at", since).order("starts_at").limit(limit);
  return ((data || []) as Planned[]).filter((p) => !p.room_id || p.room?.live);
}

export type PlanState = "live" | "ended" | "cancelled" | "due" | "soon" | "later";
export function planState(p: Planned): PlanState {
  if (p.cancelled_at) return "cancelled";
  if (p.room_id) return p.room?.live ? "live" : "ended";
  const ms = new Date(p.starts_at).getTime() - Date.now();
  if (ms <= 0) return "due";
  if (ms <= 60 * 60_000) return "soon";
  return "later";
}

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
/** "Today, 6:30 pm" / "Tomorrow, 9:00 am" / "Tue 2 Dec, 6:30 pm" in the viewer's own time zone. */
export function whenLabel(iso: string) {
  const d = new Date(iso), now = new Date(), tmr = new Date(now.getTime() + 86400_000);
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  if (sameDay(d, now)) return `Today, ${time}`;
  if (sameDay(d, tmr)) return `Tomorrow, ${time}`;
  const day = d.toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short", ...(d.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}) });
  return `${day}, ${time}`;
}
/** "in 25 min", "in 3 h", "in 4 days" */
export function untilLabel(iso: string) {
  const m = Math.round((new Date(iso).getTime() - Date.now()) / 60000);
  if (m <= 0) return "starting now";
  if (m < 60) return `in ${m} min`;
  if (m < 48 * 60) return `in ${Math.round(m / 60)} h`;
  return `in ${Math.round(m / 1440)} days`;
}
export const tzName = () => {
  try {
    const short = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" }).formatToParts(new Date()).find((x) => x.type === "timeZoneName")?.value;
    return short || Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch { return "your time"; }
};
/** Value for <input type="datetime-local"> in the viewer's own time zone. */
export function toLocalInput(d: Date) {
  const z = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}
export const dateBadge = (iso: string) => {
  const d = new Date(iso);
  return { mon: d.toLocaleDateString(undefined, { month: "short" }), day: d.getDate() };
};
