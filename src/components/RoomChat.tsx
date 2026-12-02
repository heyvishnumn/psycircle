"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { ReportDialog } from "@/components/ReportDialog";
import { useRoomSession, type RoomMsg } from "@/components/RoomSession";
import { displayName, timeAgo } from "@/lib/types";

const firstName = (m: RoomMsg) => (m.profiles?.full_name || "Member").replace(/^Dr\.? /, "").split(" ")[0];

/** The last couple of chat messages, shown just above the room controls on wider screens. Tap to open the full chat.
 *  Phones skip it to keep Mute and Leave on screen: there the Chat button (with its unread count) opens the chat. */
export function RoomChatLine() {
  const S = useRoomSession();
  const last = S.chat.slice(-2);
  return (
    <button onClick={() => S.setChatOpen(true)} className="mx-4 mt-6 hidden w-[calc(100%-2rem)] rounded-2xl border-[1.5px] border-mist bg-cream px-3.5 py-2.5 text-left transition hover:bg-soft md:block" aria-label="Open room chat">
      {last.length === 0 ? (
        <span className="flex items-center gap-2 text-sm text-muted"><Icon name="chat" size={16} /> Say something to the room…</span>
      ) : (
        <span className="block space-y-1">
          {last.map((m) => (
            <span key={m.id} className="slidein flex items-baseline gap-1.5 text-sm">
              <b className="shrink-0 font-semibold text-brandink">{firstName(m)}</b>
              <span className="min-w-0 truncate text-ink/85">{m.body}</span>
            </span>
          ))}
          {S.chatUnread > 0 && <span className="block pt-0.5 text-[0.75rem] font-bold text-accentink">{S.chatUnread} new · tap to open chat</span>}
        </span>
      )}
    </button>
  );
}

/** Full in-room chat: a bottom sheet on phones, a side panel on wider screens. */
export function RoomChatSheet() {
  const S = useRoomSession();
  const { me } = useAuth();
  const router = useRouter();
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [menu, setMenu] = useState<RoomMsg | null>(null);
  const [report, setReport] = useState<RoomMsg | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const close = () => { setMenu(null); S.setChatOpen(false); };

  useEffect(() => { if (S.chatOpen) end.current?.scrollIntoView({ block: "end" }); }, [S.chatOpen, S.chat.length]);
  useEffect(() => {
    if (!S.chatOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [S.chatOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!S.chatOpen && !report) return null;
  const canRemove = (m: RoomMsg) => m.sender === me!.id || S.isMod || me!.is_admin;

  return (
    <>
      {S.chatOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 backdrop-blur-[2px] md:items-stretch md:justify-end" onClick={close}>
          <div role="dialog" aria-label="Room chat" onClick={(e) => { e.stopPropagation(); setMenu(null); }}
            className="slidein flex h-[78dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-mist bg-cream shadow-pop md:h-full md:max-w-sm md:rounded-none md:rounded-l-3xl">
            <div className="flex items-center gap-3 border-b border-mist px-4 py-3">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-brand text-onbrand"><Icon name="chat" size={18} /></span>
              <div className="min-w-0 flex-1">
                <div className="font-bold">Room chat</div>
                <div className="text-[0.8125rem] text-muted">{S.room?.is_private ? "Only people in this private room can see this." : "Everyone in the room can see this."} Cleared when the room ends.</div>
              </div>
              <button className="grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-surface" aria-label="Close chat" onClick={close}><Icon name="x" size={18} /></button>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4">
              {S.chat.length === 0 && (
                <div className="py-10 text-center">
                  <div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-soft text-brandink"><Icon name="chat" size={26} /></div>
                  <p className="muted mt-2">No messages yet. Share a link, a question or a thank-you.</p>
                </div>
              )}
              {S.chat.map((m) => {
                const mine = m.sender === me!.id;
                return (
                  <div key={m.id} className={`slidein relative flex gap-2 ${mine ? "flex-row-reverse" : ""}`}>
                    {!mine && m.profiles && <Avatar p={m.profiles} size={28} />}
                    <button className={`max-w-[80%] px-3.5 py-2 text-left text-base leading-snug ${mine ? "rounded-[22px] rounded-br-lg bg-brand text-onbrand" : "rounded-[22px] rounded-bl-lg bg-surface text-ink"}`}
                      onClick={(e) => { e.stopPropagation(); setMenu(menu?.id === m.id ? null : m); }} aria-label={`Message from ${mine ? "you" : firstName(m)}. Tap for options`}>
                      {!mine && <span className="block text-xs font-bold text-brandink">{m.profiles ? displayName(m.profiles) : "Member"}</span>}
                      <span className="block whitespace-pre-wrap break-words">{m.body}</span>
                      <span className={`mt-0.5 block text-right text-[0.75rem] ${mine ? "text-onbrand/80" : "text-muted"}`}>{timeAgo(m.created_at)}</span>
                    </button>
                    {menu?.id === m.id && (
                      <div className={`slidein absolute top-full z-10 mt-1 flex gap-1 rounded-2xl border border-mist bg-surface p-1 shadow-pop ${mine ? "right-0" : "left-9"}`} onClick={(e) => e.stopPropagation()}>
                        {!mine && m.profiles && <button className="rounded-xl px-3 py-1.5 text-xs font-semibold hover:bg-soft" onClick={() => { close(); router.push(`/u/${m.profiles!.username}`); }}>View profile</button>}
                        {!mine && <button className="rounded-xl px-3 py-1.5 text-xs font-semibold text-danger hover:bg-soft" onClick={() => { setReport(m); setMenu(null); }}>Report</button>}
                        {canRemove(m) && <button className="rounded-xl px-3 py-1.5 text-xs font-semibold hover:bg-soft" onClick={() => { S.deleteChat(m.id); setMenu(null); }}>{mine ? "Delete" : "Remove"}</button>}
                      </div>
                    )}
                  </div>
                );
              })}
              <div ref={end} className="h-6" />
            </div>

            {err && <p className="px-4 pb-1 text-sm text-danger">{err}</p>}
            {S.room?.live ? (
              <form className="flex items-center gap-2 border-t border-mist bg-nav px-3 pb-[calc(0.625rem+env(safe-area-inset-bottom))] pt-2.5 md:pb-2.5" onSubmit={async (e) => {
                e.preventDefault(); const b = text.trim(); if (!b) return;
                setText(""); setErr("");
                const sent = await S.sendChat(b);
                if (sent !== true) { setErr(typeof sent === "string" ? sent : "Couldn't send. Check your connection and try again."); setText(b); }
                input.current?.focus();
              }}>
                <input ref={input} maxLength={500} className="min-w-0 flex-1 rounded-full border-[1.5px] border-mist bg-surface px-4 py-2.5 text-base text-ink outline-none placeholder:text-muted focus:border-brandink" placeholder="Message the room…" value={text} onChange={(e) => setText(e.target.value)} aria-label="Message the room" />
                <button data-haptic="send" className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-onbrand disabled:opacity-40" disabled={!text.trim()} aria-label="Send"><Icon name="send" size={18} /></button>
              </form>
            ) : <p className="border-t border-mist px-4 py-3 text-center text-sm text-muted">This room has ended.</p>}
          </div>
        </div>
      )}
      {report && <ReportDialog userId={report.sender} initialText={`In the voice room "${S.room?.title || ""}" chat they wrote: "${report.body}"`} onClose={() => setReport(null)} />}
    </>
  );
}
