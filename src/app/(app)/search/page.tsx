"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "@/components/Auth";
import { Icon } from "@/components/Icon";
import { Seg } from "@/components/Seg";
import { LikersSheet } from "@/components/LikersSheet";
import { PostCard, type Post } from "@/components/PostCard";
import { ReportDialog } from "@/components/ReportDialog";
import { useTopics } from "@/components/TopicsSheet";
import { EventHit, JobHit, PersonHit, PostHit, ResourceHitRow, TopicHit } from "@/components/SearchResults";
import { clearSearches, recentSearches, rememberSearch, totalOf, useSearch } from "@/lib/search";
import { toast } from "@/lib/toast";

type Tab = "all" | "people" | "topics" | "posts" | "library" | "events" | "jobs";

/** One search for everything: people, topics, posts, library links, events and jobs. */
export default function Search() {
  const { me } = useAuth();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const [recent, setRecent] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const { topics, follows, toggleFollow, topicName } = useTopics(me!.id);
  const { res, loading, refresh } = useSearch(me!.id, q, 20);
  const [report, setReport] = useState<{ user: string; post: string } | null>(null);
  const [likersOf, setLikersOf] = useState<{ id: string; kind: "likes" | "helpful" } | null>(null);
  const closeLikers = useCallback(() => setLikersOf(null), []);

  // Start from ?q= (typed in the side search box) and keep the address in step, so Back returns to these results.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setQ(p.get("q") || "");
    const t = p.get("tab") as Tab | null; if (t) setTab(t);
    setRecent(recentSearches());
    input.current?.focus();
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      const url = q.trim() ? `/search?q=${encodeURIComponent(q.trim())}${tab !== "all" ? `&tab=${tab}` : ""}` : "/search";
      window.history.replaceState(null, "", url);
    }, 600);
    return () => clearTimeout(t);
  }, [q, tab]);

  const go = () => rememberSearch(q);
  const following = (slug: string) => !!follows?.includes(slug);
  const follow = (slug: string) => toggleFollow(slug).then((r) => r && toast(r));
  const share = async (p: Post) => {
    const url = `${location.origin}/posts/${p.id}`;
    try { if (navigator.share) await navigator.share({ title: "PsyHuddle", text: p.body.slice(0, 100), url }); else { await navigator.clipboard.writeText(url); toast("Link copied"); } } catch { /* cancelled */ }
  };

  const typed = q.trim();
  const counts: Record<Tab, number> = { all: totalOf(res), people: res.people.length, topics: res.topics.length, posts: res.posts.length, library: res.resources.length, events: res.events.length, jobs: res.jobs.length };
  const label = (t: Tab, name: string) => typed && res.q && counts[t] ? `${name} ${counts[t] >= 20 && t !== "topics" ? "20+" : counts[t]}` : name;
  const tabs: [Tab, React.ReactNode][] = [["all", "All"], ["people", label("people", "People")], ["topics", label("topics", "Topics")], ["posts", label("posts", "Posts")], ["library", label("library", "Library")], ["events", label("events", "Events")], ["jobs", label("jobs", "Jobs")]];

  const group = (t: Tab, title: string, n: number, body: React.ReactNode) => counts[t] > 0 && (
    <section className="card !p-3">
      <h2 className="sec mb-1 px-2">{title} {counts[t] > n && <button onClick={() => setTab(t)}>See all</button>}</h2>
      {body}
    </section>
  );
  const show = (t: Tab) => tab === "all" || tab === t;
  const n = (t: Tab) => (tab === "all" ? (t === "people" ? 4 : 3) : 20);

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => router.back()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-ink hover:bg-surface" aria-label="Back"><Icon name="back" /></button>
        <form className="relative flex-1" role="search" onSubmit={(e) => { e.preventDefault(); go(); input.current?.blur(); }}>
          <Icon name="search" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
          <input ref={input} type="search" enterKeyHint="search" className="input !rounded-full !pl-11 !pr-11" placeholder="People, topics, posts…" aria-label="Search"
            value={q} onChange={(e) => setQ(e.target.value)} maxLength={100} />
          {q && <button type="button" onClick={() => { setQ(""); input.current?.focus(); }} className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink" aria-label="Clear search"><Icon name="x" size={16} /></button>}
        </form>
      </div>

      {!typed && (
        <>
          {recent.length > 0 && (
            <section>
              <h2 className="sec mb-2">Recent searches <button onClick={() => { clearSearches(); setRecent([]); }}>Clear</button></h2>
              <div className="flex flex-wrap gap-2">
                {recent.map((r) => <button key={r} data-haptic="tick" className="chip-off !min-h-10 !px-3 !text-sm" onClick={() => setQ(r)}><Icon name="search" size={14} />{r}</button>)}
              </div>
            </section>
          )}
          <section className="card !p-3">
            <h2 className="sec mb-1 px-2">Browse topics</h2>
            {topics.map((t) => <TopicHit key={t.slug} t={t} q="" following={following(t.slug)} onToggle={() => follow(t.slug)} />)}
          </section>
          <p className="px-1 text-[0.8125rem] text-muted">Search finds members by name, city, speciality or what they mentor on, plus posts, library links, upcoming events and open jobs. To browse members by role, use <Link href="/network?tab=find" className="font-semibold text-brandink">Find people</Link>.</p>
        </>
      )}

      {typed && (
        <>
          <Seg<Tab> items={tabs} value={tab} onChange={setTab} />
          {loading && res.q !== typed && <p className="muted px-1" aria-live="polite">Searching…</p>}
          {!loading && res.q && totalOf(res) === 0 && (
            <div className="card py-10 text-center">
              <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><Icon name="search" size={26} /></div>
              <div className="font-bold">Nothing for “{typed}”</div>
              <p className="muted">Try a shorter word, a city or a speciality.</p>
              <Link href="/network?tab=invite" className="btn-primary mx-auto mt-4 w-fit px-6">Invite your Psy circle</Link>
            </div>
          )}
          {res.q && totalOf(res) > 0 && tab !== "all" && counts[tab] === 0 && <p className="muted px-1">No {tab === "library" ? "library links" : tab} match “{typed}”.</p>}

          {show("people") && group("people", "People", n("people"), res.people.slice(0, n("people")).map((p) => <PersonHit key={p.id} p={p} q={typed} mentor={res.mentors.has(p.id)} onGo={go} />))}
          {show("topics") && group("topics", "Topics", n("topics"), res.topics.slice(0, n("topics")).map((t) => <TopicHit key={t.slug} t={t} q={typed} following={following(t.slug)} onToggle={() => follow(t.slug)} onGo={go} />))}
          {tab === "all" && group("posts", "Posts", 3, res.posts.slice(0, 3).map((p) => <PostHit key={p.id} p={p} q={typed} onGo={go} />))}
          {tab === "posts" && (
            <div className="space-y-3">
              {res.posts.map((p, i) => (
                <PostCard key={p.id} p={p} me={me!} index={i} topicName={topicName} onChanged={refresh}
                  onTopic={(slug) => router.push(`/feed?topic=${slug}`)}
                  onReport={(user, post) => setReport({ user, post })} onShare={share}
                  onPeople={(id, kind) => setLikersOf({ id, kind })} onToast={(t) => toast(t)} />
              ))}
            </div>
          )}
          {show("library") && group("library", "Library", n("library"), res.resources.slice(0, n("library")).map((r) => <ResourceHitRow key={r.id} r={r} q={typed} onGo={go} />))}
          {show("events") && group("events", "Upcoming events", n("events"), res.events.slice(0, n("events")).map((e) => <EventHit key={e.id} e={e} q={typed} onGo={go} />))}
          {show("jobs") && group("jobs", "Open jobs", n("jobs"), res.jobs.slice(0, n("jobs")).map((j) => <JobHit key={j.id} j={j} q={typed} onGo={go} />))}
        </>
      )}
      {likersOf && <LikersSheet postId={likersOf.id} kind={likersOf.kind} onClose={closeLikers} />}
      {report && <ReportDialog userId={report.user} postId={report.post} onClose={() => setReport(null)} />}
    </div>
  );
}
