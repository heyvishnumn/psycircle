"use client";
import { DetailLoading } from "@/components/Skeleton";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { pushSoon } from "@/lib/push";
import { friendlyError, toast } from "@/lib/toast";
import { PLAN_SELECT, tzName, untilLabel, whenLabel, type Planned } from "@/lib/scheduled";
import { MAX_SEATS, PLEDGE_SHORT, STYLE, repeatLabel, type Circle, type CircleInvite, type CircleMember } from "@/lib/circles";
import { displayName, ROLE_LABEL } from "@/lib/types";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { CircleForm, InvitePicker, PledgeBox, sendCircleInvites } from "@/components/Circles";

export default function CirclePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const [c, setC] = useState<Circle | null | undefined>(undefined);
  const [members, setMembers] = useState<CircleMember[]>([]);
  const [invites, setInvites] = useState<CircleInvite[]>([]);
  const [next, setNext] = useState<Planned | null>(null);
  const [live, setLive] = useState<Planned | null>(null);
  const [editing, setEditing] = useState(false);
  const [inviting, setInviting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [agree, setAgree] = useState(false);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    await sb().rpc("circle_ensure_next", { cid: id }).then(() => {}, () => {});
    const [{ data: circle }, { data: ms }, { data: inv }, { data: plans }] = await Promise.all([
      sb().from("circles").select("*").eq("id", id).maybeSingle(),
      sb().from("circle_members").select("*, p:profiles!circle_members_user_id_fkey(*)").eq("circle_id", id).order("joined_at"),
      sb().from("circle_invites").select("*, p:profiles!circle_invites_user_id_fkey(*)").eq("circle_id", id).order("created_at"),
      sb().from("scheduled_rooms").select(PLAN_SELECT).eq("circle_id", id).is("cancelled_at", null)
        .gte("starts_at", new Date(Date.now() - 6 * 3600_000).toISOString()).order("starts_at"),
    ]);
    setC((circle as Circle) || null);
    setMembers(((ms || []) as CircleMember[]).filter((m) => m.p));
    setInvites((inv || []) as CircleInvite[]);
    const ps = (plans || []) as Planned[];
    setLive(ps.find((p) => p.room_id && p.room?.live) || null);
    setNext(ps.find((p) => !p.room_id && new Date(p.starts_at).getTime() > Date.now() - 3600_000) || null);
  }, [id]);
  useEffect(() => {
    load();
    const ch = sb().channel("circle-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "circle_members", filter: `circle_id=eq.${id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "circle_invites", filter: `circle_id=eq.${id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "scheduled_rooms", filter: `circle_id=eq.${id}` }, load)
      .subscribe();
    return () => { sb().removeChannel(ch); };
  }, [id, load]);
  useLive(load, 30000);

  if (c === undefined || !me) return <DetailLoading label="Loading the circle" />;
  if (c === null) return (
    <div className="card py-10 text-center"><div className="font-bold">This circle isn&apos;t available</div>
      <p className="muted">Circles are private. You can see one only when you&apos;re a member or have an invite.</p>
      <Link href="/circles" className="btn-ghost mt-4">Your circles</Link></div>
  );

  const member = members.some((m) => m.user_id === me.id);
  const lead = c.lead === me.id && !c.archived_at;
  const leadP = members.find((m) => m.user_id === c.lead)?.p;
  const seatsLeft = MAX_SEATS - members.length - invites.length;
  const myRsvp = next?.scheduled_room_rsvps.find((r) => r.user_id === me.id);
  const hosting = next?.host === me.id;
  const run = async (key: string, fn: () => PromiseLike<{ error: { message?: string; code?: string } | null }>, what: string, okMsg?: string) => {
    setBusy(key); setErr("");
    const { error } = await fn();
    setBusy("");
    if (error) { const m = /^(Only|This|You|Pick|To step)/.test(error.message || "") ? error.message! : friendlyError(error, what); setErr(m); toast.error(m); return false; }
    if (okMsg) toast.ok(okMsg);
    pushSoon(); load();
    return true;
  };

  const start = async () => {
    if (!next) return;
    setBusy("start"); setErr("");
    const { data, error } = await sb().rpc("start_scheduled_room", { sid: next.id });
    if (error) { setBusy(""); return setErr(error.message); }
    pushSoon();
    router.push(`/rooms/${data}`);
  };
  const join = () => run("join", () => sb().rpc("join_circle", { cid: id, p_agree: agree }), "join the circle", "Welcome to the circle");
  const decline = async () => { if (await run("decline", () => sb().from("circle_invites").delete().eq("circle_id", id).eq("user_id", me.id), "decline the invite")) router.replace("/circles"); };
  const rsvp = (going: boolean) => next && run("rsvp", () => going
    ? (myRsvp ? sb().from("scheduled_room_rsvps").update({ going: true }).eq("sroom_id", next.id).eq("user_id", me.id)
      : sb().from("scheduled_room_rsvps").insert({ sroom_id: next.id, user_id: me.id, going: true }))
    : sb().from("scheduled_room_rsvps").delete().eq("sroom_id", next.id).eq("user_id", me.id), "save your reply", going ? "You're going" : "Marked as can't make it");
  const skip = () => next && window.confirm("Skip this meeting? Members will be told, and the following one goes into the plan.")
    && run("skip", () => sb().from("scheduled_rooms").update({ cancelled_at: new Date().toISOString() }).eq("id", next.id), "skip the meeting", "Meeting skipped");
  const leave = async () => {
    if (!window.confirm(lead ? "Leave this circle? The member who joined first after you becomes the lead." : "Leave this circle? You'll also leave its group chat.")) return;
    if (await run("leave", () => sb().rpc("leave_circle", { cid: id }), "leave the circle", "You left the circle")) router.replace("/circles");
  };
  const remove = (uid: string, name: string) => window.confirm(`Remove ${name} from the circle and its group chat?`)
    && run("rm" + uid, () => sb().rpc("remove_circle_member", { cid: id, uid }), "remove them", `${name} was removed`);
  const withdraw = (uid: string) => run("wd" + uid, () => sb().from("circle_invites").delete().eq("circle_id", id).eq("user_id", uid), "withdraw the invite", "Invite withdrawn");
  const close = async () => {
    if (!window.confirm("Close this circle for everyone? Planned meetings are cancelled. The group chat stays so members keep their notes.")) return;
    await run("close", () => sb().rpc("end_circle", { cid: id }), "close the circle", "Circle closed");
  };
  const invite = async () => {
    setBusy("invite");
    const ok = await sendCircleInvites(id, me.id, [...picked]);
    setBusy("");
    if (ok) { toast.ok(picked.size > 1 ? `${picked.size} invites sent` : "Invite sent"); setPicked(new Set()); setInviting(false); load(); }
  };

  if (editing) return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => setEditing(false)} aria-label="Back" className="grid h-11 w-11 place-items-center rounded-full bg-surface"><Icon name="back" /></button>
        <h1 className="h1">Edit circle</h1>
      </div>
      <CircleForm circle={c} nextAt={next?.starts_at} onDone={() => { setEditing(false); load(); }} />
    </div>
  );

  const at = next?.starts_at;
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <Link href="/circles" className="inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink"><Icon name="back" size={18} />Your circles</Link>

      <div className="card relative overflow-hidden">
        <span className="aura" aria-hidden />
        <div className="relative flex flex-wrap items-center gap-2 text-[0.8125rem] font-bold">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-3 py-1 text-brand"><Icon name="circle" size={15} />Supervision circle</span>
          <span className="tag">{STYLE[c.style].label}</span>
          {c.archived_at && <span className="rounded-full bg-danger/10 px-3 py-1 text-danger">Closed</span>}
        </div>
        <h1 className="relative mt-3 font-display text-[1.75rem] font-extrabold leading-tight tracking-tight">{c.name}</h1>
        {at && !c.archived_at && <div className="relative mt-1 text-[1rem] font-semibold text-brandink">{repeatLabel(c, at)} · {c.duration_min} min</div>}
        {c.about && <p className="relative mt-3 whitespace-pre-wrap text-[0.9375rem] text-ink2">{c.about}</p>}
        {leadP && <Link href={`/u/${leadP.username}`} className="relative mt-4 flex items-center gap-2.5"><Avatar p={leadP} size={36} /><span className="text-sm"><span className="block font-semibold">{displayName(leadP)}</span><span className="text-muted">Lead · {ROLE_LABEL[leadP.role]}</span></span></Link>}
        {member && (
          <div className="relative mt-4 flex flex-wrap gap-2">
            {c.conversation_id && <Link href={`/messages/${c.conversation_id}`} className="btn-ghost"><Icon name="chat" size={18} />Group chat</Link>}
            {lead && <button className="btn-ghost" onClick={() => setEditing(true)}><Icon name="settings" size={18} />Edit</button>}
          </div>
        )}
      </div>

      {!member && !c.archived_at && (
        <div className="card slidein space-y-3">
          <h2 className="sec">Join this circle</h2>
          <p className="text-[0.9375rem] text-ink2">You&apos;ll be added to the group chat and get a reminder before every meeting{at ? `. Next one: ${whenLabel(at)}` : ""}.</p>
          <PledgeBox checked={agree} onChange={setAgree} />
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" data-haptic="join" disabled={!agree || !!busy} onClick={join}>{busy === "join" ? "Joining…" : "Agree and join"}</button>
            <button className="btn-ghost" disabled={!!busy} onClick={decline}>Decline</button>
          </div>
          {err && <p className="rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
        </div>
      )}

      {member && !c.archived_at && (
        <div className="card relative space-y-3 overflow-hidden">
          {live ? (
            <>
              <div className="flex items-center gap-2"><span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-3 py-1 text-[0.8125rem] font-bold text-onaccent"><span className="eq" aria-hidden><i /><i /><i /><i /></span>Meeting now</span></div>
              <p className="text-[0.9375rem] text-ink2">The circle is meeting in its private voice room.</p>
              <Link href={`/rooms/${live.room_id}`} data-haptic="join" className="btn-coral w-full"><Icon name="mic" size={18} />Join the meeting</Link>
            </>
          ) : next && at ? (
            <>
              <h2 className="sec">Next meeting</h2>
              <div className="flex items-center gap-3">
                <span className="grid h-16 w-14 shrink-0 place-content-center rounded-2xl bg-brand text-center text-onbrand">
                  <span className="text-[0.75rem] font-extrabold uppercase tracking-wide">{new Date(at).toLocaleDateString(undefined, { month: "short" })}</span>
                  <span className="font-display text-[1.5rem] font-extrabold leading-none">{new Date(at).getDate()}</span>
                </span>
                <span className="min-w-0">
                  <span className="block text-[1.0625rem] font-bold">{whenLabel(at)}</span>
                  <span className="block text-[0.8125rem] text-muted">{untilLabel(at)} · your time ({tzName()})</span>
                  <span className="block text-[0.8125rem] text-muted">{next.scheduled_room_rsvps.filter((r) => r.going).length + 1} going</span>
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button className="btn-primary" data-haptic="join" disabled={!!busy} onClick={start}><Icon name="mic" size={18} />{busy === "start" ? "Starting…" : "Start meeting"}</button>
                {!hosting && (myRsvp?.going
                  ? <button className="btn-ghost" disabled={!!busy} onClick={() => rsvp(false)}>Can&apos;t make it</button>
                  : <button className="btn-ghost" disabled={!!busy} onClick={() => rsvp(true)}><Icon name="check" size={16} />I&apos;ll be there</button>)}
                {lead && <button className="btn-ghost" disabled={!!busy} onClick={skip}>Skip this one</button>}
              </div>
              <p className="text-[0.8125rem] text-muted">Any member can start the room. Everyone gets a reminder 15 minutes before and an alert when it goes live.</p>
            </>
          ) : <p className="muted">Planning the next meeting…</p>}
          {err && <p className="rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
        </div>
      )}

      {member && (
        <div role="note" className="flex gap-3 rounded-[22px] bg-c2 p-4">
          <Icon name="shield" size={22} className="mt-0.5" />
          <p className="text-sm leading-snug text-ink"><b>Ground rule.</b> {PLEDGE_SHORT}</p>
        </div>
      )}

      <div className="card">
        <h2 className="sec mb-3">Members <span className="!text-muted">{members.length} of {MAX_SEATS}</span></h2>
        <div className="space-y-1">
          {members.map((m) => (
            <div key={m.user_id} className="flex items-center gap-3 rounded-2xl py-1.5">
              <Link href={`/u/${m.p.username}`} className="flex min-w-0 flex-1 items-center gap-3">
                <Avatar p={m.p} size={40} />
                <span className="min-w-0"><span className="block truncate font-semibold">{displayName(m.p)}{m.user_id === me.id && <span className="font-normal text-muted"> (you)</span>}</span>
                  <span className="block truncate text-[0.8125rem] text-muted">{m.user_id === c.lead ? "Lead · " : ""}{ROLE_LABEL[m.p.role]}</span></span>
              </Link>
              {lead && m.user_id !== me.id && <button className="tap grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-soft hover:text-danger" aria-label={`Remove ${displayName(m.p)}`} disabled={!!busy} onClick={() => remove(m.user_id, displayName(m.p))}><Icon name="x" size={18} /></button>}
            </div>
          ))}
        </div>
        {member && invites.length > 0 && (
          <>
            <div className="label mt-4">Invited</div>
            <div className="space-y-1">
              {invites.map((i) => i.p && (
                <div key={i.user_id} className="flex items-center gap-3 py-1">
                  <Avatar p={i.p} size={32} />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-ink2">{displayName(i.p)} <span className="font-normal text-muted">· waiting</span></span>
                  {lead && <button className="text-sm font-bold text-muted hover:text-danger" disabled={!!busy} onClick={() => withdraw(i.user_id)}>Withdraw</button>}
                </div>
              ))}
            </div>
          </>
        )}
        {lead && seatsLeft > 0 && !inviting && <button className="btn-ghost mt-4 w-full" onClick={() => setInviting(true)}><Icon name="plus" size={18} />Invite people</button>}
        {lead && seatsLeft <= 0 && <p className="mt-3 text-sm text-muted">The circle is full. Withdraw an invite or remove a member to make room.</p>}
        {lead && inviting && (
          <div className="slidein mt-4 space-y-3 border-t border-mist pt-4">
            <InvitePicker exclude={new Set([...members.map((m) => m.user_id), ...invites.map((i) => i.user_id)])} picked={picked} setPicked={setPicked} room={seatsLeft} />
            <div className="flex gap-2">
              <button className="btn-primary flex-1" disabled={!picked.size || !!busy} onClick={invite}>{busy === "invite" ? "Sending…" : picked.size ? `Send ${picked.size} invite${picked.size > 1 ? "s" : ""}` : "Send invites"}</button>
              <button className="btn-ghost" onClick={() => { setInviting(false); setPicked(new Set()); }}>Cancel</button>
            </div>
          </div>
        )}
      </div>

      {member && !c.archived_at && (
        <div className="flex flex-wrap gap-2 pb-2">
          <button className="btn-ghost text-danger" disabled={!!busy} onClick={leave}>Leave circle</button>
          {lead && <button className="btn-ghost text-danger" disabled={!!busy} onClick={close}>Close circle</button>}
        </div>
      )}
    </div>
  );
}
