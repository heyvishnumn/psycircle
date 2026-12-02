"use client";
import { DetailLoading } from "@/components/Skeleton";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { Icon } from "@/components/Icon";
import { eventCard, ShareCardSheet } from "@/components/ShareCardSheet";
import { DateBlock, EventForm, EventReportDialog, GoingButton, HostRow, useEventTopics } from "@/components/Events";
import { FORMAT_LABEL, KIND_LABEL, costText, downloadIcs, endOf, googleCalUrl, hostTimeText, isLiveNow, placeText, whenText, type PsyEvent, type Remind } from "@/lib/events";
import { displayName, type Profile } from "@/lib/types";
import { friendlyError, toast } from "@/lib/toast";

type Going = { user_id: string; profile: Profile };
type Report = { id: string; reason: string; note: string | null; created_at: string };

export default function EventPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const topics = useEventTopics();
  const [e, setE] = useState<PsyEvent | null | undefined>(undefined);
  const [going, setGoing] = useState<Going[]>([]);
  const [myRemind, setMyRemind] = useState<Remind | undefined>();
  const [edit, setEdit] = useState(false);
  const [menu, setMenu] = useState(false);
  const [report, setReport] = useState(false);
  const [reports, setReports] = useState<Report[]>([]);
  const [cal, setCal] = useState(false);
  const [picture, setPicture] = useState(false);

  const load = useCallback(async () => {
    const { data } = await sb().from("events").select("*, host_profile:profiles!events_host_fkey(*)").eq("id", id).maybeSingle();
    setE(data as PsyEvent | null);
    if (!data) return;
    const { data: g } = await sb().from("event_going").select("user_id, remind, profile:profiles!event_going_user_id_fkey(*)").eq("event_id", id).order("created_at").limit(200);
    const rows = (g || []) as (Going & { remind: Remind })[];
    setGoing(rows.filter((r) => r.profile));
    setMyRemind(rows.find((r) => r.user_id === me!.id)?.remind);
    if (me!.is_admin) {
      const { data: r } = await sb().from("event_reports").select("id, reason, note, created_at").eq("event_id", id).eq("status", "open").order("created_at");
      setReports((r || []) as Report[]);
    }
  }, [id, me]);
  useEffect(() => { load(); }, [load]);
  useLive(load, 60000);

  if (e === undefined) return <DetailLoading label="Loading the event" />;
  if (e === null) return (
    <div className="card py-10 text-center">
      <div className="font-bold">This event isn&apos;t available</div>
      <p className="muted">It may have been removed by its host.</p>
      <Link href="/events" className="btn-primary mt-4">See all events</Link>
    </div>
  );
  if (edit) return <EventForm edit={e} onCancel={() => setEdit(false)} onSaved={() => { setEdit(false); load(); }} />;

  const url = typeof window !== "undefined" ? `${location.origin}/events/${e.id}` : "";
  const host = e.host === me!.id;
  const canManage = host || me!.is_admin;
  const over = endOf(e) <= new Date();
  const other = hostTimeText(e);
  const tn = (s: string) => topics.find((t) => t.slug === s)?.name || s;
  const share = async () => {
    try { if (navigator.share) await navigator.share({ title: e.title, text: `${e.title} · ${whenText(e)}`, url }); else { await navigator.clipboard.writeText(url); toast("Link copied"); } } catch { /* cancelled */ }
  };
  const remove = async () => {
    setMenu(false);
    if (!confirm(going.length > 1 ? "Delete this event? People who said they're going will be told it's cancelled." : "Delete this event?")) return;
    const { error } = await sb().from("events").delete().eq("id", e.id);
    if (error) toast.error(friendlyError(error, "delete the event")); else { toast.ok("Event deleted"); router.push("/events"); }
  };
  const keep = async () => {
    await sb().from("event_reports").update({ status: "dismissed" }).eq("event_id", e.id).eq("status", "open");
    await sb().from("events").update({ hidden: false }).eq("id", e.id);
    toast.ok("Kept. Reports cleared"); load();
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/events" className="tap grid h-11 w-11 place-items-center rounded-2xl bg-surface" aria-label="All events"><Icon name="back" /></Link>
        <span className="font-bold text-muted">Events</span>
        <div className="relative ml-auto">
          <button className="grid h-11 w-11 place-items-center rounded-2xl bg-surface text-muted hover:text-ink" aria-label="More" onClick={() => setMenu(!menu)}><Icon name="more" size={20} /></button>
          {menu && (
            <div className="menu w-48">
              {host && <button onClick={() => { setMenu(false); setEdit(true); }}>Edit event</button>}
              {canManage && <button className="text-danger" onClick={remove}>Delete event</button>}
              {!host && <button className="text-danger" onClick={() => { setMenu(false); setReport(true); }}>Report event</button>}
              <button onClick={() => { setMenu(false); share(); }}>Share link</button>
              {!e.hidden && !over && <button onClick={() => { setMenu(false); setPicture(true); }}>Share as picture</button>}
            </div>
          )}
        </div>
      </div>

      {e.hidden && (
        <div className="rounded-2xl bg-danger/10 px-4 py-3 text-sm text-danger">
          This event is hidden from members after several reports. {me!.is_admin ? "Review it below." : "An admin will review it."}
        </div>
      )}

      <article className="card relative overflow-hidden !rounded-[28px] !p-5">
        <span className="aura" aria-hidden />
        <div className="relative flex gap-4">
          <DateBlock iso={e.starts_at} big />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 text-[0.8125rem] font-bold">
              {isLiveNow(e) && <span className="rounded-full bg-accent px-2.5 py-0.5 text-onaccent">Happening now</span>}
              {over && <span className="rounded-full bg-soft px-2.5 py-0.5 text-muted">Ended</span>}
              <span className="rounded-full bg-soft px-2.5 py-0.5">{KIND_LABEL[e.kind]}</span>
              <span className={`rounded-full px-2.5 py-0.5 ${e.format === "in_person" ? "bg-c2 text-[#7A2A14]" : "bg-brand text-onbrand"}`}>{FORMAT_LABEL[e.format]}</span>
            </div>
            <h1 className="mt-2 font-display text-[1.625rem] font-extrabold leading-tight tracking-tight">{e.title}</h1>
            {e.organiser && <div className="mt-1 text-[0.9375rem] font-semibold text-ink2">{e.organiser}</div>}
          </div>
        </div>

        <dl className="relative mt-5 space-y-3 text-[0.9375rem]">
          <div className="flex gap-3"><dt className="mt-0.5 text-muted"><Icon name="calendar" size={20} /><span className="sr-only">When</span></dt><dd><div className="font-semibold">{whenText(e)}</div>{other && <div className="text-[0.8125rem] text-muted">{other}</div>}</dd></div>
          <div className="flex gap-3"><dt className="mt-0.5 text-muted"><Icon name="pin" size={20} /><span className="sr-only">Where</span></dt><dd className="font-semibold">{placeText(e)}</dd></div>
          <div className="flex gap-3"><dt className="mt-0.5 text-muted"><Icon name="ticket" size={20} /><span className="sr-only">Cost</span></dt><dd className="font-semibold">{costText(e)}</dd></div>
          {e.link && <div className="flex gap-3"><dt className="mt-0.5 text-muted"><Icon name="link" size={20} /><span className="sr-only">Link</span></dt><dd className="min-w-0"><a href={e.link} target="_blank" rel="noopener noreferrer nofollow" className="break-all font-semibold text-brandink underline">{e.link.replace(/^https?:\/\//, "").slice(0, 60)}</a></dd></div>}
        </dl>

        <div className="relative mt-5"><GoingButton e={e} going={myRemind} onDone={load} /></div>

        <div className="relative mt-4 flex flex-wrap gap-2">
          {!over && (
            <span className="relative">
              <button className="btn-ghost !min-h-10 !px-4 text-sm" onClick={() => setCal(!cal)} aria-expanded={cal}><Icon name="calendar" size={18} />Add to calendar</button>
              {cal && (
                <div className="menu left-0 right-auto w-52">
                  <a href={googleCalUrl(e, url)} target="_blank" rel="noopener noreferrer" onClick={() => setCal(false)}>Google Calendar</a>
                  <button onClick={() => { setCal(false); downloadIcs(e, url); }}>Apple / Outlook (.ics)</button>
                </div>
              )}
            </span>
          )}
          <button className="btn-ghost !min-h-10 !px-4 text-sm" onClick={share}><Icon name="share" size={18} />Share</button>
          {!e.hidden && !over && <button className="btn-ghost !min-h-10 !px-4 text-sm" onClick={() => setPicture(true)}><Icon name="camera" size={18} />Share as picture</button>}
          {e.link && !over && <a href={e.link} target="_blank" rel="noopener noreferrer nofollow" className="btn-ghost !min-h-10 !px-4 text-sm"><Icon name="link" size={18} />{e.format === "in_person" ? "Register" : "Open link"}</a>}
        </div>
      </article>

      {e.topics.length > 0 && <div className="flex flex-wrap gap-2">{e.topics.map((t) => <span key={t} className="tag">#{tn(t)}</span>)}</div>}

      {e.description && (
        <section className="card">
          <h2 className="sec mb-2">About</h2>
          <p className="whitespace-pre-wrap text-base leading-relaxed text-ink2">{e.description}</p>
        </section>
      )}

      <section className="card space-y-3"><HostRow e={e} /></section>

      <section className="card">
        <h2 className="sec mb-1">{e.going_count > 0 ? `${e.going_count} going` : "Who's going"}</h2>
        {going.length === 0 && <p className="muted">No one yet. Be the first.</p>}
        <div className="divide-y divide-mist">
          {going.map((g) => (
            <Link key={g.user_id} href={`/u/${g.profile.username}`} className="flex items-center gap-3 py-2">
              <Avatar p={g.profile} size={40} />
              <span className="min-w-0">
                <span className="block truncate font-semibold">{displayName(g.profile)}{g.user_id === me!.id ? " (you)" : ""}</span>
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted"><Badge role={g.profile.role} team={g.profile.team_title} /><span className="truncate">{g.profile.headline || [g.profile.city, g.profile.country].filter(Boolean).join(", ")}</span></span>
              </span>
            </Link>
          ))}
        </div>
      </section>

      {me!.is_admin && (reports.length > 0 || e.hidden) && (
        <section className="card space-y-3 border-[1.5px] border-danger/40">
          <h2 className="sec">Reports ({reports.length})</h2>
          {reports.map((r) => <div key={r.id} className="rounded-2xl bg-cream px-3 py-2 text-sm"><b>{r.reason}</b>{r.note ? `: ${r.note}` : ""}</div>)}
          <div className="flex gap-2">
            <button className="btn-primary flex-1" onClick={keep}>Keep event</button>
            <button className="btn-ghost flex-1 !text-danger" onClick={remove}>Remove event</button>
          </div>
        </section>
      )}

      {report && <EventReportDialog e={e} onClose={() => { setReport(false); load(); }} />}
      {picture && <ShareCardSheet target={eventCard(e)} onClose={() => setPicture(false)} />}
    </div>
  );
}
