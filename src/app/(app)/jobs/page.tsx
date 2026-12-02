"use client";
import { TilesLoading } from "@/components/Skeleton";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { GrowNav } from "@/components/GrowNav";
import { Icon } from "@/components/Icon";
import { Seg } from "@/components/Seg";
import { JobCard, JobForm } from "@/components/Jobs";
import { JOB_SELECT, TYPE_SHORT, isClosed, type Job, type JobType } from "@/lib/jobs";

type Tab = "open" | "mine" | "review";
type Where = "all" | "remote" | "near";
type Report = { job_id: string };

export default function Jobs() {
  const { me } = useAuth();
  const router = useRouter();
  const [jobs, setJobs] = useState<Job[]>([]);
  const [tab, setTab] = useState<Tab>("open");
  const [type, setType] = useState<JobType | "">("");
  const [where, setWhere] = useState<Where>("all");
  const [forMe, setForMe] = useState(false);
  const [q, setQ] = useState("");
  const [show, setShow] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("new")) { setShow(true); window.history.replaceState(null, "", "/jobs"); }
  }, []);

  const load = useCallback(async () => {
    const { data } = await sb().from("job_posts").select(JOB_SELECT).order("created_at", { ascending: false }).limit(300);
    setJobs((data || []) as Job[]);
    if (me!.is_admin) {
      const { data: r } = await sb().from("job_reports").select("job_id").eq("status", "open");
      setReports((r || []) as Report[]);
    }
    setLoaded(true);
  }, [me]);
  useEffect(() => { load(); }, [load]);
  useLive(load, 60000);

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    let l = jobs;
    if (tab === "open") l = l.filter((j) => !isClosed(j) && !j.hidden);
    if (tab === "mine") l = l.filter((j) => j.poster === me!.id);
    if (tab === "review") { const ids = new Set(reports.map((r) => r.job_id)); l = l.filter((j) => j.hidden || ids.has(j.id)); }
    if (type) l = l.filter((j) => j.job_type === type);
    if (where === "remote") l = l.filter((j) => j.workplace !== "on_site");
    if (where === "near") { const c = me!.city?.trim().toLowerCase(); l = l.filter((j) => (c && j.city?.trim().toLowerCase() === c) || j.workplace === "remote"); }
    if (forMe) l = l.filter((j) => j.open_to.length === 0 || j.open_to.includes(me!.role));
    if (s) l = l.filter((j) => [j.title, j.organisation, j.city, j.country, j.description, j.qualifications].some((x) => x?.toLowerCase().includes(s)));
    return l;
  }, [jobs, tab, type, where, forMe, q, reports, me]);

  const mineCount = jobs.filter((j) => j.poster === me!.id).length;
  const tabs: [Tab, React.ReactNode][] = [["open", "Open roles"], ["mine", `Posted by me${mineCount ? ` (${mineCount})` : ""}`]];
  if (me!.is_admin) tabs.push(["review", `Review${reports.length || jobs.some((j) => j.hidden) ? ` (${new Set([...reports.map((r) => r.job_id), ...jobs.filter((j) => j.hidden).map((j) => j.id)]).size})` : ""}`]);
  const canPost = me!.status === "active";
  const filtered = !!(type || where !== "all" || forMe || q);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <GrowNav at="jobs" />
      <div className="flex items-center gap-2">
        <h1 className="h1">Jobs</h1>
        {canPost && <button className={`ml-auto ${show ? "btn-ghost" : "btn-primary"}`} onClick={() => setShow(!show)}>{show ? "Cancel" : <><Icon name="plus" size={18} />Post an opening</>}</button>}
      </div>
      <p className="muted">Openings in clinics, hospitals, schools, NGOs and labs, from members of PsyHuddle. Internships and research assistant posts too.</p>
      {!canPost && <p className="rounded-2xl bg-c2/60 px-3 py-2 text-sm">{me!.status === "waitlisted" ? "You're on the pilot waiting list. You can look around, and you'll be able to post openings once you're let in." : "Your account is on hold, so you can't post openings right now."}</p>}
      {show && <JobForm onCancel={() => setShow(false)} onSaved={(id) => { setShow(false); router.push(`/jobs/${id}`); }} />}

      <Seg items={tabs} value={tab} onChange={setTab} />
      <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
        <button data-haptic="tick" onClick={() => setType("")} className={`shrink-0 ${!type ? "chip-on" : "chip-off"} !min-h-10 !px-3.5 !text-sm`}>All types</button>
        {(Object.keys(TYPE_SHORT) as JobType[]).map((k) => <button key={k} data-haptic="tick" onClick={() => setType(type === k ? "" : k)} className={`shrink-0 ${type === k ? "chip-on" : "chip-off"} !min-h-10 !px-3.5 !text-sm`}>{TYPE_SHORT[k]}</button>)}
      </div>
      <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
        {([["all", "Anywhere"], ["remote", "Remote or hybrid"], ...(me!.city ? [["near", `Near ${me!.city}`]] : [])] as [Where, string][]).map(([k, l]) => (
          <button key={k} data-haptic="tick" onClick={() => setWhere(k)} className={`shrink-0 ${where === k ? "chip-on" : "chip-off"} !min-h-10 !px-3.5 !text-sm`}>{l}</button>
        ))}
        <button data-haptic="tick" aria-pressed={forMe} onClick={() => setForMe(!forMe)} className={`shrink-0 ${forMe ? "chip-on" : "chip-off"} !min-h-10 !px-3.5 !text-sm`}>{forMe && <Icon name="check" size={15} />} Suits me</button>
      </div>
      <div>
        <label className="relative block">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" size={16} /></span>
          <input className="w-full rounded-full border-[1.5px] border-mist bg-surface py-2 pl-9 pr-3 text-[0.9375rem] outline-none focus:border-brandink" placeholder="Search role, organisation or city" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search jobs" />
        </label>
      </div>

      {tab === "review" && <p className="rounded-2xl bg-c2/60 px-3 py-2 text-sm">Openings that members reported. One is hidden after 3 reports from members who joined 7+ days ago. Open it to keep it (clears the reports) or remove it.</p>}

      {!loaded && <TilesLoading label="Loading openings" />}
      {loaded && list.length === 0 && (
        <div className="card py-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><Icon name="briefcase" size={26} /></div>
          <div className="font-bold">{tab === "mine" ? "You haven't posted an opening yet" : tab === "review" ? "Nothing to review" : filtered ? "No openings match these filters" : "No openings yet"}</div>
          <p className="muted">{tab === "review" ? "" : filtered && tab === "open" ? "Try fewer filters." : "Hiring at your clinic, school or lab? Post it here for the community."}</p>
          {tab !== "review" && !show && canPost && !(filtered && tab === "open") && <button className="btn-primary mt-4" onClick={() => setShow(true)}><Icon name="plus" size={18} />Post an opening</button>}
          {filtered && tab === "open" && <button className="btn-primary mt-4" onClick={() => { setType(""); setWhere("all"); setForMe(false); setQ(""); }}>Clear filters</button>}
        </div>
      )}

      <div className="space-y-3">{list.map((j, i) => <JobCard key={j.id} j={j} i={i} />)}</div>
    </div>
  );
}
