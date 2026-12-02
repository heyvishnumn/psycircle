"use client";
import { DetailLoading } from "@/components/Skeleton";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Icon } from "@/components/Icon";
import { jobCard, ShareCardSheet } from "@/components/ShareCardSheet";
import { ApplyBox, JobForm, JobReportDialog, JobTags, OrgTile, PosterRow } from "@/components/Jobs";
import { JOB_SELECT, OPEN_TO_LABEL, closingText, isClosed, placeText, type Job } from "@/lib/jobs";
import { friendlyError, toast } from "@/lib/toast";

type Report = { id: string; reason: string; note: string | null; created_at: string };
type ConnRow = { id: string; requester: string; addressee: string; status: string };

export default function JobPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const [j, setJ] = useState<Job | null | undefined>(undefined);
  const [conn, setConn] = useState<ConnRow | null>(null);
  const [edit, setEdit] = useState(false);
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [picture, setPicture] = useState(false);

  const load = useCallback(async () => {
    const { data } = await sb().from("job_posts").select(JOB_SELECT).eq("id", id).maybeSingle();
    setJ(data as Job | null);
    if (!data) return;
    const p = (data as Job).poster;
    const { data: c } = await sb().from("connections").select("id,requester,addressee,status")
      .or(`and(requester.eq.${me!.id},addressee.eq.${p}),and(requester.eq.${p},addressee.eq.${me!.id})`).maybeSingle();
    setConn((c as ConnRow) || null);
    if (me!.is_admin) {
      const { data: r } = await sb().from("job_reports").select("id, reason, note, created_at").eq("job_id", id).eq("status", "open").order("created_at");
      setReports((r || []) as Report[]);
    }
  }, [id, me]);
  useEffect(() => { load(); }, [load]);
  useLive(load, 60000);

  if (j === undefined) return <DetailLoading label="Loading the opening" />;
  if (j === null) return (
    <div className="card py-10 text-center">
      <div className="font-bold">This opening isn&apos;t available</div>
      <p className="muted">It may have been removed by the member who posted it.</p>
      <Link href="/jobs" className="btn-primary mt-4">See all jobs</Link>
    </div>
  );
  if (edit) return <JobForm edit={j} onCancel={() => setEdit(false)} onSaved={() => { setEdit(false); load(); }} />;

  const own = j.poster === me!.id;
  const canManage = own || me!.is_admin;
  const closed = isClosed(j);
  const close = closingText(j);
  const url = typeof window !== "undefined" ? `${location.origin}/jobs/${j.id}` : "";
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: `${j.title} at ${j.organisation}`, text: `${j.title} at ${j.organisation} · ${placeText(j)}`, url }); else { await navigator.clipboard.writeText(url); toast("Link copied"); } } catch { /* cancelled */ }
  };
  const remove = async () => {
    setMenu(false);
    if (!confirm(own ? "Delete this opening?" : "Remove this opening as admin?")) return;
    const { error } = await sb().from("job_posts").delete().eq("id", j.id);
    if (error) toast.error(friendlyError(error, "delete the opening")); else { toast.ok("Opening deleted"); router.push("/jobs"); }
  };
  const toggleOpen = async () => {
    setMenu(false);
    const { error } = await sb().from("job_posts").update({ open: !j.open }).eq("id", j.id);
    if (error) toast.error(friendlyError(error, "update the opening")); else { toast.ok(j.open ? "Marked as filled" : "Reopened", j.open ? "It no longer shows under Open roles." : "Members can apply again."); load(); }
  };
  const keep = async () => {
    await sb().from("job_reports").update({ status: "dismissed" }).eq("job_id", j.id).eq("status", "open");
    await sb().from("job_posts").update({ hidden: false }).eq("id", j.id);
    toast.ok("Kept. Reports cleared"); load();
  };

  const row = (icon: string, label: string, value: React.ReactNode) => (
    <div className="flex gap-3">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-soft text-ink2"><Icon name={icon} size={17} /></span>
      <div className="min-w-0"><dt className="text-[0.8125rem] text-muted">{label}</dt><dd className="font-semibold">{value}</dd></div>
    </div>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/jobs" className="tap grid h-11 w-11 place-items-center rounded-2xl bg-surface" aria-label="All jobs"><Icon name="back" /></Link>
        <span className="font-bold text-muted">Jobs</span>
        <div className="relative ml-auto">
          <button className="grid h-11 w-11 place-items-center rounded-2xl bg-surface text-muted hover:text-ink" aria-label="More" onClick={() => setMenu(!menu)}><Icon name="more" size={20} /></button>
          {menu && (
            <div className="menu w-52">
              {own && <button onClick={() => { setMenu(false); setEdit(true); }}>Edit opening</button>}
              {own && <button onClick={toggleOpen}>{j.open ? "Mark as filled" : "Reopen"}</button>}
              {canManage && <button className="text-danger" onClick={remove}>{own ? "Delete opening" : "Remove (admin)"}</button>}
              {!own && <button className="text-danger" onClick={() => { setMenu(false); setReport(true); }}>Report opening</button>}
              <button onClick={() => { setMenu(false); share(); }}>Share link</button>
              {!j.hidden && !closed && <button onClick={() => { setMenu(false); setPicture(true); }}>Share as picture</button>}
            </div>
          )}
        </div>
      </div>

      {j.hidden && (
        <div className="rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">
          This opening is hidden from members after several reports. {me!.is_admin ? "Review it below." : "An admin will review it."}
        </div>
      )}

      <article className="card relative overflow-hidden !rounded-[28px] !p-5">
        <span className="aura" aria-hidden />
        <div className="relative flex gap-4">
          <OrgTile name={j.organisation} big />
          <div className="min-w-0 flex-1">
            <h1 className="font-display text-[1.5rem] font-extrabold leading-tight tracking-tight">{j.title}</h1>
            <div className="mt-0.5 text-[0.9375rem] font-semibold text-ink2">{j.organisation}</div>
          </div>
        </div>
        <div className="relative mt-3"><JobTags j={j} /></div>

        <dl className="relative mt-5 space-y-3 text-[0.9375rem]">
          {row("pin", "Location", placeText(j))}
          {j.pay && row("ticket", "Pay", j.pay)}
          {j.experience && row("briefcase", "Experience", j.experience)}
          {j.qualifications && row("cap", "Qualifications", j.qualifications)}
          {j.open_to.length > 0 && row("users", "Suits", j.open_to.map((r) => OPEN_TO_LABEL[r]).join(", "))}
          {close && row("calendar", closed ? "Status" : "Closing date", close)}
        </dl>

        <div className="relative mt-5">
          <h2 className="sec">About the role</h2>
          <p className="mt-1.5 whitespace-pre-wrap text-ink2">{j.description}</p>
        </div>

        <div className="relative mt-5"><ApplyBox j={j} conn={conn} onChange={load} /></div>
        {!j.hidden && !closed && (
          <div className="relative mt-3 flex flex-wrap gap-2">
            <button className="btn-ghost !min-h-10 !px-4 text-sm" onClick={share}><Icon name="share" size={18} />Share link</button>
            <button className="btn-ghost !min-h-10 !px-4 text-sm" onClick={() => setPicture(true)}><Icon name="camera" size={18} />Share as picture</button>
          </div>
        )}
        {own && !closed && <p className="relative mt-3 text-center text-[0.8125rem] text-muted">Found someone? Use the ⋯ menu to mark it as filled.</p>}
      </article>

      <div className="card"><PosterRow j={j} /></div>
      {!own && <p className="px-1 text-[0.8125rem] text-muted">PsyHuddle doesn&apos;t check openings. Never pay a fee to apply, and report anything that looks wrong.</p>}

      {me!.is_admin && (reports.length > 0 || j.hidden) && (
        <section className="card space-y-3">
          <h2 className="sec">Reports ({reports.length})</h2>
          {reports.map((r) => <div key={r.id} className="rounded-2xl bg-soft px-3 py-2 text-sm"><span className="font-bold">{r.reason}</span>{r.note && <> · {r.note}</>}</div>)}
          <div className="flex gap-2"><button className="btn-ghost flex-1" onClick={keep}>Keep it</button>{canManage && <button className="btn-primary flex-1 !bg-danger" onClick={remove}>Remove</button>}</div>
        </section>
      )}

      {report && <JobReportDialog j={j} onClose={() => { setReport(false); load(); }} />}
      {picture && <ShareCardSheet target={jobCard(j)} onClose={() => setPicture(false)} />}
    </div>
  );
}
