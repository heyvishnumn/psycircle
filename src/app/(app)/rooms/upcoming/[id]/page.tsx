"use client";
import { DetailLoading } from "@/components/Skeleton";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { pushSoon } from "@/lib/push";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { roomCard, ShareCardSheet } from "@/components/ShareCardSheet";
import { PlanForm, RsvpButtons } from "@/components/ScheduledRooms";
import { PLAN_SELECT, planState, tzName, untilLabel, whenLabel, type Planned } from "@/lib/scheduled";
import { displayName, type Profile } from "@/lib/types";

type Person = { user_id: string; going: boolean; user: Profile };

export default function PlanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const [plan, setPlan] = useState<Planned | null | undefined>(undefined);
  const [people, setPeople] = useState<Person[]>([]);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [copied, setCopied] = useState(false);
  const [picture, setPicture] = useState(false);

  const load = useCallback(async () => {
    const { data } = await sb().from("scheduled_rooms").select(PLAN_SELECT).eq("id", id).maybeSingle();
    setPlan((data as Planned) || null);
    const r = await sb().from("scheduled_room_rsvps").select("user_id,going,user:profiles!scheduled_room_rsvps_user_id_fkey(*)").eq("sroom_id", id).order("created_at");
    setPeople(((r.data || []) as Person[]).filter((p) => p.user));
  }, [id]);
  useEffect(() => {
    load();
    const ch = sb().channel("plan-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "scheduled_rooms", filter: `id=eq.${id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "scheduled_room_rsvps", filter: `sroom_id=eq.${id}` }, load)
      .subscribe();
    return () => { sb().removeChannel(ch); };
  }, [id, load]);
  useLive(load, 30000);

  if (plan === undefined) return <DetailLoading label="Loading the room" />;
  if (plan === null) return (
    <div className="card py-10 text-center"><div className="font-bold">This room isn&apos;t available</div>
      <p className="muted">It may be private, or the link is wrong.</p><Link href="/rooms/upcoming" className="btn-ghost mt-4">See upcoming rooms</Link></div>
  );

  const st = planState(plan);
  const host = me?.id === plan.host;
  // Circle meetings: only members can see them, and any member can start one.
  const circle = !!plan.circle_id;
  const starter = host || circle;
  const going = people.filter((p) => p.going);
  const reminded = people.length - going.length;
  const end = new Date(new Date(plan.starts_at).getTime() + plan.duration_min * 60000);

  const start = async () => {
    setBusy("start"); setErr("");
    const { data, error } = await sb().rpc("start_scheduled_room", { sid: plan.id });
    if (error) { setBusy(""); return setErr(error.message); }
    pushSoon();
    router.push(`/rooms/${data}`);
  };
  const cancel = async () => {
    if (!window.confirm("Cancel this room? Everyone who RSVPed will be told.")) return;
    setBusy("cancel"); setErr("");
    const { error } = await sb().from("scheduled_rooms").update({ cancelled_at: new Date().toISOString() }).eq("id", plan.id);
    setBusy("");
    if (error) return setErr(error.message);
    pushSoon(); router.replace("/rooms/upcoming");
  };
  const share = async () => {
    const url = `${location.origin}/rooms/upcoming/${plan.id}`;
    try { if (navigator.share) await navigator.share({ title: plan.title, text: `${plan.title}, ${whenLabel(plan.starts_at)}`, url }); else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } } catch { /* cancelled */ }
  };

  if (editing) return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => setEditing(false)} aria-label="Back" className="grid h-11 w-11 place-items-center rounded-full bg-surface"><Icon name="back" /></button>
        <h1 className="h1">Edit room</h1>
      </div>
      <PlanForm plan={plan} onDone={() => { setEditing(false); load(); }} />
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href={circle ? `/circles/${plan.circle_id}` : "/rooms/upcoming"} className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"><Icon name="back" size={18} />{circle ? "Circle page" : "Upcoming rooms"}</Link>
      <div className="card relative overflow-hidden">
        <span className="aura" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-2 text-[0.8125rem] font-bold">
          {st === "live" && <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-onaccent"><span className="eq" aria-hidden><i /><i /><i /><i /></span>Live now</span>}
          {st === "cancelled" && <span className="rounded-full bg-danger/10 px-3 py-1 text-danger">Cancelled</span>}
          {st === "ended" && <span className="tag">Ended</span>}
          {(st === "soon" || st === "later" || st === "due") && <span className="rounded-full bg-brand px-3 py-1 text-onbrand">{untilLabel(plan.starts_at)}</span>}
          <span className="tag">{circle ? "Supervision circle" : plan.is_private ? "Private" : "Public"}</span>
        </div>
        <h1 className="relative mt-3 font-display text-[1.75rem] font-extrabold leading-tight tracking-tight">{plan.title}</h1>
        <div className="relative mt-2 text-[1.0625rem] font-semibold text-brandink">{whenLabel(plan.starts_at)} to {end.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</div>
        <div className="relative text-[0.8125rem] text-muted">Shown in your time ({tzName()})</div>
        {plan.about && <p className="relative mt-3 whitespace-pre-wrap text-[0.9375rem] text-ink2">{plan.about}</p>}
        <Link href={`/u/${plan.hostp.username}`} className="relative mt-4 flex items-center gap-2.5"><Avatar p={plan.hostp} size={36} /><span className="text-sm"><span className="block font-semibold">{displayName(plan.hostp)}</span><span className="text-muted">Host</span></span></Link>

        <div className="relative mt-4 flex flex-wrap gap-2">
          {st === "live" && <Link href={`/rooms/${plan.room_id}`} data-haptic="join" className="btn-coral"><Icon name="mic" size={18} />Join now</Link>}
          {!host && (st === "soon" || st === "later" || st === "due") && <RsvpButtons plan={plan} onChange={load} />}
          {starter && (st === "soon" || st === "later" || st === "due") && <button className="btn-primary" data-haptic="join" disabled={!!busy} onClick={start}><Icon name="mic" size={18} />{busy === "start" ? "Starting…" : "Start now"}</button>}
          {host && !circle && (st === "soon" || st === "later" || st === "due") && <>
            <button className="btn-ghost" disabled={!!busy} onClick={() => setEditing(true)}>Edit</button>
            <button className="btn-ghost text-danger" disabled={!!busy} onClick={cancel}>{busy === "cancel" ? "Cancelling…" : "Cancel room"}</button>
          </>}
          {circle && <Link href={`/circles/${plan.circle_id}`} className="btn-ghost"><Icon name="circle" size={18} />Circle page</Link>}
          {(st === "soon" || st === "later" || st === "due") && !plan.is_private && <button className="btn-ghost" onClick={share}><Icon name="share" size={18} />{copied ? "Link copied" : "Share"}</button>}
          {(st === "soon" || st === "later" || st === "due" || st === "live") && !plan.is_private && <button className="btn-ghost" onClick={() => setPicture(true)}><Icon name="camera" size={18} />Share as picture</button>}
        </div>
        {host && st === "due" && <p className="relative mt-3 rounded-2xl bg-c2 px-3 py-2 text-sm font-semibold">It&apos;s start time. People who RSVPed are waiting for you.</p>}
        {!host && !circle && st === "due" && <p className="relative mt-3 text-sm text-muted">Waiting for the host to start. You&apos;ll get an alert the moment it&apos;s live.</p>}
        {host && (st === "soon" || st === "later") && <p className="relative mt-3 text-sm text-muted">You can start any time. Everyone who RSVPed gets an alert 15 minutes before and when you go live.</p>}
        {err && <p className="relative mt-3 rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
      </div>

      <div className="card">
        <h2 className="sec mb-3">{going.length} going{reminded > 0 && <span className="text-sm font-semibold text-muted">{reminded} want a reminder</span>}</h2>
        {going.length === 0 && <p className="muted">No one yet. {host ? "Share the link so colleagues can RSVP." : "Be the first."}</p>}
        <div className="flex flex-wrap gap-3">
          {going.map((p) => (
            <Link key={p.user_id} href={`/u/${p.user.username}`} className="flex w-16 flex-col items-center gap-1 text-center">
              <Avatar p={p.user} size={48} /><span className="line-clamp-2 text-[0.75rem] font-semibold leading-tight">{displayName(p.user)}</span>
            </Link>
          ))}
        </div>
      </div>
      {picture && me && <ShareCardSheet target={roomCard(plan, me, st === "live")} onClose={() => setPicture(false)} />}
    </div>
  );
}
