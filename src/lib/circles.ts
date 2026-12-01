"use client";
import { sb } from "./supabase";
import { PLAN_SELECT, type Planned } from "./scheduled";
import type { Profile } from "./types";

export type CircleStyle = "peer" | "guided";
export type Circle = {
  id: string; name: string; about: string | null; style: CircleStyle; lead: string | null; created_by: string | null;
  every_days: 7 | 14 | 28; first_at: string; tz: string; duration_min: number; conversation_id: string | null;
  archived_at: string | null; created_at: string;
};
export type CircleMember = { circle_id: string; user_id: string; joined_at: string; agreed_at: string; p: Profile };
export type CircleInvite = { circle_id: string; user_id: string; invited_by: string; created_at: string; p?: Profile; by?: Profile };

export const MAX_SEATS = 8;

export const STYLE: Record<CircleStyle, { label: string; hint: string }> = {
  peer: { label: "Peer circle", hint: "Everyone brings cases and takes turns leading" },
  guided: { label: "Guided circle", hint: "A senior psychologist leads. Good for students and early-career members" },
};

export const REPEAT: { days: 7 | 14 | 28; label: string }[] = [
  { days: 7, label: "Every week" },
  { days: 14, label: "Every 2 weeks" },
  { days: 28, label: "Every 4 weeks" },
];

/** The agreement every member makes when they create or join a circle. Shown again when a circle room opens. */
export const PLEDGE = "I won't share client names or any detail that could identify a client, such as their workplace, school, address or a rare life event. I'll keep what members share inside the circle.";
export const PLEDGE_SHORT = "No client names or identifying details. Use initials or a general description, and keep what's shared here inside the circle.";

/** "Every other Thursday, 8:00 pm" in the viewer's own time zone, from the next meeting's date. */
export function repeatLabel(c: Pick<Circle, "every_days">, nextIso: string) {
  const d = new Date(nextIso);
  const day = d.toLocaleDateString(undefined, { weekday: "long" });
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const lead = c.every_days === 7 ? `Every ${day}` : c.every_days === 14 ? `Every other ${day}` : `${day}s, every 4 weeks`;
  return `${lead}, ${time}`;
}

export const viewerTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata"; } catch { return "Asia/Kolkata"; } };

export type CircleCard = Circle & { circle_members: { user_id: string; p: Profile }[]; next: Planned | null; live: Planned | null };

/** My circles (newest activity first) with their members and the next or live meeting. Also plans any missing meeting. */
export async function loadMyCircles(meId: string) {
  const { data: rows } = await sb().from("circle_members").select("circle_id").eq("user_id", meId);
  const ids = ((rows || []) as { circle_id: string }[]).map((r) => r.circle_id);
  if (!ids.length) return [] as CircleCard[];
  await Promise.all(ids.map((id) => sb().rpc("circle_ensure_next", { cid: id }).then(() => {}, () => {})));
  const [{ data: cs }, { data: plans }] = await Promise.all([
    sb().from("circles").select("*, circle_members(user_id, p:profiles!circle_members_user_id_fkey(*))").in("id", ids).order("created_at", { ascending: false }),
    sb().from("scheduled_rooms").select(PLAN_SELECT).in("circle_id", ids).is("cancelled_at", null)
      .gte("starts_at", new Date(Date.now() - 6 * 3600_000).toISOString()).order("starts_at"),
  ]);
  const ps = (plans || []) as (Planned & { circle_id: string })[];
  return ((cs || []) as CircleCard[]).map((c) => ({
    ...c,
    live: ps.find((p) => p.circle_id === c.id && p.room_id && p.room?.live) || null,
    next: ps.find((p) => p.circle_id === c.id && !p.room_id && new Date(p.starts_at).getTime() > Date.now() - 3600_000) || null,
  })).sort((a, b) => Number(!!a.archived_at) - Number(!!b.archived_at));
}

export type MyInvite = CircleInvite & { circle: Circle & { circle_members: { user_id: string }[] } };
export async function loadMyInvites(meId: string) {
  const { data } = await sb().from("circle_invites")
    .select("*, by:profiles!circle_invites_invited_by_fkey(*), circle:circles(*, circle_members(user_id))")
    .eq("user_id", meId).order("created_at", { ascending: false });
  return ((data || []) as MyInvite[]).filter((i) => i.circle && !i.circle.archived_at);
}
