"use client";
import { EmptyState, TilesLoading } from "@/components/Skeleton";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLive } from "@/lib/useLive";
import { useRouter } from "next/navigation";
import { guidelinesError } from "@/lib/guidelines";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { displayName, timeAgo, type Profile } from "@/lib/types";
import { PlanCard, useUpcoming } from "@/components/ScheduledRooms";
import { planState } from "@/lib/scheduled";
import { CirclesEntry } from "@/components/Circles";

type Room = { id: string; title: string; is_private: boolean; created_at: string; host: Profile; room_participants: { user_id: string; last_seen: string }[] };
const recent = (r: Room) => r.room_participants.filter((p) => Date.now() - new Date(p.last_seen).getTime() < 180000).length;

export default function Rooms() {
  const { me } = useAuth();
  const router = useRouter();
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [title, setTitle] = useState("");
  const [priv, setPriv] = useState(false);
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState(false);
  const { list: plans, reload: reloadPlans } = useUpcoming(6);
  const soon = (plans || []).filter((p) => planState(p) !== "live").slice(0, 4);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("ended")) { setEnded(true); router.replace("/rooms"); setTimeout(() => setEnded(false), 6000); }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const loadRef = useRef<() => unknown>(() => {});
  useLive(() => loadRef.current());
  useEffect(() => {
    const load = async () => { await sb().rpc("end_stale_rooms"); return sb().from("rooms").select("id,title,is_private,created_at,host:profiles!rooms_host_fkey(*),room_participants(user_id,last_seen)").eq("live", true).order("created_at", { ascending: false })
      .then(({ data }: { data: Room[] | null }) => setRooms(data || [])); };
    load(); loadRef.current = load;
    const t = setInterval(load, 30000);
    const ch = sb().channel("rooms-list").on("postgres_changes", { event: "*", schema: "public", table: "rooms" }, load).subscribe();
    return () => { sb().removeChannel(ch); clearInterval(t); };
  }, []);

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-2"><h1 className="h1">Voice rooms</h1>{!show && <Link href="/rooms/upcoming/new" aria-label="Schedule a room" className="btn-ghost ml-auto !px-3.5 min-[420px]:!px-5"><Icon name="bell" size={18} /><span className="hidden min-[420px]:inline">Schedule</span></Link>}<button className={`${show ? "btn-ghost ml-auto" : "btn-primary"}`} onClick={() => setShow(!show)}>{show ? "Cancel" : <><Icon name="plus" size={18} />Start a room</>}</button></div>
      {ended && <div role="status" className="card slidein bg-c2 text-[0.9375rem] font-semibold">The host ended that room.</div>}
      <p className="muted">Live audio conversations. Rooms aren&apos;t recorded. Public rooms: anyone can listen and raise a hand to speak. Private rooms: only people you invite can join, and everyone can speak.</p>
      {!show && <CirclesEntry />}
      {show && (
        <form className="card slidein space-y-3" onSubmit={async (e) => {
          e.preventDefault(); setErr(""); setBusy(true);
          const { data, error } = await sb().from("rooms").insert({ host: me!.id, title, is_private: priv }).select("id").single();
          if (error) { setBusy(false); setErr(guidelinesError(error) || "Couldn't start the room: " + error.message); return; }
          const p = await sb().from("room_participants").insert({ room_id: data.id, user_id: me!.id, role: "host" });
          if (p.error) { setBusy(false); setErr("Room created but couldn't join it: " + p.error.message); return; }
          router.push(`/rooms/${data.id}`);
        }}>
          <input className="input" required placeholder="What's the room about?" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setPriv(false)} className={`flex-1 rounded-2xl border p-3 text-left text-sm transition ${!priv ? "border-ink bg-brand text-onbrand" : "border-mist text-muted"}`}><b>Public</b><br />Anyone can join and listen</button>
            <button type="button" onClick={() => setPriv(true)} className={`flex-1 rounded-2xl border p-3 text-left text-sm transition ${priv ? "border-ink bg-brand text-onbrand" : "border-mist text-muted"}`}><b>Private</b><br />Invite only, all can speak</button>
          </div>
          <button data-haptic="join" className="btn-primary w-full" disabled={busy}>{busy ? "Starting…" : "Go live"}</button>
          {err && <p className="rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
        </form>
      )}
      {rooms === null && <TilesLoading n={2} label="Loading live rooms" />}
      {rooms?.length === 0 && !show && <EmptyState icon="mic" title="No live rooms right now" text="Start one and your connections can drop in. Rooms aren't recorded."
        action={{ label: "Start a room", icon: "plus", onClick: () => setShow(true) }} more={{ label: "Schedule one", href: "/rooms/upcoming/new" }} />}
      <div className="grid gap-3 sm:grid-cols-2">
        {(rooms || []).map((r, i) => (
          <Link key={r.id} href={`/rooms/${r.id}`} style={{ "--i": i } as React.CSSProperties} data-haptic="join" className="tap rise relative flex min-h-[190px] flex-col overflow-hidden rounded-[28px] bg-surface p-[18px] shadow-card">
            <span className={`aura ${i % 2 ? "peach" : ""}`} aria-hidden />
            <span className="relative flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-2 rounded-full bg-accent px-3 py-1 text-[0.8125rem] font-extrabold text-onaccent"><span className="eq" aria-hidden><i /><i /><i /><i /></span>{recent(r)} in room</span>
              {r.is_private && <span className="rounded-full border-[1.5px] border-mist px-3 py-1 text-[0.8125rem] font-bold text-muted">Private</span>}
            </span>
            <h2 className="relative mb-auto mt-3.5 line-clamp-3 font-display text-[1.375rem] font-extrabold leading-tight tracking-tight">{r.title}</h2>
            <div className="relative mt-4 flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2"><Avatar p={r.host} size={32} className="ring-2 ring-surface" /><span className="min-w-0"><span className="block truncate text-sm text-ink2">{displayName(r.host)}</span><span className="block text-[0.8125rem] text-muted">started {timeAgo(r.created_at)}</span></span></span>
              <span className="rounded-full bg-brand px-5 py-2.5 text-[0.9375rem] font-bold text-onbrand">Join</span>
            </div>
          </Link>
        ))}
      </div>
      <section className="space-y-3 pt-2">
        <h2 className="sec">Coming up <Link href="/rooms/upcoming" className="text-sm font-bold text-brandink">{soon.length ? "See all" : "Schedule one"}</Link></h2>
        {plans && soon.length === 0 && <p className="muted">No rooms planned yet. Schedule a journal club or Q&amp;A so people can RSVP.</p>}
        {soon.map((p, i) => <PlanCard key={p.id} plan={p} i={i} onChange={reloadPlans} />)}
      </section>
    </div>
  );
}
