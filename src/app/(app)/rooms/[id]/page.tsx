"use client";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { useRoomSession, type Part } from "@/components/RoomSession";
import { myConnections, other } from "@/lib/connections";
import { displayName, type Profile } from "@/lib/types";

export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const S = useRoomSession();
  // Opening a room page joins it (or keeps you in it if you were already there).
  useEffect(() => { S.join(id); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [inviting, setInviting] = useState(false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const current = S.id === id;
  const room = current ? S.room : null;
  const status = current ? S.status : "Connecting…";
  const { mine, isMod, hands, stage, audience, speaking, actErr, canSpeak, micOn, loadParts, setRole, inviteUp, answerInvite, toggleHand, toggleMic, leaveStage, leave, endRoom } = S;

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
            <button className={micOn ? "btn-coral" : "btn-primary"} onClick={toggleMic}>{micOn ? "Mute" : "Unmute mic"}</button>
          ) : (
            <button className="btn-primary" onClick={toggleHand}>{mine?.hand_raised ? "Lower hand" : "✋ Raise hand"}</button>
          )}
          {!room.is_private && (mine?.role === "speaker" || mine?.role === "moderator") && <button className="btn-ghost" onClick={leaveStage}>Leave stage</button>}
          {mine?.role === "host" && room.is_private && <button className="btn-ghost" onClick={async () => { setInviting(!inviting); setFriends((await myConnections(me!.id)).filter((c) => c.status === "accepted").map((c) => other(c, me!.id))); }}>Invite</button>}
          {room.is_private && <button className="btn-ghost" onClick={() => navigator.clipboard.writeText(`${location.origin}/rooms/join/${room.invite_code}`).then(() => alert("Room link copied. Paste it into a chat."))}>Copy room link</button>}
          {mine?.role === "host" ? (
            <button className="btn-ghost ml-auto text-red-700" onClick={async () => { await endRoom(); router.replace("/rooms"); }}>End room</button>
          ) : <button className="btn-ghost ml-auto" onClick={() => { leave(); router.push("/rooms"); }}>Leave quietly</button>}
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
