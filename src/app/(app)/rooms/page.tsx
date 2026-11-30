"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLive } from "@/lib/useLive";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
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
      <div className="flex items-center"><h1 className="h1">Voice rooms</h1><button className="btn-coral ml-auto" onClick={() => setShow(!show)}>Start a room</button></div>
      {ended && <div role="status" className="card border-l-4 border-accent text-sm font-semibold">The host ended that room.</div>}
      <p className="muted">Live audio conversations. Rooms aren&apos;t recorded. Public rooms: anyone can listen and raise a hand to speak. Private rooms: only people you invite can join, and everyone can speak.</p>
      {show && (
        <form className="card space-y-3" onSubmit={async (e) => {
          e.preventDefault(); setErr(""); setBusy(true);
          const { data, error } = await sb().from("rooms").insert({ host: me!.id, title, is_private: priv }).select("id").single();
          if (error) { setBusy(false); setErr("Couldn't start the room: " + error.message); return; }
          const p = await sb().from("room_participants").insert({ room_id: data.id, user_id: me!.id, role: "host" });
          if (p.error) { setBusy(false); setErr("Room created but couldn't join it: " + p.error.message); return; }
          router.push(`/rooms/${data.id}`);
        }}>
          <input className="input" required placeholder="What's the room about?" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="flex gap-2">
            <button type="button" onClick={() => setPriv(false)} className={`flex-1 rounded-xl border p-3 text-left text-sm ${!priv ? "border-brand bg-soft text-brand" : "border-mist"}`}><b>Public</b><br />Anyone can join and listen</button>
            <button type="button" onClick={() => setPriv(true)} className={`flex-1 rounded-xl border p-3 text-left text-sm ${priv ? "border-brand bg-soft text-brand" : "border-mist"}`}><b>Private</b><br />Invite only, all can speak</button>
          </div>
          <button className="btn-primary w-full" disabled={busy}>{busy ? "Starting…" : "Go live"}</button>
          {err && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{err}</p>}
        </form>
      )}
      {rooms.length === 0 && <div className="card py-10 text-center"><div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-soft text-2xl">🎙️</div><div className="font-bold">No live rooms right now</div><p className="muted">Start one and your colleagues can drop in.</p></div>}
      {rooms.map((r) => (
        <Link key={r.id} href={`/rooms/${r.id}`} className="card flex items-center gap-3 transition hover:-translate-y-0.5 hover:shadow-pop">
          <span className="relative shrink-0 rounded-full bg-gradient-to-tr from-accent via-brand2 to-brand p-[3px]"><span className="block rounded-full bg-white p-[2px]"><Avatar p={r.host} size={46} /></span></span>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2"><span className="rounded-md bg-accent px-1.5 text-[10px] font-extrabold uppercase text-onaccent">Live</span>{r.is_private && <span className="text-xs text-ink/50">🔒 Private</span>}</div>
            <div className="truncate font-bold">{r.title}</div>
            <div className="text-xs text-ink/50">{displayName(r.host)} · started {timeAgo(r.created_at)} · {recent(r)} in room</div>
          </div>
          <span className="btn-primary">Join</span>
        </Link>
      ))}
    </div>
  );
}
