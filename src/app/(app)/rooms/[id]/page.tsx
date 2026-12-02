"use client";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { useRoomSession, type Part } from "@/components/RoomSession";
import { RoomChatLine, RoomChatSheet } from "@/components/RoomChat";
import { CircleRoomNote } from "@/components/Circles";
import { myConnections, other } from "@/lib/connections";
import { displayName, type Profile } from "@/lib/types";
import type { Haptic } from "@/lib/haptics";

export default function RoomPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const S = useRoomSession();
  // Opening a room page joins it (or keeps you in it if you were already there).
  useEffect(() => { S.join(id); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  // Close the chat when leaving the room screen, so it isn't still open when they come back.
  useEffect(() => () => S.setChatOpen(false), []); // eslint-disable-line react-hooks/exhaustive-deps
  const [inviting, setInviting] = useState(false);
  const [friends, setFriends] = useState<Profile[] | null>(null);
  const [invited, setInvited] = useState<string[]>([]);
  const current = S.id === id;
  const room = current ? S.room : null;
  const status = current ? S.status : "Connecting…";
  const { chatUnread, setChatOpen, mine, isMod, hands, stage, audience, speaking, actErr, canSpeak, micOn, loadParts, setRole, inviteUp, answerInvite, toggleHand, toggleMic, leaveStage, leave, endRoom } = S;

  const [sel, setSel] = useState<Part | null>(null);
  const first = (p: Part) => p.profiles.full_name.replace(/^Dr\.? /, "").split(" ")[0];
  const roleLabel = (p: Part) => (p.role === "host" ? "Host" : p.role === "moderator" ? "Moderator" : p.role === "speaker" ? "Speaker" : "");
  const canManage = (p: Part) => isMod && p.user_id !== me!.id && !room?.is_private;
  const face = (p: Part, size: number) => (
    <span className={`spk relative inline-block ${speaking.includes(p.user_id) ? "on" : ""}`}>
      <Avatar p={p.profiles} size={size} />
      {p.hand_raised && <span className="absolute -right-1 -top-1 grid h-6 w-6 place-items-center rounded-full bg-accent text-onaccent ring-2 ring-surface" aria-label="Hand raised"><Icon name="hand" size={13} /></span>}
    </span>
  );
  const tap = (p: Part) => canManage(p) ? { role: "button", tabIndex: 0, onClick: () => setSel(p), onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter") setSel(p); } } : {};

  const host = stage.find((p) => p.role === "host") || stage[0];
  const ring = stage.filter((p) => p !== host);
  const orbit = ring.slice(0, 8);
  const extra = ring.slice(8);
  const live = !!room?.live;

  return (
    <div className="relative -mx-4 -mt-3 flex min-h-[calc(100dvh-9rem)] flex-col overflow-hidden sm:-mx-5 md:mx-0 md:mt-0 md:min-h-[calc(100dvh-3rem)] md:rounded-[32px]">
      {/* White room with soft lime and coral shapes that slowly change shape behind it.
          Layers use negative z so the room's pop-up sheets (z-50) still cover the tab bar. */}
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-20 bg-surface" />
      <span aria-hidden className="morph pointer-events-none absolute -right-16 -top-14 -z-10 h-56 w-56 bg-c1" />
      <span aria-hidden className="morph pointer-events-none absolute -left-20 top-72 -z-10 h-44 w-44 bg-c2/70" style={{ animationDelay: "-3s" }} />
      <div className="flex items-center justify-between px-4 pt-3">
        <button className="tap grid h-11 w-11 place-items-center rounded-2xl bg-cream text-ink" aria-label="All rooms" onClick={() => router.push("/rooms")}><Icon name="back" /></button>
        <span className={`flex items-center gap-2 rounded-full px-3 py-1.5 text-[0.8125rem] font-extrabold tracking-wide ${live ? "bg-accent text-onaccent" : "bg-soft text-muted"}`}>{live && <span className="blink h-2 w-2 rounded-full bg-onaccent" aria-hidden />}{live ? "LIVE" : "ENDED"} · {room?.is_private ? "PRIVATE" : "PUBLIC"}</span>
        <span className="w-11" />
      </div>
      <div className="px-6 pt-1 text-center">
        <h1 className="font-display text-[1.75rem] font-extrabold leading-[1.05] tracking-tight">{room?.title}</h1>
        <p className="mt-1.5 text-sm text-muted">{live ? `${audience.length} listening · ` : ""}Not recorded.{status ? ` ${status}` : ""}</p>
      </div>

      {live && room?.circle_id && <CircleRoomNote circleId={room.circle_id} />}

      {isMod && hands.length > 0 && (
        <div className="slidein mx-4 mt-4 space-y-2 rounded-3xl border-[1.5px] border-mist bg-surface p-4">
          <div className="label flex items-center gap-1.5 text-accentink"><Icon name="hand" size={14} /> Hands raised</div>
          {hands.map((h) => (
            <div key={h.user_id} className="flex flex-wrap items-center gap-2">
              <Avatar p={h.profiles} size={30} /><span className="min-w-0 flex-1 truncate text-sm font-semibold">{displayName(h.profiles)}</span>
              <button data-haptic="tick" className="btn-primary !py-2" onClick={() => setRole(h.user_id, "speaker")}>Let them speak</button>
              <button className="btn-ghost !py-2" onClick={async () => { await sb().from("room_participants").update({ hand_raised: false }).match({ room_id: id, user_id: h.user_id }); loadParts(); }}>Dismiss</button>
            </div>
          ))}
        </div>
      )}
      {live && !room!.is_private && mine?.role === "listener" && mine.invited_up && (
        <div role="alertdialog" className="slidein mx-4 mt-4 flex flex-wrap items-center gap-3 rounded-3xl bg-brand p-4 text-onbrand">
          <span className="grid h-10 w-10 place-items-center rounded-full bg-ink text-brand" aria-hidden><Icon name="mic" size={20} /></span>
          <p className="min-w-0 flex-1 text-sm font-semibold">You&apos;ve been invited to speak. Join the speakers?</p>
          <button data-haptic="join" className="btn-dark" onClick={() => answerInvite(true)}>Join speakers</button>
          <button className="btn bg-surface text-ink" onClick={() => answerInvite(false)}>Not now</button>
        </div>
      )}
      {actErr && <p className="mx-4 mt-3 rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{actErr}</p>}

      {/* Speakers circle the host */}
      {host && (
        <div className="relative mx-auto mt-6 aspect-square w-[min(280px,72%)] md:mt-10 md:w-[min(300px,78%)]">
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 text-center" {...tap(host)}>
            <span className="glow" aria-hidden />
            <span className="relative">{face(host, 96)}</span>
            <small className="relative mt-2 block whitespace-nowrap text-sm font-bold text-ink">{first(host)}{host.role === "host" ? <span className="font-semibold text-muted">, host</span> : ""}</small>
          </div>
          {orbit.map((p, i) => {
            const a = (i / orbit.length) * Math.PI * 2 - Math.PI / 2;
            return (
              <div key={p.user_id} className="absolute -translate-x-1/2 -translate-y-1/2 text-center" style={{ left: `${50 + Math.cos(a) * 44}%`, top: `${50 + Math.sin(a) * 44}%` }} {...tap(p)}>
                <div className="rise" style={{ "--i": i } as React.CSSProperties}>
                  {face(p, orbit.length > 6 ? 48 : 56)}
                  <small className="mt-1.5 block max-w-[80px] truncate text-[0.8125rem] font-semibold text-ink">{first(p)}{p.role === "moderator" ? " · mod" : ""}</small>
                </div>
              </div>
            );
          })}
        </div>
      )}
      {extra.length > 0 && (
        <div className="mx-4 mt-6 grid grid-cols-4 gap-3 sm:grid-cols-6">
          {extra.map((p) => <div key={p.user_id} className="text-center" {...tap(p)}>{face(p, 52)}<small className="mt-1 block truncate text-xs text-muted">{first(p)}</small></div>)}
        </div>
      )}

      {audience.length > 0 && (
        <div className="mx-4 mt-8">
          <div className="mb-3 text-[0.8125rem] font-bold uppercase tracking-wide text-muted">Listening ({audience.length}){isMod && !room?.is_private && " · tap someone to invite them up"}</div>
          <div className="grid grid-cols-5 gap-3 sm:grid-cols-8">
            {audience.map((p, i) => (
              <div key={p.user_id} className="rise text-center" style={{ "--i": i } as React.CSSProperties} {...tap(p)}>
                {face(p, 44)}
                <small className="mt-1 block truncate text-xs text-muted">{p.invited_up ? "Invited…" : first(p)}</small>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* People to invite: a bottom sheet on phones (so the room controls stay on screen), a card in the page on wider screens. */}
      {inviting && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] md:static md:z-auto md:mx-4 md:mt-6 md:block md:bg-transparent md:backdrop-blur-none" onClick={() => setInviting(false)}>
          <div role="dialog" aria-label="Invite people" onClick={(e) => e.stopPropagation()}
            className="slidein flex max-h-[70dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-mist bg-surface pb-[env(safe-area-inset-bottom)] shadow-pop md:max-h-none md:max-w-none md:rounded-3xl md:border-0 md:pb-0 md:shadow-none">
            <div className="flex items-center gap-3 border-b border-mist px-4 py-3 md:hidden">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-brand text-onbrand"><Icon name="plus" size={18} /></span>
              <div className="min-w-0 flex-1">
                <div className="font-bold">Invite people</div>
                <div className="text-[0.8125rem] text-muted">Your connections get a pop-up to join.</div>
              </div>
              <button className="grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-soft" aria-label="Close" onClick={() => setInviting(false)}><Icon name="x" size={18} /></button>
            </div>
            <div className="divide-y divide-mist overflow-y-auto overscroll-contain px-4 py-2">
              {friends === null && <p className="muted py-2">Loading…</p>}
              {friends?.length === 0 && <p className="muted py-2">No connections to invite yet.</p>}
              {friends?.map((f) => (
                <div key={f.id} className="flex items-center gap-3 py-2"><Avatar p={f} size={30} /><span className="min-w-0 flex-1 truncate">{displayName(f)}</span>
                  <button data-haptic="tick" className="btn-ghost !py-2" disabled={invited.includes(f.id)} onClick={async () => { setInvited((v) => [...v, f.id]); await sb().from("room_invites").insert({ room_id: id, user_id: f.id }); }}>{invited.includes(f.id) ? "Invited" : "Invite"}</button></div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Chat line + controls stay together at the bottom of the room */}
      {live && <div className="mt-auto" />}
      {live && current && <RoomChatLine />}
      {live && (
        <div className="flex flex-wrap items-start justify-center gap-x-1 gap-y-2 px-2 pb-4 pt-4 min-[360px]:gap-x-2 min-[360px]:px-4 sm:gap-6 md:pt-6">
          {mine?.role === "host" ? (
            <Dock haptic="thud" label="End room" tone="danger" onClick={async () => { if (confirm("End this room for everyone?")) { await endRoom(); router.replace("/rooms"); } }}><Icon name="x" /></Dock>
          ) : <Dock haptic="thud" label="Leave" tone="danger" onClick={() => { leave(); router.push("/rooms"); }}><Icon name="x" /></Dock>}
          {canSpeak ? (
            <Dock big haptic="tick" label={micOn ? "Mute" : "Unmute"} tone={micOn ? "brand" : "soft"} onClick={toggleMic}><Icon name={micOn ? "mic" : "micoff"} size={30} /></Dock>
          ) : (
            <Dock big haptic={mine?.hand_raised ? "soft" : "knock"} label={mine?.hand_raised ? "Lower hand" : "Raise hand"} tone={mine?.hand_raised ? "peach" : "brand"} onClick={toggleHand}><span key={String(mine?.hand_raised)} className={mine?.hand_raised ? "wig" : ""}><Icon name="hand" size={30} /></span></Dock>
          )}
          <Dock haptic="tick" label="Chat" tone="soft" badge={chatUnread} onClick={() => setChatOpen(true)}><Icon name="chat" /></Dock>
          {!room!.is_private && (mine?.role === "speaker" || mine?.role === "moderator") && <Dock label="Leave stage" onClick={leaveStage}><Icon name="back" className="-rotate-90" /></Dock>}
          {mine?.role === "host" && <Dock label="Invite" tone={inviting ? "brand" : "soft"} onClick={async () => { setInviting(!inviting); if (inviting) return; setFriends((await myConnections(me!.id)).filter((c) => c.status === "accepted").map((c) => other(c, me!.id))); }}><Icon name="plus" /></Dock>}
          {(room!.is_private || isMod) && <Dock label="Copy link" onClick={() => navigator.clipboard.writeText(room!.is_private ? `${location.origin}/rooms/join/${room!.invite_code}` : `${location.origin}/rooms/${id}`).then(() => alert("Room link copied. Paste it into a chat."))}><Icon name="link" /></Dock>}
        </div>
      )}

      {current && <RoomChatSheet />}

      {/* Moderator actions for one person */}
      {sel && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={() => setSel(null)}>
          <div role="dialog" aria-label={displayName(sel.profiles)} className="slidein w-full max-w-sm rounded-t-3xl bg-surface p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center gap-3"><Avatar p={sel.profiles} size={48} /><div className="min-w-0"><div className="truncate font-bold">{displayName(sel.profiles)}</div><div className="text-sm text-muted">{roleLabel(sel) || "Listening"}{sel.hand_raised && " · hand raised"}</div></div></div>
            <div className="mt-4 grid gap-2">
              {sel.role === "listener"
                ? sel.hand_raised ? <button className="btn-primary" onClick={() => { setRole(sel.user_id, "speaker"); setSel(null); }}>Accept, let them speak</button>
                  : sel.invited_up ? <p className="muted text-center">Invited to speak. Waiting for them…</p>
                  : <button className="btn-primary" onClick={() => { inviteUp(sel.user_id); setSel(null); }}>Invite up to speak</button>
                : sel.role !== "host" && <button className="btn-ghost" onClick={() => { setRole(sel.user_id, "listener"); setSel(null); }}>Move down to listeners</button>}
              {mine?.role === "host" && sel.role === "speaker" && <button className="btn-ghost" onClick={() => { setRole(sel.user_id, "moderator"); setSel(null); }}>Make moderator</button>}
              <button className="btn-ghost" onClick={() => router.push(`/u/${sel.profiles.username}`)}>View profile</button>
              <button className="py-2 text-sm font-semibold text-muted" onClick={() => setSel(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const TONE = { danger: "bg-accent text-onaccent", brand: "bg-brand text-onbrand", peach: "bg-ink text-brand", soft: "bg-cream text-ink border-[1.5px] border-mist" };
function Dock({ children, label, onClick, big, badge = 0, tone = "soft", haptic = "tick" }: { children: React.ReactNode; label: string; onClick: () => void; big?: boolean; badge?: number; tone?: keyof typeof TONE; haptic?: Haptic }) {
  const look = TONE[tone];
  return (
    <div className="flex w-[56px] flex-col items-center gap-1.5 min-[360px]:w-[60px] sm:w-[74px]">
      <button data-haptic={haptic} aria-label={badge ? `${label}, ${badge} new` : label} onClick={onClick} className={`tap relative grid place-items-center rounded-full ${big ? "-mt-2.5 h-16 w-16 min-[360px]:h-[74px] min-[360px]:w-[74px]" : "h-12 w-12 min-[360px]:h-[54px] min-[360px]:w-[54px]"} ${look}`}>
        {children}
        {badge > 0 && <span key={badge} className="pop absolute -right-0.5 -top-0.5 grid h-5 min-w-5 place-items-center rounded-full bg-accent px-1 text-[0.75rem] font-bold text-onaccent ring-2 ring-surface" aria-hidden>{badge > 9 ? "9+" : badge}</span>}
      </button>
      <span className="text-center text-xs font-bold leading-tight text-ink">{label}</span>
    </div>
  );
}
