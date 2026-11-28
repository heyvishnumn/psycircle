"use client";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { DisconnectReason, Room as LkRoom, RoomEvent, Track } from "livekit-client";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { myConnections, other } from "@/lib/connections";
import { displayName, type Profile } from "@/lib/types";

type Part = { user_id: string; role: string; hand_raised: boolean; invited_up?: boolean; profiles: Profile };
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
  // Who is actually connected to the voice room right now (source of truth for "who's here").
  const [online, setOnline] = useState<string[]>([]);
  const [inviting, setInviting] = useState(false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const lk = useRef<LkRoom | null>(null);
  const audioBox = useRef<HTMLDivElement>(null);

  const mine = parts.find((p) => p.user_id === me!.id);
  const isMod = mine?.role === "host" || mine?.role === "moderator";

  const loadParts = useCallback(async () => {
    const { data } = await sb().from("room_participants").select("*,profiles(*)").eq("room_id", id);
    setParts((data || []) as Part[]);
  }, [id]);

  // Keep the latest values in refs so the join/leave effect below runs only once per room.
  const sessionRef = useRef(session); sessionRef.current = session;
  const roomRef = useRef<RoomRow | null>(null); roomRef.current = room;
  const leaving = useRef(false);
  const connecting = useRef(false);
  // The room is over: drop the call and send everyone back to the room list straight away.
  const closeRoom = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    const r = lk.current; lk.current = null; r?.disconnect();
    sb().from("room_participants").delete().match({ room_id: id, user_id: me!.id });
    router.replace("/rooms?ended=1");
  }, [id, me, router]);
  const closeRef = useRef(closeRoom); closeRef.current = closeRoom;

  const ensureJoined = useCallback(async (r: RoomRow) => {
    await sb().from("room_participants").upsert(
      { room_id: id, user_id: me!.id, role: r.host === me!.id ? "host" : r.is_private ? "speaker" : "listener" },
      { onConflict: "room_id,user_id", ignoreDuplicates: true });
  }, [id, me]);

  const connect = useCallback(async () => {
    if (connecting.current) return;
    connecting.current = true;
    try {
      const old = lk.current; lk.current = null; old?.disconnect();
      const res = await fetch("/api/livekit-token", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${sessionRef.current!.access_token}` }, body: JSON.stringify({ roomId: id }) });
      const j = await res.json();
      if (!res.ok) { setStatus(j.error); return; }
      const r = new LkRoom({ adaptiveStream: true });
      r.on(RoomEvent.TrackSubscribed, (track) => { if (track.kind === Track.Kind.Audio) audioBox.current?.appendChild(track.attach()); });
      r.on(RoomEvent.TrackUnsubscribed, (track) => track.detach().forEach((el) => el.remove()));
      r.on(RoomEvent.ActiveSpeakersChanged, (sp) => setSpeaking(sp.map((x) => x.identity)));
      const syncOnline = () => setOnline([...r.remoteParticipants.values()].map((x) => x.identity));
      r.on(RoomEvent.ParticipantConnected, syncOnline);
      r.on(RoomEvent.ParticipantDisconnected, syncOnline);
      r.on(RoomEvent.Reconnecting, () => setStatus("Connection dropped, reconnecting…"));
      r.on(RoomEvent.Reconnected, () => setStatus(""));
      r.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (lk.current !== r || leaving.current || !roomRef.current?.live) return;
        const why = reason !== undefined ? DisconnectReason[reason] : "UNKNOWN";
        if (why === "ROOM_DELETED") { closeRef.current(); return; }
        if (why === "DUPLICATE_IDENTITY") { setStatus("You joined this room on another device or tab, so this one was disconnected."); return; }
        setStatus(`Reconnecting… (${why})`);
        setTimeout(() => { if (!leaving.current && document.visibilityState === "visible") connect(); }, 2000);
      });
      await r.connect(j.url, j.token);
      lk.current = r; setCanSpeak(j.canSpeak); setMicOn(false); setStatus(""); syncOnline();
      r.startAudio().catch(() => setStatus("Tap anywhere to turn on sound"));
    } catch {
      setStatus("Couldn't connect to the voice server. Retrying…");
      setTimeout(() => { if (!leaving.current) connect(); }, 3000);
    } finally { connecting.current = false; }
  }, [id]);

  useEffect(() => {
    leaving.current = false;
    (async () => {
      const { data } = await sb().from("rooms").select("*").eq("id", id).single();
      if (!data) { setStatus("This room is private or doesn't exist."); return; }
      setRoom(data); roomRef.current = data;
      if (!data.live) { setStatus("This room has ended."); return; }
      await ensureJoined(data);
      await loadParts();
      connect();
    })();
    const ch = sb().channel("room-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_participants", filter: `room_id=eq.${id}` }, loadParts)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${id}` }, (p: { new: RoomRow }) => { setRoom(p.new); if (!p.new.live) closeRef.current(); })
      .subscribe();
    // Phones pause pages in the background: when the person comes back, rejoin and reconnect if needed.
    const onVisible = async () => {
      if (document.visibilityState !== "visible" || leaving.current || !roomRef.current?.live) return;
      await ensureJoined(roomRef.current); loadParts();
      if (!lk.current || lk.current.state === "disconnected") connect();
      else lk.current.startAudio().catch(() => {});
    };
    // Safety net in case a live update is missed: check every 5 seconds whether the room is still on.
    const poll = setInterval(async () => {
      if (leaving.current || document.visibilityState !== "visible" || !roomRef.current?.live) return;
      const { data } = await sb().from("rooms").select("live").eq("id", id).maybeSingle();
      if (!data || !data.live) closeRef.current();
    }, 5000);
    const unlockAudio = () => lk.current?.startAudio().then(() => setStatus((s) => (s.startsWith("Tap anywhere") ? "" : s))).catch(() => {});
    const onUnload = () => { sb().from("room_participants").delete().match({ room_id: id, user_id: me!.id }); };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("click", unlockAudio);
    return () => {
      leaving.current = true;
      clearInterval(poll); sb().removeChannel(ch); lk.current?.disconnect();
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("click", unlockAudio);
      sb().from("room_participants").delete().match({ room_id: id, user_id: me!.id });
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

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
  // Asks a listener to come up. They join the speakers only if they accept.
  const inviteUp = async (uid: string) => {
    const { error } = await sb().from("room_participants").update({ invited_up: true }).match({ room_id: id, user_id: uid });
    setActErr(error ? error.message : ""); loadParts();
  };
  const answerInvite = async (yes: boolean) => {
    const { error } = await sb().from("room_participants").update(yes ? { role: "speaker" } : { invited_up: false }).match({ room_id: id, user_id: me!.id });
    setActErr(error ? error.message : ""); loadParts();
  };
  const toggleHand = async () => {
    const { error } = await sb().from("room_participants").update({ hand_raised: !mine?.hand_raised }).match({ room_id: id, user_id: me!.id });
    setActErr(error ? error.message : ""); loadParts();
  };
  // Fallback refresh every 4s in case live updates are slow or blocked.
  useEffect(() => { const t = setInterval(loadParts, 4000); return () => clearInterval(t); }, [loadParts]);
  // Check in every 30s so room counts stay accurate and empty rooms end on their own.
  useEffect(() => {
    const beat = async () => {
      if (leaving.current || !roomRef.current?.live) return;
      const { count } = await sb().from("room_participants").update({ last_seen: new Date().toISOString() }, { count: "exact" }).match({ room_id: id, user_id: me!.id });
      if (count === 0 && roomRef.current) { await ensureJoined(roomRef.current); loadParts(); }
    };
    const t = setInterval(beat, 30000); return () => clearInterval(t);
  }, [id, me, ensureJoined, loadParts]);
  // Show only people who are connected now (plus yourself); people who closed the app drop off automatically.
  const here = lk.current ? parts.filter((p) => p.user_id === me!.id || online.includes(p.user_id)) : parts;
  const hands = here.filter((p) => p.hand_raised && p.role === "listener");
  const stage = here.filter((p) => room?.is_private || ["host", "moderator", "speaker"].includes(p.role));
  const audience = here.filter((p) => !stage.includes(p));

  const person = (p: Part) => (
    <div key={p.user_id} className="flex flex-col items-center gap-1 text-center">
      <div className={`rounded-full p-0.5 ${speaking.includes(p.user_id) ? "ring-4 ring-coral" : ""}`}><Avatar p={p.profiles} size={56} /></div>
      <div className="max-w-20 truncate text-xs font-semibold">{p.hand_raised && "✋ "}{p.profiles.full_name.split(" ")[0]}</div>
      <div className="text-[10px] text-ink/50">{p.role !== "listener" && p.role !== "speaker" ? p.role : ""}</div>
      {isMod && p.user_id !== me!.id && !room?.is_private && (
        <div className="flex gap-1 text-[10px]">
          {p.role === "listener" ? (p.hand_raised ? <button className="underline" onClick={() => setRole(p.user_id, "speaker")}>Accept</button>
              : p.invited_up ? <span className="text-ink/50">Invited…</span>
              : <button className="underline" onClick={() => inviteUp(p.user_id)}>Invite up</button>)
            : p.role !== "host" && <button className="underline" onClick={() => setRole(p.user_id, "listener")}>Move down</button>}
          {mine?.role === "host" && p.role === "speaker" && <button className="underline" onClick={() => setRole(p.user_id, "moderator")}>Make mod</button>}
        </div>
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div ref={audioBox} className="hidden" />
      <button className="text-sm font-semibold text-ink/60 hover:text-ink" onClick={() => router.push("/rooms")}>← All rooms</button>
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-brand via-brand2 to-accent p-5 text-white shadow-card">
        <div className="flex w-fit items-center gap-2 rounded-full bg-white/20 px-2.5 py-1 text-[11px] font-bold tracking-wide backdrop-blur">{room?.live && <span className="h-2 w-2 animate-pulse rounded-full bg-white" />}{room?.live ? "LIVE" : "ENDED"}{room?.is_private && " · Private"}</div>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight">{room?.title}</h1>
        {status && <p className="mt-2 text-sm text-white/85">{status}</p>}
      </div>
      {isMod && hands.length > 0 && (
        <div className="card space-y-2 border-accent">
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
      {room?.live && !room.is_private && mine?.role === "listener" && mine.invited_up && (
        <div role="alertdialog" className="card flex flex-wrap items-center gap-3 border-2 border-brand">
          <span className="text-2xl" aria-hidden>🎙️</span>
          <p className="flex-1 text-sm font-semibold">You&apos;ve been invited to speak. Join the speakers?</p>
          <button className="btn-primary" onClick={() => answerInvite(true)}>Join speakers</button>
          <button className="btn-ghost" onClick={() => answerInvite(false)}>Not now</button>
        </div>
      )}
      {actErr && <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{actErr}</p>}
      <div className="card">
        <div className="label">On stage</div>
        <div className="grid grid-cols-4 gap-4 sm:grid-cols-6">{stage.map(person)}</div>
        {audience.length > 0 && (<><div className="label mt-5">Listening ({audience.length})</div>
          <div className="grid grid-cols-4 gap-4 sm:grid-cols-6">{audience.map(person)}</div></>)}
      </div>
      {room?.live && (
        <div className="flex flex-wrap gap-2">
          {canSpeak ? (
            <button className={micOn ? "btn-coral" : "btn-primary"} onClick={async () => { await lk.current?.localParticipant.setMicrophoneEnabled(!micOn); setMicOn(!micOn); }}>{micOn ? "Mute" : "Unmute mic"}</button>
          ) : (
            <button className="btn-primary" onClick={toggleHand}>{mine?.hand_raised ? "Lower hand" : "✋ Raise hand"}</button>
          )}
          {!room.is_private && (mine?.role === "speaker" || mine?.role === "moderator") && <button className="btn-ghost" onClick={async () => { await lk.current?.localParticipant.setMicrophoneEnabled(false); setMicOn(false); setRole(me!.id, "listener"); }}>Leave stage</button>}
          {mine?.role === "host" && room.is_private && <button className="btn-ghost" onClick={async () => { setInviting(!inviting); setFriends((await myConnections(me!.id)).filter((c) => c.status === "accepted").map((c) => other(c, me!.id))); }}>Invite</button>}
          {room.is_private && <button className="btn-ghost" onClick={() => navigator.clipboard.writeText(`${location.origin}/rooms/join/${room.invite_code}`).then(() => alert("Room link copied. Paste it into a chat."))}>Copy room link</button>}
          {mine?.role === "host" ? (
            <button className="btn-ghost ml-auto text-red-700" onClick={async () => {
              const res = await fetch("/api/end-room", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session!.access_token}` }, body: JSON.stringify({ roomId: id }) }).catch(() => null);
              if (!res?.ok) await sb().from("rooms").update({ live: false, ended_at: new Date().toISOString() }).eq("id", id);
              leaving.current = true; lk.current?.disconnect(); router.replace("/rooms");
            }}>End room</button>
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
