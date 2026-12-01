"use client";
import { useEffect, useState } from "react";
import { sb } from "./supabase";
import { POST_SELECT, type Post } from "@/components/PostCard";
import type { ResourceKind } from "@/components/Library";
import type { PsyEvent } from "./events";
import { today, type Job } from "./jobs";
import type { Profile } from "./types";

export type Topic = { slug: string; name: string };
export type ResourceHit = { id: string; title: string; url: string; description: string | null; kind: ResourceKind };
export type Results = {
  q: string; people: Profile[]; mentors: Set<string>; topics: Topic[]; posts: Post[];
  resources: ResourceHit[]; events: PsyEvent[]; jobs: Job[];
};
export const EMPTY: Results = { q: "", people: [], mentors: new Set(), topics: [], posts: [], resources: [], events: [], jobs: [] };

/** Text safe to drop into an ilike pattern: no wildcards, and none of the characters PostgREST filters treat specially. */
const clean = (s: string) => s.replace(/[%_\\,()*:"]/g, " ").replace(/\s+/g, " ").trim();

let topicCache: Topic[] | null = null;
async function allTopics() {
  if (!topicCache) { const { data } = await sb().from("topics").select("*").order("name"); topicCache = (data || []) as Topic[]; }
  return topicCache;
}

/** People search. Uses search_people() (fix 022), which hides held accounts and blocks in both directions.
 *  Until that SQL is run, falls back to a plain profile search that still hides held accounts and people you blocked. */
async function findPeople(meId: string, q: string, n: number): Promise<Profile[]> {
  const r = await sb().rpc("search_people", { q, lim: n });
  if (!r.error) return (r.data || []) as Profile[];
  const s = clean(q);
  if (!s) return [];
  const p = `%${s}%`;
  const [{ data }, { data: blocks }] = await Promise.all([
    sb().from("profiles").select("*").neq("id", meId).eq("status", "active").not("consent_at", "is", null)
      .or(`full_name.ilike.${p},username.ilike.${p},headline.ilike.${p},city.ilike.${p}`).limit(n),
    sb().from("blocks").select("blocked").eq("blocker", meId),
  ]);
  const hide = new Set(((blocks || []) as { blocked: string }[]).map((b) => b.blocked));
  return ((data || []) as Profile[]).filter((x) => !hide.has(x.id));
}

/** Searches people, topics, posts, library links, upcoming events and open jobs at once. `n` caps each group. */
export async function searchAll(meId: string, raw: string, n: number): Promise<Results> {
  const q = raw.trim();
  const s = clean(q);
  if (!q) return EMPTY;
  const p = `%${s}%`;
  const since = new Date(Date.now() - 6 * 3600e3).toISOString(); // events that started in the last few hours still count
  const none = { data: [] };
  const [people, topics, posts, resources, events, jobs] = await Promise.all([
    findPeople(meId, q, n),
    allTopics(),
    s ? sb().from("posts").select(POST_SELECT).ilike("body", p).order("created_at", { ascending: false }).limit(n) : none,
    s ? sb().from("resources").select("id,title,url,description,kind").eq("hidden", false).or(`title.ilike.${p},description.ilike.${p}`).order("created_at", { ascending: false }).limit(n) : none,
    s ? sb().from("events").select("*").eq("hidden", false).gte("starts_at", since).or(`title.ilike.${p},description.ilike.${p},organiser.ilike.${p},city.ilike.${p}`).order("starts_at").limit(n) : none,
    // Open jobs only (fix 024). Until that SQL is run this just comes back empty.
    s ? sb().from("job_posts").select("*").eq("hidden", false).eq("open", true)
      .or(`title.ilike.${p},organisation.ilike.${p},city.ilike.${p},description.ilike.${p}`).order("created_at", { ascending: false }).limit(n) : none,
  ]);
  const ids = people.map((x) => x.id);
  const { data: offers } = ids.length ? await sb().from("mentor_offers").select("user_id").eq("open", true).in("user_id", ids) : none;
  const low = q.toLowerCase();
  const topicHits = topics.filter((t) => t.name.toLowerCase().includes(low) || t.slug.includes(low))
    .sort((a, b) => Number(b.name.toLowerCase().startsWith(low)) - Number(a.name.toLowerCase().startsWith(low)));
  return {
    q, people, mentors: new Set(((offers || []) as { user_id: string }[]).map((o) => o.user_id)),
    topics: topicHits, posts: (posts.data || []) as Post[],
    resources: (resources.data || []) as ResourceHit[], events: (events.data || []) as PsyEvent[],
    jobs: ((jobs.data || []) as Job[]).filter((j) => !j.closes_on || j.closes_on >= today()),
  };
}

/** Debounced search as you type. `loading` is true while a newer query is still on its way. */
export function useSearch(meId: string, q: string, n: number, wait = 250) {
  const [res, setRes] = useState<Results>(EMPTY);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!q.trim()) { setRes(EMPTY); setLoading(false); return; }
    let live = true;
    setLoading(true);
    const t = setTimeout(async () => {
      const r = await searchAll(meId, q, n);
      if (live) { setRes(r); setLoading(false); }
    }, wait);
    return () => { live = false; clearTimeout(t); };
  }, [meId, q, n, wait]);
  return { res, loading, refresh: async () => setRes(await searchAll(meId, q, n)) };
}

export const totalOf = (r: Results) => r.people.length + r.topics.length + r.posts.length + r.resources.length + r.events.length + r.jobs.length;

/** Splits text around the matching words so they can be highlighted. */
export function marks(text: string, q: string): { t: string; hit: boolean }[] {
  const words = q.trim().split(/\s+/).filter((w) => w.length > 0).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length || !text) return [{ t: text || "", hit: false }];
  const re = new RegExp(`(${words.join("|")})`, "gi");
  // With one capture group, split puts the matches at the odd positions.
  return text.split(re).map((t, i) => ({ t, hit: i % 2 === 1 })).filter((x) => x.t);
}

/** A short window of a long post around the first match. */
export function snippet(body: string, q: string, len = 140) {
  const flat = body.replace(/\s+/g, " ");
  const i = flat.toLowerCase().indexOf(q.trim().toLowerCase());
  if (flat.length <= len || i < 0) return flat.length <= len ? flat : flat.slice(0, len) + "…";
  const start = Math.max(0, i - 40);
  return (start ? "…" : "") + flat.slice(start, start + len) + (start + len < flat.length ? "…" : "");
}

const RECENT = "psy_recent_search";
export function recentSearches(): string[] { try { return JSON.parse(localStorage.getItem(RECENT) || "[]"); } catch { return []; } }
export function rememberSearch(q: string) {
  const s = q.trim(); if (s.length < 2) return;
  try { localStorage.setItem(RECENT, JSON.stringify([s, ...recentSearches().filter((x) => x.toLowerCase() !== s.toLowerCase())].slice(0, 6))); } catch { /* ignore */ }
}
export function clearSearches() { try { localStorage.removeItem(RECENT); } catch { /* ignore */ } }
