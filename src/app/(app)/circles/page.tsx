"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { friendlyError, toast } from "@/lib/toast";
import { loadMyCircles, loadMyInvites, MAX_SEATS, STYLE, type CircleCard, type MyInvite } from "@/lib/circles";
import { displayName } from "@/lib/types";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { CircleTile } from "@/components/Circles";

export default function Circles() {
  const { me } = useAuth();
  const router = useRouter();
  const [list, setList] = useState<CircleCard[] | null>(null);
  const [invites, setInvites] = useState<MyInvite[]>([]);
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    if (!me) return;
    const [l, i] = await Promise.all([loadMyCircles(me.id), loadMyInvites(me.id)]);
    setList(l); setInvites(i);
  }, [me]);
  useEffect(() => {
    load();
    if (!me) return;
    const ch = sb().channel("circles-" + me.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "circle_invites", filter: `user_id=eq.${me.id}` }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "circle_members", filter: `user_id=eq.${me.id}` }, load)
      .subscribe();
    return () => { sb().removeChannel(ch); };
  }, [load, me]);
  useLive(load, 60000);

  const decline = async (cid: string) => {
    setBusy(cid);
    const { error } = await sb().from("circle_invites").delete().eq("circle_id", cid).eq("user_id", me!.id);
    setBusy("");
    if (error) return toast.error(friendlyError(error, "decline the invite"));
    toast("Invite declined");
    load();
  };

  const active = (list || []).filter((c) => !c.archived_at);
  const closed = (list || []).filter((c) => c.archived_at);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/rooms" aria-label="Back to rooms" className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-surface md:hidden"><Icon name="back" /></Link>
        <h1 className="h1">Supervision circles</h1>
        <Link href="/circles/new" className="btn-primary ml-auto shrink-0 !px-3.5 min-[420px]:!px-5"><Icon name="plus" size={18} /><span className="hidden min-[400px]:inline">New circle</span><span className="min-[400px]:hidden">New</span></Link>
      </div>
      <p className="muted">Small private groups of up to {MAX_SEATS} that meet in a voice room on a regular slot to talk through difficult cases. Invite only, never in the feed, and every member agrees to keep clients anonymous.</p>

      {invites.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="sec">Invites</h2>
          {invites.map((inv) => (
            <div key={inv.circle_id} className="card slidein relative overflow-hidden">
              <span className="aura peach" aria-hidden />
              <div className="relative flex items-start gap-3">
                {inv.by && <Avatar p={inv.by} size={42} />}
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-muted">{inv.by ? displayName(inv.by) : "A member"} invited you to</div>
                  <div className="font-display text-[19px] font-extrabold leading-snug tracking-tight">{inv.circle.name}</div>
                  <div className="text-[13px] text-muted">{STYLE[inv.circle.style].label} · {inv.circle.circle_members.length} of {MAX_SEATS} members</div>
                </div>
              </div>
              <div className="relative mt-3 flex flex-wrap gap-2">
                <button className="btn-primary" data-haptic="tick" onClick={() => router.push(`/circles/${inv.circle_id}`)}>See circle and join</button>
                <button className="btn-ghost" disabled={busy === inv.circle_id} onClick={() => decline(inv.circle_id)}>Decline</button>
              </div>
            </div>
          ))}
        </section>
      )}

      {list === null && <div className="card h-32 animate-pulse" />}
      {list !== null && active.length === 0 && (
        <div className="card relative overflow-hidden py-8 text-center">
          <span className="aura" aria-hidden />
          <div className="relative mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><Icon name="circle" size={28} /></div>
          <div className="relative font-bold">You&apos;re not in a circle yet</div>
          <p className="relative mx-auto mt-1 max-w-sm text-sm text-muted">Start one with people you trust, for example &ldquo;CBT practitioners, every other Thursday at 8 PM&rdquo;. A senior psychologist can also run a guided circle for students and early-career members.</p>
          <Link href="/circles/new" className="btn-primary relative mt-4"><Icon name="plus" size={18} />Start a circle</Link>
        </div>
      )}
      {active.length > 0 && <div className="grid gap-3">{active.map((c, i) => <CircleTile key={c.id} c={c} i={i} />)}</div>}

      {list !== null && (
        <div className="card space-y-2.5">
          <h2 className="font-bold">How circles work</h2>
          <ul className="space-y-2 text-[15px] text-ink2">
            <li className="flex gap-2.5"><Icon name="calendar" size={20} className="mt-0.5 text-brandink" />The next meeting is always planned. Everyone gets a reminder 15 minutes before, and any member can start the room.</li>
            <li className="flex gap-2.5"><Icon name="chat" size={20} className="mt-0.5 text-brandink" />Each circle has its own group chat in Messages for notes and follow-ups.</li>
            <li className="flex gap-2.5"><Icon name="shield" size={20} className="mt-0.5 text-brandink" />Members agree to share no client names or identifying details, and the room reminds everyone when it opens.</li>
          </ul>
        </div>
      )}

      {closed.length > 0 && (
        <section className="space-y-2.5 pt-2">
          <h2 className="sec">Closed circles</h2>
          {closed.map((c, i) => <CircleTile key={c.id} c={c} i={i} />)}
        </section>
      )}
    </div>
  );
}
