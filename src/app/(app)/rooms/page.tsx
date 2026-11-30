"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLive } from "@/lib/useLive";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Room = { id: string; title: string; is_private: boolean; created_at: string; host: Profile; room_participants: { user_id: string; last_seen: string }[] };
const recent = (r: Room) => r.room_participants.filter((p) => Date.now() - new Date(p.last_seen).getTime() < 180000).length;

export default function Rooms() {
  const { me } = useAuth();
  const router = useRouter();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [title, setTitle] = useState("");
  const [priv, setPriv] = useState(false);
  const [show, setShow] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [ended, setEnded] = useState(false);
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
      <div className="flex items-center"><h1 className="h1">Voice rooms</h1><button className={`ml-auto ${show ? "btn-ghost" : "btn-primary"}`} onClick={() => setShow(!show)}>{show ? "Cancel" : <><Icon name="plus" size={18} />Start a room</>}</button></div>
      {ended && <div role="status" className="card slidein border-l-4 border-accent text-sm font-semibold">The host ended that room.</div>}
      <p className="muted">Live audio conversations. Rooms aren&apos;t recorded. Public rooms: anyone can listen and raise a hand to speak. Private rooms: only people you invite can join, and everyone can speak.</p>
      {show && (
        <form className="card slidein space-y-3" onSubmit={async (e) => {
          e.preventDefault(); setErr(""); setBusy(true);
          const { data, error } = await sb().from("rooms").insert({ host: me!.id, title, is_private: priv }).select("id").single();
          if (error) { setBusy(false); setErr("Couldn't start the room: " + error.message); return; }
          const p = await sb().from("room_participants").insert({ room_id: data.id, user_id: me!.id, role: "host" });
          if (p.error) { setBusy(false); setErr("Room created but couldn't join it: " + p.error.message); return; }
          router.push(`/rooms/${data.id}`);
        }}>
          <input className="input" required placeholder="What's the room about?" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setPriv(false)} className={`flex-1 rounded-2xl border p-3 text-left text-sm transition ${!priv ? "border-brand bg-brand/10 text-brand" : "border-mist text-muted"}`}><b>Public</b><br />Anyone can join and listen</button>
            <button type="button" onClick={() => setPriv(true)} className={`flex-1 rounded-2xl border p-3 text-left text-sm transition ${priv ? "border-brand bg-brand/10 text-brand" : "border-mist text-muted"}`}><b>Private</b><br />Invite only, all can speak</button>
          </div>
          <button className="btn-primary w-full" disabled={busy}>{busy ? "Starting…" : "Go live"}</button>
          {err && <p className="rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
        </form>
      )}
      {rooms.length === 0 && <div className="card py-10 text-center"><div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-soft text-brand"><Icon name="mic" size={26} /></div><div className="font-bold">No live rooms right now</div><p className="muted">Start one and your colleagues can drop in.</p></div>}
      <div className="grid gap-3 sm:grid-cols-2">
        {rooms.map((r, i) => (
          <Link key={r.id} href={`/rooms/${r.id}`} style={{ "--i": i } as React.CSSProperties} className={`rise relative flex min-h-[190px] flex-col overflow-hidden rounded-3xl p-[18px] transition active:scale-[0.98] ${i % 2 ? "bg-gradient-to-br from-c2 to-surface to-70%" : "bg-gradient-to-br from-c1 to-surface to-70%"}`}>
            <span className={`aura ${i % 2 ? "peach" : ""}`} aria-hidden />
            <span className="relative flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-semibold ${i % 2 ? "bg-accent/15 text-accent" : "bg-brand/15 text-brand"}`}><span className="eq" aria-hidden><i /><i /><i /><i /></span>{recent(r)} in room</span>
              {r.is_private && <span className="rounded-full bg-black/25 px-2.5 py-1 text-xs font-semibold text-ink2">Private</span>}
            </span>
            <h2 className="relative mb-auto mt-3.5 line-clamp-3 text-xl font-semibold leading-tight">{r.title}</h2>
            <div className="relative mt-4 flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2"><Avatar p={r.host} size={32} className="ring-2 ring-surface" /><span className="min-w-0"><span className="block truncate text-sm text-ink2">{displayName(r.host)}</span><span className="block text-xs text-muted">started {timeAgo(r.created_at)}</span></span></span>
              <span className="rounded-full bg-brand px-[18px] py-2.5 text-sm font-bold text-onbrand">Join</span>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
