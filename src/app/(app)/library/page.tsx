"use client";
import { TilesLoading } from "@/components/Skeleton";
import { GrowNav } from "@/components/GrowNav";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { Icon } from "@/components/Icon";
import { Seg } from "@/components/Seg";
import {
  KINDS, LibIcon, ReportResourceDialog, ShareResourceSheet, domainOf, kindLabel,
  type Resource, type ResourceKind, type Topic,
} from "@/components/Library";
import { displayName, timeAgo, type Profile } from "@/lib/types";
import { friendlyError, toast } from "@/lib/toast";

type Tab = "browse" | "saved" | "mine" | "reports";
type ReportRow = { id: string; reason: string; description: string | null; status: string; created_at: string; reporter: Profile; resource: Resource | null };

const SELECT = "*, author:profiles!resources_author_fkey(*), resource_votes(user_id)";

export default function Library() {
  const { me } = useAuth();
  const [tab, setTab] = useState<Tab>("browse");
  const [items, setItems] = useState<Resource[] | null>(null);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [saved, setSaved] = useState<Set<string>>(new Set());
  const [topic, setTopic] = useState("");
  const [kind, setKind] = useState<ResourceKind | "">("");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<"new" | "helpful">("new");
  const [only, setOnly] = useState("");          // a single shared link opened from /library?r=<id>
  const [share, setShare] = useState(false);
  const [report, setReport] = useState<Resource | null>(null);
  const [menu, setMenu] = useState("");
  const [reports, setReports] = useState<ReportRow[]>([]);


  useEffect(() => {
    const r = new URLSearchParams(window.location.search).get("r");
    if (r) setOnly(r);
    sb().from("topics").select("*").order("name").then(({ data }: { data: Topic[] | null }) => setTopics(data || []));
  }, []);
  // Wait a moment after typing before searching.
  useEffect(() => { const t = setTimeout(() => setQuery(q), 300); return () => clearTimeout(t); }, [q]);

  const loadSaved = useCallback(async () => {
    const { data } = await sb().from("resource_saves").select("resource_id").eq("user_id", me!.id);
    const ids = new Set(((data || []) as { resource_id: string }[]).map((d) => d.resource_id));
    setSaved(ids);
    return ids;
  }, [me]);

  const load = useCallback(async () => {
    if (me!.is_admin) {
      const { data } = await sb().from("resource_reports")
        .select("*, reporter:profiles!resource_reports_reporter_fkey(*), resource:resources(" + SELECT + ")")
        .order("created_at", { ascending: false }).limit(200);
      setReports((data || []) as unknown as ReportRow[]);
    }
    if (tab === "reports") return;
    const ids = await loadSaved();
    let req = sb().from("resources").select(SELECT).order("created_at", { ascending: false }).limit(200);
    if (only) req = req.eq("id", only);
    else {
      if (tab === "saved") { if (!ids.size) { setItems([]); return; } req = req.in("id", [...ids]); }
      if (tab === "mine") req = req.eq("author", me!.id);
      if (topic) req = req.contains("topics", [topic]);
      if (kind) req = req.eq("kind", kind);
      const s = query.replace(/[%,()*\\"']/g, " ").trim();
      if (s) req = req.or(`title.ilike.%${s}%,description.ilike.%${s}%,url.ilike.%${s}%`);
    }
    const { data } = await req;
    setItems((data || []) as Resource[]);
  }, [tab, only, topic, kind, query, me, loadSaved]);

  useEffect(() => { load(); }, [load]);
  useLive(load, 60000);

  const list = useMemo(() => {
    const l = items || [];
    return sort === "helpful" ? [...l].sort((a, b) => b.resource_votes.length - a.resource_votes.length || b.created_at.localeCompare(a.created_at)) : l;
  }, [items, sort]);
  const topicName = (s: string) => topics.find((t) => t.slug === s)?.name || s;
  const openReports = reports.filter((r) => r.status === "open");

  // Optimistic toggles so taps feel instant; the next load corrects anything that failed.
  const toggleHelpful = async (r: Resource) => {
    const on = r.resource_votes.some((v) => v.user_id === me!.id);
    setItems((l) => l && l.map((x) => x.id !== r.id ? x : { ...x, resource_votes: on ? x.resource_votes.filter((v) => v.user_id !== me!.id) : [...x.resource_votes, { user_id: me!.id }] }));
    const { error } = on
      ? await sb().from("resource_votes").delete().match({ resource_id: r.id, user_id: me!.id })
      : await sb().from("resource_votes").insert({ resource_id: r.id, user_id: me!.id });
    if (error) { toast.error("Couldn't save that. Try again."); load(); }
  };
  const toggleSave = async (r: Resource) => {
    const on = saved.has(r.id);
    setSaved((s) => { const n = new Set(s); if (on) n.delete(r.id); else n.add(r.id); return n; });
    const { error } = on
      ? await sb().from("resource_saves").delete().match({ resource_id: r.id, user_id: me!.id })
      : await sb().from("resource_saves").insert({ resource_id: r.id, user_id: me!.id });
    if (error) { toast.error("Couldn't save that. Try again."); load(); return; }
    if (on) toast("Removed from Saved"); else toast.ok("Saved", "Find it under the Saved tab.");
    if (on && tab === "saved") setItems((l) => l && l.filter((x) => x.id !== r.id));
  };
  const copyLink = async (r: Resource) => {
    const url = `${location.origin}/library?r=${r.id}`;
    try { if (navigator.share) await navigator.share({ title: r.title, text: `${r.title} on PsyHuddle`, url }); else { await navigator.clipboard.writeText(url); toast("Link copied"); } } catch { /* cancelled */ }
  };
  const remove = async (r: Resource) => {
    if (!confirm(`Delete "${r.title}" from the library?`)) return;
    const { error } = await sb().from("resources").delete().eq("id", r.id);
    if (error) toast.error(friendlyError(error, "delete it")); else { toast.ok("Deleted"); setItems((l) => l && l.filter((x) => x.id !== r.id)); }
  };
  // Admin: keep the link (dismiss its reports and show it again) or remove it.
  const review = async (rid: string, keep: boolean) => {
    if (keep) {
      await sb().from("resource_reports").update({ status: "dismissed" }).eq("resource_id", rid).eq("status", "open");
      await sb().from("resources").update({ hidden: false }).eq("id", rid);
    } else {
      if (!confirm("Remove this link from the library for everyone?")) return;
      await sb().from("resources").delete().eq("id", rid);
    }
    load();
  };

  const filtersOn = !!(topic || kind || query);
  const tabs: [Tab, React.ReactNode][] = [["browse", "Browse"], ["saved", <>Saved{saved.size > 0 && <span className="ml-1 text-muted">{saved.size}</span>}</>], ["mine", "Shared by me"]];
  if (me!.is_admin) tabs.push(["reports", <>Reports{openReports.length > 0 && <span className="ml-1 text-accentink">{openReports.length}</span>}</>]);

  return (
    <div className="space-y-4">
      <GrowNav at="library" />
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="h1">Library</h1>
          <p className="muted">Papers, tools and reading lists shared by the circle.</p>
        </div>
        <button data-haptic="tick" className="btn-primary shrink-0" onClick={() => setShare(true)}><Icon name="plus" size={18} />Share</button>
      </div>

      <Seg items={tabs} value={tab} onChange={(t) => { setTab(t); setOnly(""); setMenu(""); }} />

      {tab !== "reports" && !only && (
        <div className="space-y-3">
          <div className="relative">
            <Icon name="search" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input !rounded-full !pl-11" type="search" placeholder="Search titles, descriptions, sites" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search the library" />
          </div>
          <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5" aria-label="Type">
            <button data-haptic="tick" onClick={() => setKind("")} className={`shrink-0 ${!kind ? "chip-on" : "chip-off"}`}>All types</button>
            {KINDS.map(([k, , plural]) => <button key={k} data-haptic="tick" onClick={() => setKind(kind === k ? "" : k)} className={`shrink-0 gap-1.5 ${kind === k ? "chip-on" : "chip-off"}`}><LibIcon name={k} size={16} />{plural}</button>)}
          </div>
          <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5" aria-label="Topic">
            <button data-haptic="tick" onClick={() => setTopic("")} className={`shrink-0 !min-h-10 !px-3 !text-sm ${!topic ? "chip-on" : "chip-off"}`}>All topics</button>
            {topics.map((t) => <button key={t.slug} data-haptic="tick" onClick={() => setTopic(topic === t.slug ? "" : t.slug)} className={`shrink-0 !min-h-10 !px-3 !text-sm ${topic === t.slug ? "chip-on" : "chip-off"}`}>#{t.name}</button>)}
          </div>
          <div className="flex items-center gap-2 text-sm">
            <span className="text-muted">{items ? `${list.length} ${list.length === 1 ? "resource" : "resources"}` : "Loading…"}</span>
            {filtersOn && <button className="font-bold text-brandink" onClick={() => { setTopic(""); setKind(""); setQ(""); }}>Clear filters</button>}
            <div className="ml-auto flex rounded-full bg-surface p-1">
              {([["new", "Newest"], ["helpful", "Most helpful"]] as const).map(([k, l]) => (
                <button key={k} data-haptic="tick" onClick={() => setSort(k)} aria-pressed={sort === k} className={`rounded-full px-3 py-1.5 font-bold ${sort === k ? "bg-ink text-brand" : "text-muted"}`}>{l}</button>
              ))}
            </div>
          </div>
        </div>
      )}

      {only && (
        <div className="flex items-center gap-2 rounded-2xl bg-c1 px-4 py-2.5 text-sm">
          <span className="flex-1">Showing one shared resource.</span>
          <button className="font-bold text-brandink" onClick={() => { setOnly(""); window.history.replaceState(null, "", "/library"); }}>See the whole library</button>
        </div>
      )}

      {tab !== "reports" && !items && <TilesLoading label="Loading the library" />}
      {tab !== "reports" && items && list.length === 0 && (
        <div className="card py-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><LibIcon name={tab === "saved" ? "bookmark" : "book"} size={26} /></div>
          <div className="font-bold">{only ? "This resource isn't available" : filtersOn ? "Nothing matches" : tab === "saved" ? "Nothing saved yet" : tab === "mine" ? "You haven't shared anything yet" : "The library is empty"}</div>
          <p className="muted mx-auto max-w-xs">{only ? "It may have been deleted." : filtersOn ? "Try another word, type or topic." : tab === "saved" ? "Tap the bookmark on any resource to keep it here. Only you can see your Saved list." : "Share a paper, tool or reading list that helped you."}</p>
          {!filtersOn && tab !== "saved" && !only && <button className="btn-primary mt-4" onClick={() => setShare(true)}><Icon name="plus" size={18} />Share a resource</button>}
          {filtersOn && !only && <button className="btn-primary mt-4" onClick={() => { setTopic(""); setKind(""); setQ(""); setQuery(""); }}>Clear filters</button>}
          {!filtersOn && tab === "saved" && <button className="btn-primary mt-4" onClick={() => setTab("browse")}>Browse the library</button>}
        </div>
      )}

      {tab !== "reports" && (
        <div className="space-y-3">
          {list.map((r, i) => {
            const helpful = r.resource_votes.some((v) => v.user_id === me!.id);
            const isSaved = saved.has(r.id);
            const mine = r.author.id === me!.id;
            return (
              <article key={r.id} id={r.id} className="rise card !rounded-[28px] !p-[18px]" style={{ "--i": i } as React.CSSProperties}>
                {r.hidden && <div className="mb-3 rounded-2xl bg-c2 px-3 py-2 text-[0.8125rem] font-semibold text-accentink">Hidden from members after reports. {me!.is_admin ? "Review it in the Reports tab." : "An admin will review it."}</div>}
                <div className="flex items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-c1 px-2.5 py-1 text-[0.8125rem] font-bold text-brandink"><LibIcon name={r.kind} size={15} />{kindLabel(r.kind)}</span>
                  <span className="min-w-0 truncate text-[0.8125rem] text-muted">{domainOf(r.url)}</span>
                  <div className="relative ml-auto -mr-1.5">
                    <button className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink" aria-label="More" onClick={() => setMenu(menu === r.id ? "" : r.id)}><Icon name="more" size={20} /></button>
                    {menu === r.id && (
                      <div className="menu w-44">
                        <button onClick={() => { setMenu(""); copyLink(r); }}>Share in PsyHuddle</button>
                        {!mine && <button className="text-danger" onClick={() => { setMenu(""); setReport(r); }}>Report link</button>}
                        {(mine || me!.is_admin) && <button className="text-danger" onClick={() => { setMenu(""); remove(r); }}>Delete</button>}
                      </div>
                    )}
                  </div>
                </div>
                <a href={r.url} target="_blank" rel="noopener noreferrer nofollow ugc" className="group mt-2 flex items-start gap-1.5 text-[1.0625rem] font-bold leading-snug text-ink hover:underline">
                  <span className="min-w-0 break-words">{r.title}</span>
                  <LibIcon name="external" size={16} className="mt-1 text-muted group-hover:text-ink" />
                </a>
                {r.description && <p className="mt-1.5 line-clamp-4 whitespace-pre-wrap text-[0.9375rem] leading-relaxed text-ink2">{r.description}</p>}
                {r.topics.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {r.topics.map((t) => <button key={t} className="tag hover:border-ink/40" onClick={() => { setOnly(""); setTopic(t); }}>#{topicName(t)}</button>)}
                  </div>
                )}
                <div className="mt-3 flex items-center gap-2 border-t border-mist pt-3">
                  <Link href={`/u/${r.author.username}`} className="flex min-w-0 flex-1 items-center gap-2">
                    <Avatar p={r.author} size={30} />
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-x-1.5 text-sm"><span className="truncate font-semibold">{mine ? "You" : displayName(r.author)}</span><Badge role={r.author.role} team={r.author.team_title} /></span>
                      <span className="block text-xs text-muted">Shared {timeAgo(r.created_at)}</span>
                    </span>
                  </Link>
                  <button data-haptic={helpful ? "soft" : "tick"} aria-pressed={helpful} aria-label={helpful ? "Remove helpful" : "Mark helpful"} onClick={() => toggleHelpful(r)}
                    className={`tap flex h-10 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-sm font-bold transition-colors ${helpful ? "bg-brand text-onbrand" : "bg-cream text-ink"}`}>
                    <LibIcon name="helpful" size={17} filled={helpful} />
                    <span className="hidden min-[380px]:inline">Helpful</span>{r.resource_votes.length > 0 && <span>{r.resource_votes.length}</span>}
                  </button>
                  <button data-haptic={isSaved ? "soft" : "tick"} aria-pressed={isSaved} aria-label={isSaved ? "Remove from Saved" : "Save"} onClick={() => toggleSave(r)}
                    className={`tap grid h-10 w-10 shrink-0 place-items-center rounded-full transition-colors ${isSaved ? "bg-ink text-brand" : "bg-cream text-ink"}`}>
                    <LibIcon name="bookmark" size={18} filled={isSaved} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {tab === "reports" && (
        <div className="space-y-2">
          {reports.length === 0 && <div className="card muted">No reported links.</div>}
          {Object.values(reports.reduce<Record<string, ReportRow[]>>((g, r) => { const k = r.resource?.id || r.id; (g[k] ||= []).push(r); return g; }, {})).map((group) => {
            const res = group[0].resource;
            const open = group.filter((g) => g.status === "open").length;
            return (
              <div key={res?.id || group[0].id} className={`card space-y-2 ${open ? "" : "opacity-60"}`}>
                {res ? (
                  <div>
                    <a href={res.url} target="_blank" rel="noopener noreferrer nofollow" className="font-bold underline">{res.title}</a>
                    <div className="text-xs text-muted">{domainOf(res.url)} · shared by <Link className="underline" href={`/u/${res.author.username}`}>{displayName(res.author)}</Link> · {res.hidden ? <b className="text-accentink">hidden</b> : "visible"}</div>
                  </div>
                ) : <div className="text-sm text-muted">Link already deleted</div>}
                {group.map((r) => (
                  <p key={r.id} className="text-sm"><b>{r.reason}</b>{r.description ? `: ${r.description}` : ""} <span className="text-muted">· {displayName(r.reporter)} · {timeAgo(r.created_at)} · {r.status}</span></p>
                ))}
                {res && open > 0 && (
                  <div className="flex gap-2 pt-1">
                    <button className="btn-ghost" onClick={() => review(res.id, true)}>Keep link</button>
                    <button className="btn-primary" onClick={() => review(res.id, false)}>Remove link</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {share && <ShareResourceSheet topics={topics} onClose={() => setShare(false)} onShared={() => { setShare(false); setTab("mine"); setOnly(""); setTopic(""); setKind(""); setQ(""); toast.ok("Shared with the circle", "It's now in the library. Find it under Shared by me."); }} />}
      {report && <ReportResourceDialog resource={report} onClose={() => { setReport(null); load(); }} />}
    </div>
  );
}
