"use client";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Room as LkRoom, RoomEvent, Track } from "livekit-client";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { myConnections, other } from "@/lib/connections";
import { displayName, type Profile } from "@/lib/types";

type Part = { user_id: string; role: string; hand_raised: boolean; profiles: Profile };
type RoomRow = { id: string; title: string; is_private: boolean; live: boolean; host: string; invite_code: string };

export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me, session } = useAuth();
  const router = useRouter();
  const [room, setRoom] = useState<RoomRow | null>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [status, setStatus] = useState("Connecting…");
  const [micOn, setMicOn] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [speaking, setSpeaking] = useState<string[]>([]);
  const [inviting, setInviting] = useState(false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const lk = useRef<LkRoom | null>(null);
  const audioBox = useRef<HTMLDivElement>(null);

  const mine = parts.find((p) => p.user_id === me!.id);
  const isMod = mine?.role === "host" || mine?.role === "moderator";

  const loadParts = useCallback(async () => {
    const { data } = await sb().from("room_participants").select("user_id,role,hand_raised,profiles(*)").eq("room_id", id);
    setParts((data || []) as Part[]);
  }, [id]);

  const connect = useCallback(async () => {
    lk.current?.disconnect();
    const res = await fetch("/api/livekit-token", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session!.access_token}` }, body: JSON.stringify({ roomId: id }) });
    const j = await res.json();
    if (!res.ok) { setStatus(j.error); return; }
    const r = new LkRoom({ adaptiveStream: true });
    r.on(RoomEvent.TrackSubscribed, (track) => { if (track.kind === Track.Kind.Audio) audioBox.current?.appendChild(track.attach()); });
    r.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()));
    r.on(RoomEvent.ActiveSpeakersChanged, (sp) => setSpeaking(sp.map((s) => s.identity)));
    r.on(RoomEvent.Disconnected, () => setStatus("Disconnected"));
    await r.connect(j.url, j.token);
    await r.startAudio();
    lk.current = r; setCanSpeak(j.canSpeak); setMicOn(false); setStatus("");
  }, [id, session]);

  useEffect(() => {
    (async () => {
      const { data } = await sb().from("rooms").select("*").eq("id", id).single();
      if (!data) { setStatus("This room is private or doesn't exist."); return; }
      setRoom(data);
      if (!data.live) { setStatus("This room has ended."); return; }
      await sb().from("room_participants").upsert({ room_id: id, user_id: me!.id, role: data.host === me!.id ? "host" : data.is_private ? "speaker" : "listener" }, { onConflict: "room_id,user_id", ignoreDuplicates: true });
      await loadParts();
      connect();
    })();
    const ch = sb().channel("room-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_participants", filter: `room_id=eq.${id}` }, loadParts)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${id}` }, (p: { new: RoomRow }) => { setRoom(p.new); if (!p.new.live) { lk.current?.disconnect(); setStatus("The host ended this room."); } })
      .subscribe();
    const leave = () => { sb().from("room_participants").delete().match({ room_id: id, user_id: me!.id }); };
    window.addEventListener("pagehide", leave);
    return () => { sb().removeChannel(ch); lk.current?.disconnect(); window.removeEventListener("pagehide", leave); leave(); };
  }, [id, me, loadParts, connect]);

  // When promoted to speaker, reconnect with microphone rights.
  const prevRole = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (prevRole.current && prevRole.current !== mine?.role && room?.live) connect();
    prevRole.current = mine?.role;
  }, [mine?.role, room?.live, connect]);

  const [actErr, setActErr] = useState("");
  const setRole = async (uid: string, role: string) => {
    const { error } = await sb().from("room_participants").update({ role, hand_raised: false }).match({ room_id: id, user_id: uid });
    setActErr(error ? error.message : ""); loadParts();
  };
  const toggleHand = async () => {
    const { error } = await sb().from("room_participants").update({ hand_raised: !mine?.hand_raised }).match({ room_id: id, user_id: me!.id });
    setActErr(error ? error.message : ""); loadParts();
  };
  // Fallback refresh every 4s in case live updates are slow or blocked.
  useEffect(() => { const t = setInterval(loadParts, 4000); return () => clearInterval(t); }, [loadParts]);
  const hands = parts.filter((p) => p.hand_raised && p.role === "listener");
  const stage = parts.filter((p) => room?.is_private || ["host", "moderator", "speaker"].includes(p.role));
  const audience = parts.filter((p) => !stage.includes(p));

  const Person = ({ p }: { p: Part }) => (
    <div className="flex flex-col items-center gap-1 text-center">
      <div className={`rounded-full p-0.5 ${speaking.includes(p.user_id) ? "ring-4 ring-coral" : ""}`}><Avatar p={p.profiles} size={56} /></div>
      <div className="max-w-20 truncate text-xs font-semibold">{p.hand_raised && "✋ "}{p.profiles.full_name.split(" ")[0]}</div>
      <div className="text-[10px] text-ink/50">{p.role !== "listener" && p.role !== "speaker" ? p.role : ""}</div>
      {isMod && p.user_id !== me!.id && !room?.is_private && (
        <div className="flex gap-1 text-[10px]">
          {p.role === "listener" ? <button className="underline" onClick={() => setRole(p.user_id, "speaker")}>{p.hand_raised ? "Accept" : "Invite up"}</button>
            : p.role !== "host" && <button className="underline" onClick={() => setRole(p.user_id, "listener")}>Move down</button>}
          {mine?.role === "host" && p.role === "speaker" && <button className="underline" onClick={() => setRole(p.user_id, "moderator")}>Make mod</button>}
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div ref={audioBox} className="hidden" />
      <button className="text-sm underline" onClick={() => router.push("/rooms")}>← All rooms</button>
      <div className="rounded-2xl bg-ink p-5 text-cream">
        <div className="flex items-center gap-2 text-xs">{room?.live && <span className="h-2 w-2 animate-pulse rounded-full bg-coral" />}{room?.live ? "LIVE" : "ENDED"}{room?.is_private && " · Private"}</div>
        <h1 className="mt-1 font-serif text-2xl font-semibold">{room?.title}</h1>
        {status && <p className="mt-2 text-sm text-coral">{status}</p>}
      </div>
      {isMod && hands.length > 0 && (
        <div className="card space-y-2 border-coral">
          <div className="label">✋ Hands raised</div>
          {hands.map((h) => (
            <div key={h.user_id} className="flex items-center gap-3">
              <Avatar p={h.profiles} size={30} /><span className="flex-1 text-sm font-semibold">{displayName(h.profiles)}</span>
              <button className="btn-primary" onClick={() => setRole(h.user_id, "speaker")}>Let them speak</button>
              <button className="btn-ghost" onClick={async () => { await sb().from("room_participants").update({ hand_raised: false }).match({ room_id: id, user_id: h.user_id }); loadParts(); }}>Dismiss</button>
            </div>
          ))}
        </div>
      )}
      {actErr && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{actErr}</p>}
      <div className="card">
        <div className="label">On stage</div>
        <div className="grid grid-cols-4 gap-4 sm:grid-cols-6">{stage.map((p) => <Person key={p.user_id} p={p} />)}</div>
        {audience.length > 0 && (<><div className="label mt-5">Listening ({audience.length})</div>
          <div className="grid grid-cols-4 gap-4 sm:grid-cols-6">{audience.map((p) => <Person key={p.user_id} p={p} />)}</div></>)}
      </div>
      {room?.live && (
        <div className="flex flex-wrap gap-2">
          {canSpeak ? (
            <button className={micOn ? "btn-coral" : "btn-primary"} onClick={async () => { await lk.current?.localParticipant.setMicrophoneEnabled(!micOn); setMicOn(!micOn); }}>{micOn ? "Mute" : "Unmute mic"}</button>
          ) : (
            <button className="btn-primary" onClick={toggleHand}>{mine?.hand_raised ? "Lower hand" : "✋ Raise hand"}</button>
          )}
          {mine?.role === "host" && room.is_private && <button className="btn-ghost" onClick={async () => { setInviting(!inviting); setFriends((await myConnections(me!.id)).filter((c) => c.status === "accepted").map((c) => other(c, me!.id))); }}>Invite</button>}
          {room.is_private && <button className="btn-ghost" onClick={() => navigator.clipboard.writeText(`${location.origin}/rooms/join/${room.invite_code}`).then(() => alert("Room link copied. Paste it into a chat."))}>Copy room link</button>}
          {mine?.role === "host" ? (
            <button className="btn-ghost ml-auto text-red-700" onClick={async () => { await sb().from("rooms").update({ live: false, ended_at: new Date().toISOString() }).eq("id", id); router.push("/rooms"); }}>End room</button>
          ) : <button className="btn-ghost ml-auto" onClick={() => router.push("/rooms")}>Leave quietly</button>}
        </div>
      )}
      {inviting && (
        <div className="card divide-y divide-mist">
          {friends.length === 0 && <p className="muted">No connections to invite yet.</p>}
          {friends.map((f) => (
            <div key={f.id} className="flex items-center gap-3 py-2"><Avatar p={f} size={30} /><span className="flex-1">{displayName(f)}</span>
              <button className="btn-ghost" onClick={async (e) => { (e.target as HTMLButtonElement).textContent = "Invited"; await sb().from("room_invites").insert({ room_id: id, user_id: f.id }); }}>Invite</button></div>
          ))}
        </div>
      )}
    </div>
  );
}
