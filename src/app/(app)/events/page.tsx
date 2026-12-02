"use client";
import { TilesLoading } from "@/components/Skeleton";
import { GrowNav } from "@/components/GrowNav";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Icon } from "@/components/Icon";
import { Seg } from "@/components/Seg";
import { EventCard, EventForm, useEventTopics } from "@/components/Events";
import { endOf, myZone, zoneAbbr, type PsyEvent, type Remind } from "@/lib/events";

type Tab = "upcoming" | "going" | "mine" | "review";
type Where = "all" | "online" | "in_person";
type Report = { id: string; event_id: string; reason: string; note: string | null; created_at: string };
const SELECT = "*, host_profile:profiles!events_host_fkey(*)";

export default function Events() {
  const { me } = useAuth();
  const router = useRouter();
  const topics = useEventTopics();
  const [events, setEvents] = useState<PsyEvent[]>([]);
  const [mine, setMine] = useState<Record<string, Remind>>({});
  const [tab, setTab] = useState<Tab>("upcoming");
  const [where, setWhere] = useState<Where>("all");
  const [topic, setTopic] = useState("");
  const [q, setQ] = useState("");
  const [show, setShow] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new")) { setShow(true); window.history.replaceState(null, "", "/events"); }
  }, []);

  const load = useCallback(async () => {
    // Upcoming and recent events (things posted long ago and already over drop off), plus every event I posted.
    const since = new Date(Date.now() - 14 * 86400e3).toISOString();
    const [{ data: ev }, { data: g }, { data: own }] = await Promise.all([
      sb().from("events").select(SELECT).gte("starts_at", since).order("starts_at").limit(300),
      sb().from("event_going").select("event_id, remind").eq("user_id", me!.id),
      sb().from("events").select(SELECT).eq("host", me!.id).lt("starts_at", since).order("starts_at", { ascending: false }).limit(50),
    ]);
    setEvents([...((ev || []) as PsyEvent[]), ...((own || []) as PsyEvent[])]);
    setMine(Object.fromEntries(((g || []) as { event_id: string; remind: Remind }[]).map((r) => [r.event_id, r.remind])));
    if (me!.is_admin) {
      const { data: r } = await sb().from("event_reports").select("id, event_id, reason, note, created_at").eq("status", "open").order("created_at", { ascending: false });
      setReports((r || []) as Report[]);
    }
    setLoaded(true);
  }, [me]);
  useEffect(() => { load(); }, [load]);
  useLive(load, 60000);

  const list = useMemo(() => {
    const now = new Date();
    const s = q.trim().toLowerCase();
    let l = events;
    if (tab === "upcoming") l = l.filter((e) => endOf(e) > now && !e.hidden);
    if (tab === "going") l = l.filter((e) => mine[e.id] && endOf(e) > now);
    if (tab === "mine") l = l.filter((e) => e.host === me!.id).sort((a, b) => b.starts_at.localeCompare(a.starts_at));
    if (tab === "review") { const ids = new Set(reports.map((r) => r.event_id)); l = l.filter((e) => e.hidden || ids.has(e.id)); }
    if (where === "online") l = l.filter((e) => e.format !== "in_person");
    if (where === "in_person") l = l.filter((e) => e.format !== "online");
    if (topic) l = l.filter((e) => e.topics.includes(topic));
    if (s) l = l.filter((e) => [e.title, e.city, e.country, e.venue, e.organiser, e.description].some((x) => x?.toLowerCase().includes(s)));
    return l;
  }, [events, mine, tab, where, topic, q, reports, me]);

  const goingCount = events.filter((e) => mine[e.id] && endOf(e) > new Date()).length;
  const tabs: [Tab, React.ReactNode][] = [["upcoming", "Upcoming"], ["going", `I'm going${goingCount ? ` (${goingCount})` : ""}`], ["mine", "Posted by me"]];
  if (me!.is_admin) tabs.push(["review", `Review${reports.length ? ` (${new Set(reports.map((r) => r.event_id)).size})` : ""}`]);

  // Group by the viewer's local day so the list reads like a calendar.
  const groups: { day: string; items: PsyEvent[] }[] = [];
  for (const e of list) {
    const d = new Date(e.starts_at);
    const today = new Date(); const tmr = new Date(Date.now() + 86400e3);
    const same = (a: Date, b: Date) => a.toDateString() === b.toDateString();
    const day = endOf(e) > new Date() && d < new Date() ? "Happening now" : same(d, today) ? "Today" : same(d, tmr) ? "Tomorrow" : d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(e); else groups.push({ day, items: [e] });
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <GrowNav at="events" />
      <div className="flex items-center gap-2">
        <h1 className="h1">Events</h1>
        <button className={`ml-auto ${show ? "btn-ghost" : "btn-primary"}`} onClick={() => setShow(!show)}>{show ? "Cancel" : <><Icon name="plus" size={18} />Post an event</>}</button>
      </div>
      <p className="muted">Webinars, workshops and conferences for people in psychology, in India and worldwide. Times are shown in your time zone ({zoneAbbr(myZone())}).</p>
      {show && <EventForm onCancel={() => setShow(false)} onSaved={(id) => { setShow(false); router.push(`/events/${id}`); }} />}

      <Seg items={tabs} value={tab} onChange={setTab} />
      <div className="flex flex-wrap items-center gap-2">
        {([["all", "Anywhere"], ["online", "Online"], ["in_person", "In person"]] as [Where, string][]).map(([k, l]) => (
          <button key={k} data-haptic="tick" onClick={() => setWhere(k)} className={`shrink-0 ${where === k ? "chip-on" : "chip-off"} !min-h-10 !px-3.5 !text-sm`}>{l}</button>
        ))}
        <label className="relative ml-auto min-w-[150px] flex-1 sm:max-w-[220px]">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" size={16} /></span>
          <input className="w-full rounded-full border-[1.5px] border-mist bg-surface py-2 pl-9 pr-3 text-[0.9375rem] outline-none focus:border-brandink" placeholder="Search title or city" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search events" />
        </label>
      </div>
      <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
        <button data-haptic="tick" onClick={() => setTopic("")} className={`shrink-0 ${!topic ? "chip-on" : "chip-off"} !min-h-10 !px-3.5 !text-sm`}>All topics</button>
        {topics.map((t) => <button key={t.slug} data-haptic="tick" onClick={() => setTopic(topic === t.slug ? "" : t.slug)} className={`shrink-0 ${topic === t.slug ? "chip-on" : "chip-off"} !min-h-10 !px-3.5 !text-sm`}>{t.name}</button>)}
      </div>

      {tab === "review" && <p className="rounded-2xl bg-c2/60 px-3 py-2 text-sm">Events that members reported. An event is hidden after 3 reports from members who joined 7+ days ago. Open one to keep it (clears the reports) or remove it.</p>}

      {!loaded && <TilesLoading label="Loading events" />}
      {loaded && list.length === 0 && (
        <div className="card py-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><Icon name="calendar" size={26} /></div>
          <div className="font-bold">{tab === "going" ? "You haven't said you're going to anything yet" : tab === "mine" ? "You haven't posted an event yet" : tab === "review" ? "Nothing to review" : where !== "all" || topic || q ? "No events match these filters" : "No upcoming events yet"}</div>
          <p className="muted">{tab === "review" ? "" : "Know about a webinar or workshop colleagues would like? Post it."}</p>
          {(where !== "all" || topic || q) && tab !== "review" ? <button className="btn-primary mt-4" onClick={() => { setWhere("all"); setTopic(""); setQ(""); }}>Clear filters</button>
            : tab !== "review" && !show && <button className="btn-primary mt-4" onClick={() => setShow(true)}><Icon name="plus" size={18} />Post an event</button>}
        </div>
      )}

      {groups.map((g, gi) => (
        <section key={g.day + gi} className="space-y-3">
          <h2 className="sec mt-2">{g.day}</h2>
          {g.items.map((e, i) => <EventCard key={e.id} e={e} going={mine[e.id]} onGoing={load} topics={topics} i={i} />)}
        </section>
      ))}
    </div>
  );
}
