"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { DisconnectReason, Room as LkRoom, RoomEvent, Track } from "livekit-client";
import { guidelinesError } from "@/lib/guidelines";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import type { Profile } from "@/lib/types";

export type Part = { user_id: string; role: string; hand_raised: boolean; invited_up?: boolean; last_seen?: string; joined_at?: string; profiles: Profile };
export type RoomMsg = { id: string; room_id: string; sender: string; body: string; created_at: string; profiles?: Profile };
export type RoomRow = { id: string; title: string; is_private: boolean; live: boolean; host: string; invite_code: string; circle_id?: string | null };

/** Keeps the voice room connected while the member moves around the app.
 *  They leave only by tapping Leave or End room, or when the host ends the room. */
function useRoomState() {
  const { me, session } = useAuth();
  const router = useRouter();
  const path = usePathname();

  const [actErr, setActErr] = useState("");
  const [room, setRoom] = useState<RoomRow | null>(null);
  const [parts, setParts] = useState<Part[]>([]);
  const [status, setStatus] = useState("Connecting…");
  const [micOn, setMicOn] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const [speaking, setSpeaking] = useState<string[]>([]);
  // Who is actually connected to the voice room right now (source of truth for "who's here").
  const [online, setOnline] = useState<string[]>([]);
  const lk = useRef<LkRoom | null>(null);
  const audioBox = useRef<HTMLDivElement>(null);
  const [id, setId] = useState<string | null>(null);
  const [endedNote, setEndedNote] = useState(false);
  const pathRef = useRef(path); pathRef.current = path;
  // In-room text chat. Only people in the room can read it, and it is wiped when the room ends.
  const [chat, setChat] = useState<RoomMsg[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatSeen, setChatSeen] = useState("");

  const mine = parts.find((p) => p.user_id === me?.id);
  const isMod = mine?.role === "host" || mine?.role === "moderator";

  const loadParts = useCallback(async () => {
    if (!id) return;
    const { data } = await sb().from("room_participants").select("*,profiles(*)").eq("room_id", id);
    setParts((data || []) as Part[]);
  }, [id]);

  const loadChat = useCallback(async () => {
    if (!id) return;
    const { data, error } = await sb().from("room_messages").select("*,profiles(*)").eq("room_id", id).order("created_at").limit(300);
    if (!error && data) setChat((old) => (old.length === data.length && old[old.length - 1]?.id === data[data.length - 1]?.id ? old : (data as RoomMsg[])));
  }, [id]);
  const sendChat = async (body: string) => {
    const text = body.trim().slice(0, 500);
    if (!id || !text) return true;
    const { data, error } = await sb().from("room_messages").insert({ room_id: id, sender: me!.id, body: text }).select("*,profiles(*)").single();
    // A word-filter refusal comes back as text to show; any other failure as false.
    if (error) return guidelinesError(error) || false;
    setChat((m) => (m.some((x) => x.id === data.id) ? m : [...m, data as RoomMsg]));
    return true;
  };
  const deleteChat = async (mid: string) => {
    const { error } = await sb().from("room_messages").delete().eq("id", mid);
    if (!error) setChat((m) => m.filter((x) => x.id !== mid));
  };
  // While the chat is open, everything in it counts as read.
  useEffect(() => { if (chatOpen && chat.length) setChatSeen(chat[chat.length - 1].created_at); }, [chatOpen, chat]);
  const chatUnread = chat.filter((m) => m.sender !== me?.id && m.created_at > chatSeen).length;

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
    // Only send people to the room list if they are looking at the room; elsewhere just tell them.
    if (pathRef.current === `/rooms/${id}`) router.replace("/rooms?ended=1");
    else { setEndedNote(true); setTimeout(() => setEndedNote(false), 6000); }
    setId(null);
  }, [id, router]);
  const closeRef = useRef(closeRoom); closeRef.current = closeRoom;

  const ensureJoined = useCallback(async (r: RoomRow) => {
    await sb().from("room_participants").upsert(
      { room_id: id, user_id: me!.id, role: r.host === me!.id ? "host" : r.is_private ? "speaker" : "listener" },
      { onConflict: "room_id,user_id", ignoreDuplicates: true });
    // Coming back to a room you were already in: check in now so others see you straight away.
    await sb().from("room_participants").update({ last_seen: new Date().toISOString() }).match({ room_id: id, user_id: me!.id });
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
      r.on(RoomEvent.Reconnected, () => { setStatus(""); syncOnline(); });
      r.on(RoomEvent.Disconnected, (reason?: DisconnectReason) => {
        if (lk.current !== r || leaving.current || !roomRef.current?.live) return;
        const why = reason !== undefined ? DisconnectReason[reason] : "UNKNOWN";
        if (why === "ROOM_DELETED") { closeRef.current(); return; }
        if (why === "DUPLICATE_IDENTITY") { setStatus("You joined this room on another device or tab, so this one was disconnected."); return; }
        setStatus(`Reconnecting… (${why})`);
        // Reconnect even when the app is minimised, so the room keeps playing in the background.
        setTimeout(() => { if (!leaving.current) connect(); }, 2000);
      });
      await r.connect(j.url, j.token);
      lk.current = r; setCanSpeak(j.canSpeak); setMicOn(false); setStatus(""); syncOnline();
      r.startAudio().catch(() => setStatus("Tap anywhere to turn on sound"));
      // Show the room in the phone's media controls (lock screen / notification shade). This tells the
      // phone a live call is playing, so it is far less likely to pause it when the app is minimised.
      if ("mediaSession" in navigator && roomRef.current) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: roomRef.current.title, artist: "PsyHuddle live room", artwork: [{ src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" }] });
        navigator.mediaSession.playbackState = "playing";
        try { navigator.mediaSession.setActionHandler("pause", () => { r.localParticipant.setMicrophoneEnabled(false); setMicOn(false); }); } catch { /* not supported */ }
        try { navigator.mediaSession.setActionHandler("play", () => { r.startAudio().catch(() => {}); }); } catch { /* not supported */ }
      }
    } catch {
      setStatus("Couldn't connect to the voice server. Retrying…");
      setTimeout(() => { if (!leaving.current) connect(); }, 3000);
    } finally { connecting.current = false; }
  }, [id]);

  useEffect(() => {
    if (!id || !me) return;
    leaving.current = false;
    setChat([]); setChatSeen(""); setChatOpen(false);
    setRoom(null); roomRef.current = null; setParts([]); setStatus("Connecting…"); setOnline([]); setSpeaking([]); setMicOn(false); setCanSpeak(false); setActErr("");
    (async () => {
      const { data } = await sb().from("rooms").select("*").eq("id", id).single();
      if (!data) { setStatus("This room is private or doesn't exist."); return; }
      setRoom(data); roomRef.current = data;
      if (!data.live) { setStatus("This room has ended."); return; }
      await ensureJoined(data);
      await loadParts();
      connect();
      loadChat();
    })();
    const ch = sb().channel("room-" + id)
      .on("postgres_changes", { event: "*", schema: "public", table: "room_participants", filter: `room_id=eq.${id}` }, loadParts)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "room_messages", filter: `room_id=eq.${id}` }, () => loadChat())
      // Deleted messages can't be filtered by room, so just drop the id if we have it.
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "room_messages" }, (p: { old: { id?: string } }) => setChat((m) => m.filter((x) => x.id !== p.old.id)))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${id}` }, (p: { new: RoomRow }) => { setRoom(p.new); if (!p.new.live) closeRef.current(); })
      .subscribe();
    // Phones pause pages in the background: when the person comes back, rejoin and reconnect if needed.
    const onVisible = async () => {
      if (document.visibilityState !== "visible" || leaving.current || !roomRef.current?.live) return;
      await ensureJoined(roomRef.current); loadParts(); loadChat();
      if (!lk.current || lk.current.state === "disconnected") connect();
      else lk.current.startAudio().catch(() => {});
    };
    // Safety net in case a live update is missed: check every 5 seconds whether the room is still on.
    const poll = setInterval(async () => {
      if (leaving.current || document.visibilityState !== "visible" || !roomRef.current?.live) return;
      const { data, error } = await sb().from("rooms").select("live").eq("id", id).maybeSingle();
      if (!error && (!data || !data.live)) closeRef.current(); // a network hiccup never kicks anyone out
    }, 5000);
    const unlockAudio = () => lk.current?.startAudio().then(() => setStatus((s) => (s.startsWith("Tap anywhere") ? "" : s))).catch(() => {});
    const onUnload = () => { sb().from("room_participants").delete().match({ room_id: id, user_id: me!.id }); };
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("visibilitychange", onVisible);
    document.addEventListener("click", unlockAudio);
    return () => {
      leaving.current = true;
      clearInterval(poll); sb().removeChannel(ch);
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("visibilitychange", onVisible);
      document.removeEventListener("click", unlockAudio);
      const r = lk.current; lk.current = null; r?.disconnect();
      sb().from("room_participants").delete().match({ room_id: id, user_id: me!.id });
      setRoom(null); roomRef.current = null; setParts([]); setMicOn(false); setCanSpeak(false); setChat([]); setChatOpen(false);
      if ("mediaSession" in navigator) { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = "none"; }
    };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // When promoted to speaker, reconnect with microphone rights.
  const prevRole = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (prevRole.current && prevRole.current !== mine?.role && room?.live) connect();
    prevRole.current = mine?.role;
  }, [mine?.role, room?.live, connect]);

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
  // Fallback refresh every 4s in case live updates are slow or blocked. Also re-reads who is on the
  // voice line, because a phone that was asleep can miss the "someone joined" event.
  useEffect(() => {
    if (!id) return;
    const t = setInterval(() => {
      loadParts();
      const r = lk.current;
      if (r) setOnline((old) => { const now = [...r.remoteParticipants.values()].map((x) => x.identity); return now.length === old.length && now.every((x) => old.includes(x)) ? old : now; });
    }, 4000);
    return () => clearInterval(t);
  }, [id, loadParts]);
  useEffect(() => {
    if (!id) return;
    const t = setInterval(() => { if (document.visibilityState === "visible" && roomRef.current?.live) loadChat(); }, 5000);
    return () => clearInterval(t);
  }, [id, loadChat]);
  // Check in every 30s so room counts stay accurate and empty rooms end on their own.
  useEffect(() => {
    const beat = async () => {
      if (!id || leaving.current || !roomRef.current?.live) return;
      const { count } = await sb().from("room_participants").update({ last_seen: new Date().toISOString() }, { count: "exact" }).match({ room_id: id, user_id: me!.id });
      if (count === 0 && roomRef.current) { await ensureJoined(roomRef.current); loadParts(); }
    };
    const t = setInterval(beat, 30000); return () => clearInterval(t);
  }, [id, me, ensureJoined, loadParts]);
  // Who is in the room: anyone on the voice line, plus anyone whose app checked in recently (every 30s).
  // The check-in matters: someone who joined late can be in the room before their voice line is up, or their
  // line can drop for a moment, and the host must still see them and their raised hand.
  // "Recently" is measured against the newest check-in, not this phone's clock, so a wrong clock can't hide anyone.
  const latest = Math.max(0, ...parts.map((p) => Date.parse(p.last_seen || p.joined_at || "") || 0));
  const fresh = (p: Part) => { const t = Date.parse(p.last_seen || p.joined_at || "") || 0; return !t || latest - t < 90000; };
  const here = lk.current ? parts.filter((p) => p.user_id === me!.id || online.includes(p.user_id) || fresh(p)) : parts;
  const hands = here.filter((p) => p.hand_raised && p.role === "listener");
  const stage = here.filter((p) => room?.is_private || ["host", "moderator", "speaker"].includes(p.role));
  const audience = here.filter((p) => !stage.includes(p));

  const toggleMic = async () => { await lk.current?.localParticipant.setMicrophoneEnabled(!micOn); setMicOn(!micOn); };
  const leaveStage = async () => { await lk.current?.localParticipant.setMicrophoneEnabled(false); setMicOn(false); setRole(me!.id, "listener"); };
  const join = useCallback((rid: string) => setId((cur) => (cur === rid ? cur : rid)), []);
  const leave = useCallback(() => { leaving.current = true; setId(null); }, []);
  const endRoom = async () => {
    if (!id) return;
    const res = await fetch("/api/end-room", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session!.access_token}` }, body: JSON.stringify({ roomId: id }) }).catch(() => null);
    if (!res?.ok) await sb().from("rooms").update({ live: false, ended_at: new Date().toISOString() }).eq("id", id);
    leave();
  };
  return { id, room, parts, status, micOn, canSpeak, speaking, online, mine, isMod, here, hands, stage, audience, actErr, endedNote,
    chat, chatOpen, setChatOpen, chatUnread, sendChat, deleteChat,
    audioBox, loadParts, setRole, inviteUp, answerInvite, toggleHand, toggleMic, leaveStage, join, leave, endRoom };
}

type RoomSession = ReturnType<typeof useRoomState>;
const Ctx = createContext<RoomSession | null>(null);
export const useRoomSession = () => useContext(Ctx)!;

export function RoomSessionProvider({ children }: { children: React.ReactNode }) {
  const s = useRoomState();
  return <Ctx.Provider value={s}>{children}<div ref={s.audioBox} className="hidden" /></Ctx.Provider>;
}

/** A small bar shown on every other page while you are in a room: back to the room, mute, or leave. */
export function RoomMiniBar() {
  const S = useRoomSession();
  const path = usePathname();
  const router = useRouter();
  if (S.endedNote) return (
    <div role="status" style={{ bottom: "calc(5.75rem + env(safe-area-inset-bottom))" }} className="slidein fixed inset-x-3 z-30 mx-auto max-w-sm rounded-2xl bg-ink px-4 py-3 text-sm font-semibold text-cream shadow-pop md:!bottom-6">The host ended the room.</div>
  );
  if (!S.id || !S.room?.live || path === `/rooms/${S.id}`) return null;
  return (
    <div style={{ bottom: "calc(5.75rem + env(safe-area-inset-bottom))" }} className="slidein fixed inset-x-3 z-30 mx-auto flex max-w-md items-center gap-2 overflow-hidden rounded-full bg-ink p-1.5 pl-4 text-cream shadow-pop md:!bottom-6">
      <button className="flex min-w-0 flex-1 items-center gap-2.5 text-left" onClick={() => router.push(`/rooms/${S.id}`)}>
        <span className="eq shrink-0 text-brand" aria-hidden><i /><i /><i /><i /></span>
        <span className="min-w-0">
          <span className="block text-[0.75rem] font-bold uppercase tracking-wide text-brand">You&apos;re in a live room</span>
          <span className="block truncate text-sm font-semibold">{S.room.title}</span>
        </span>
      </button>
      {S.canSpeak && <button data-haptic="tick" className="tap min-h-10 rounded-full bg-cream/15 px-3 text-sm font-bold" onClick={S.toggleMic}>{S.micOn ? "Mute" : "Unmute"}</button>}
      <button data-haptic="tick" className="tap relative min-h-10 rounded-full bg-brand px-3.5 text-sm font-bold text-onbrand" onClick={() => router.push(`/rooms/${S.id}`)} aria-label={S.chatUnread ? `Open room, ${S.chatUnread} new chat messages` : "Open room"}>
        Open
        {S.chatUnread > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[0.75rem] font-bold text-onaccent ring-2 ring-ink" aria-hidden>{S.chatUnread > 9 ? "9+" : S.chatUnread}</span>}
      </button>
      {S.mine?.role === "host"
        ? <button data-haptic="thud" className="tap min-h-10 rounded-full bg-accent px-3 text-sm font-bold text-onaccent" onClick={() => { if (confirm("End this room for everyone?")) S.endRoom(); }}>End</button>
        : <button data-haptic="thud" className="tap min-h-10 rounded-full bg-cream/15 px-3 text-sm font-bold" onClick={S.leave}>Leave</button>}
    </div>
  );
}
