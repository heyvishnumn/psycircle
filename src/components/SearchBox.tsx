"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import { EventHit, JobHit, PersonHit, PostHit, ResourceHitRow, TopicHit } from "./SearchResults";
import { recentSearches, rememberSearch, totalOf, useSearch } from "@/lib/search";

/** The search box in the right column: type to see the top matches right under it, Enter for every result. */
export function SearchBox({ meId }: { meId: string }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const { res, loading } = useSearch(meId, open ? q : "", 4);
  const typed = q.trim();

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [open]);

  const all = (s = typed) => { rememberSearch(s); setOpen(false); router.push(s ? `/search?q=${encodeURIComponent(s)}` : "/search"); };
  const done = () => { rememberSearch(typed); setOpen(false); setQ(""); };
  const head = (t: string) => <div className="px-2 pb-0.5 pt-2 text-xs font-bold uppercase tracking-wider text-muted">{t}</div>;

  return (
    <div ref={box} className="relative z-30">
      <form role="search" onSubmit={(e) => { e.preventDefault(); all(); }} className="relative">
        <Icon name="search" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
        <input type="search" value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => { setRecent(recentSearches()); setOpen(true); }}
          placeholder="Search people, topics" aria-label="Search people, topics, posts" maxLength={100}
          className="w-full rounded-2xl bg-surface py-3 pl-11 pr-11 text-[0.9375rem] text-ink outline-none transition placeholder:text-muted focus:ring-2 focus:ring-brand" />
        {q && <button type="button" onClick={() => setQ("")} className="absolute right-1.5 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full text-muted hover:text-ink" aria-label="Clear search"><Icon name="x" size={16} /></button>}
      </form>
      {open && (
        <div className="slidein absolute inset-x-0 top-full mt-2 max-h-[70vh] overflow-y-auto rounded-3xl border-[1.5px] border-mist bg-surface p-2 shadow-pop">
          {!typed && (
            recent.length ? (
              <>
                {head("Recent")}
                {recent.map((r) => <button key={r} onClick={() => setQ(r)} className="flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left text-sm hover:bg-cream"><Icon name="search" size={14} className="text-muted" />{r}</button>)}
              </>
            ) : <p className="px-3 py-3 text-sm text-muted">Find members by name, city or speciality, and topics, posts, library links, events and jobs.</p>
          )}
          {typed && loading && res.q !== typed && <p className="px-3 py-3 text-sm text-muted">Searching…</p>}
          {typed && res.q === typed && totalOf(res) === 0 && <p className="px-3 py-3 text-sm text-muted">Nothing for “{typed}”. Try a shorter word.</p>}
          {typed && res.q && (
            <>
              {res.people.length > 0 && <>{head("People")}{res.people.slice(0, 3).map((p) => <PersonHit key={p.id} p={p} q={typed} mentor={res.mentors.has(p.id)} onGo={done} />)}</>}
              {res.topics.length > 0 && <>{head("Topics")}{res.topics.slice(0, 2).map((t) => <TopicHit key={t.slug} t={t} q={typed} onGo={done} />)}</>}
              {res.posts.length > 0 && <>{head("Posts")}{res.posts.slice(0, 2).map((p) => <PostHit key={p.id} p={p} q={typed} onGo={done} />)}</>}
              {res.resources.length > 0 && <>{head("Library")}{res.resources.slice(0, 2).map((r) => <ResourceHitRow key={r.id} r={r} q={typed} onGo={done} />)}</>}
              {res.events.length > 0 && <>{head("Events")}{res.events.slice(0, 2).map((e) => <EventHit key={e.id} e={e} q={typed} onGo={done} />)}</>}
              {res.jobs.length > 0 && <>{head("Jobs")}{res.jobs.slice(0, 2).map((j) => <JobHit key={j.id} j={j} q={typed} onGo={done} />)}</>}
            </>
          )}
          {typed && (
            <Link href={`/search?q=${encodeURIComponent(typed)}`} onClick={done} className="mt-1 flex items-center gap-2 rounded-2xl bg-soft px-3 py-2.5 text-sm font-bold">
              <Icon name="search" size={16} /> See all results for “{typed}”
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
