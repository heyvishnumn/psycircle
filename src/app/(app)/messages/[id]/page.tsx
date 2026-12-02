"use client";
import Link from "next/link";
import { Fragment, use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { guidelinesError } from "@/lib/guidelines";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { GroupInfo, type GroupConv, type GroupMember } from "@/components/GroupInfo";
import { Ticks, tickState, type Receipt } from "@/components/Ticks";
import { usePresence, lastSeenText, OnlineDot, isOnline } from "@/lib/presence";
import { clockTime, dayLabel, sameDay, EMOJI, STARTERS_DIRECT, STARTERS_GROUP } from "@/lib/chat";
import { displayName, type Profile } from "@/lib/types";

type Msg = { id: string; body: string; sender: string; created_at: string };
type Pin = { message_id: string; pinned_at: string; messages: { body: string; sender: string } | null };
type Member = GroupMember & { last_read_at?: string };

const GROUP_GAP = 5 * 60 * 1000; // messages from one person within 5 minutes sit together

export default function Chat({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [senders, setSenders] = useState<Record<string, Profile>>({});
  const [conv, setConv] = useState<GroupConv | null>(null);
  const [circleId, setCircleId] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [pins, setPins] = useState<Pin[]>([]);
  const [pinAt, setPinAt] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [info, setInfo] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const [emoji, setEmoji] = useState(false);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [, tick] = useState(0);
  const [away, setAway] = useState(false); // scrolled up, away from the newest message
  const [missed, setMissed] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const typingCh = useRef<RealtimeChannel | null>(null);
  const lastTypingSent = useRef(0);
  const readBefore = useRef<string | null>(null); // my read time when I opened the chat, for the "unread" divider

  const markRead = useCallback(async () => {
    const { error } = await sb().rpc("mark_chat_read", { conv: id });
    if (error) await sb().from("conversation_members").update({ last_read_at: new Date().toISOString() }).match({ conversation_id: id, user_id: me!.id });
  }, [id, me]);
  const loadReceipts = useCallback(async () => {
    const { data, error } = await sb().rpc("chat_receipts", { conv: id });
    setReceipt(error || !data?.[0] ? null : (data[0] as Receipt));
  }, [id]);
  const loadPins = useCallback(async () => {
    const { data, error } = await sb().from("pinned_messages").select("message_id,pinned_at,messages(body,sender)").eq("conversation_id", id).order("pinned_at", { ascending: false });
    if (!error) setPins((data || []) as unknown as Pin[]);
  }, [id]);
  const loadConv = useCallback(async () => {
    const { data: c } = await sb().from("conversations").select("*,conversation_members(user_id,is_admin,last_read_at,profiles(*))").eq("id", id).single();
    if (!c) { router.replace("/messages"); return; }
    setConv(c as GroupConv);
    setMembers(c.conversation_members as Member[]);
    if (readBefore.current === null) readBefore.current = (c.conversation_members as Member[]).find((m) => m.user_id === me!.id)?.last_read_at || "";
  }, [id, router, me]);

  useEffect(() => {
    readBefore.current = null; setMsgs(null); setPins([]); setReceipt(null); setTyping({}); setPicked(null); setInfo(false);
    (async () => {
      await loadConv();
      const { data } = await sb().from("messages").select("*").eq("conversation_id", id).order("created_at").limit(500);
      setMsgs(data || []);
      await markRead();
      loadReceipts(); loadPins();
      const { data: circle } = await sb().from("circles").select("id").eq("conversation_id", id).maybeSingle();
      setCircleId(circle?.id || null);
    })();
    const ch = sb().channel("conv-" + id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${id}` }, (p: { new: Msg }) => {
        setMsgs((m) => (!m || m.some((x) => x.id === p.new.id) ? m : [...m, p.new]));
        setTyping((t) => { const n = { ...t }; delete n[p.new.sender]; return n; });
        markRead();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversation_members", filter: `conversation_id=eq.${id}` }, () => loadReceipts())
      .subscribe();
    // "… is typing": sent over the realtime channel only, never stored.
    const tch = sb().channel("typing-" + id, { config: { broadcast: { self: false } } })
      .on("broadcast", { event: "typing" }, ({ payload }: { payload: { user: string; on: boolean } }) => {
        setTyping((t) => { const n = { ...t }; if (payload.on) n[payload.user] = Date.now(); else delete n[payload.user]; return n; });
      })
      .subscribe();
    typingCh.current = tch;
    return () => { sb().removeChannel(ch); sb().removeChannel(tch); typingCh.current = null; };
  }, [id, loadConv, markRead, loadReceipts, loadPins]);

  // Fallback: pick up new messages, ticks and pins every 5s in case live updates are delayed. Also expires "typing".
  useEffect(() => {
    const t = setInterval(async () => {
      const { data } = await sb().from("messages").select("*").eq("conversation_id", id).order("created_at").limit(500);
      if (data) setMsgs((m) => (!m || data.length !== m.length ? data : m));
      loadReceipts(); loadPins();
    }, 5000);
    const t2 = setInterval(() => tick((n) => n + 1), 1500);
    return () => { clearInterval(t); clearInterval(t2); };
  }, [id, loadReceipts, loadPins]);

  // Keep the newest message in view, unless you've scrolled up to read older ones.
  const count = msgs?.length || 0;
  const first = useRef(true);
  useEffect(() => { first.current = true; }, [id]);
  useEffect(() => {
    const l = list.current; if (!l || !count) return;
    if (first.current) { l.scrollTo({ top: l.scrollHeight }); first.current = false; return; }
    const last = msgs![count - 1];
    if (!away || last.sender === me!.id) l.scrollTo({ top: l.scrollHeight, behavior: "smooth" }); else setMissed((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);
  useEffect(() => { const l = list.current; if (l && !away) l.scrollTo({ top: l.scrollHeight }); }, [pins.length, away]);
  const onScroll = () => {
    const l = list.current; if (!l) return;
    const far = l.scrollHeight - l.scrollTop - l.clientHeight > 240;
    setAway(far); if (!far) setMissed(0);
  };
  // Someone started typing: show the dots if you're already at the bottom.
  const typingNow = Object.keys(typing).length;
  useEffect(() => { const l = list.current; if (l && typingNow && !away) l.scrollTo({ top: l.scrollHeight, behavior: "smooth" }); }, [typingNow, away]);
  const toBottom = () => { list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" }); setMissed(0); };

  // When the member list is hidden we still need names and photos for the people who write.
  useEffect(() => {
    if (!msgs) return;
    const known = new Set([...members.map((m) => m.user_id), ...Object.keys(senders)]);
    const missing = [...new Set(msgs.map((m) => m.sender))].filter((s) => !known.has(s));
    if (missing.length) sb().from("profiles").select("*").in("id", missing).then(({ data }: { data: Profile[] | null }) => {
      if (data) setSenders((s) => ({ ...s, ...Object.fromEntries(data.map((p) => [p.id, p])) }));
    });
  }, [msgs, members, senders]);

  // Grow the message box with its text, up to about five lines.
  useEffect(() => { const b = box.current; if (b) { b.style.height = "auto"; b.style.height = Math.min(b.scrollHeight, 132) + "px"; } }, [text]);

  const people = members.map((m) => m.profiles);
  const byId = (uid: string) => people.find((m) => m.id === uid) || senders[uid];
  const others = people.filter((m) => m.id !== me!.id);
  const seen = usePresence(conv && !conv.is_group ? others.map((o) => o.id) : []);
  const isGroup = !!conv?.is_group;
  const title = isGroup ? conv!.title : others[0] ? displayName(others[0]) : "Chat";
  const iAmAdmin = members.some((m) => m.user_id === me!.id && m.is_admin);
  const total = receipt ? receipt.others + 1 : null;
  const listShown = conv?.members_visible !== false || iAmAdmin;
  const pinned = new Set(pins.map((p) => p.message_id));
  const pin = pins[Math.min(pinAt, pins.length - 1)];
  const typers = Object.entries(typing).filter(([, t]) => Date.now() - t < 4500).map(([u]) => u);
  const typingText = typers.length === 0 ? "" : isGroup
    ? `${typers.map((u) => byId(u)?.full_name.split(" ")[0] || "Someone").slice(0, 2).join(" and ")}${typers.length > 2 ? " and others" : ""} ${typers.length > 1 ? "are" : "is"} typing…`
    : "typing…";
  const status = !isGroup && others[0] ? lastSeenText(seen[others[0].id]) : "";
  const unreadFrom = msgs && readBefore.current ? msgs.find((m) => m.sender !== me!.id && m.created_at > readBefore.current!)?.id : undefined;

  const jumpTo = (mid: string) => {
    const el = document.getElementById("m-" + mid);
    const l = list.current;
    if (el && l) { l.scrollTo({ top: el.offsetTop - l.clientHeight / 2 + el.clientHeight / 2, behavior: "smooth" }); setFlash(mid); setTimeout(() => setFlash((f) => (f === mid ? null : f)), 1600); }
  };
  const togglePin = async (mid: string, on: boolean) => {
    setPicked(null); setErr("");
    const { error } = await sb().rpc("pin_message", { msg: mid, pin: on });
    if (error) setErr(error.message.includes("function") ? "Pinning isn't switched on yet. Please try again later." : error.message);
    else { setPinAt(0); loadPins(); }
  };
  const leave = async () => {
    if (!confirm("Leave this group?")) return;
    await sb().from("conversation_members").delete().match({ conversation_id: id, user_id: me!.id }); router.replace("/messages");
  };
  const sayTyping = (on: boolean) => {
    const now = Date.now();
    if (on && now - lastTypingSent.current < 2500) return;
    lastTypingSent.current = on ? now : 0;
    typingCh.current?.send({ type: "broadcast", event: "typing", payload: { user: me!.id, on } });
  };
  const send = async (raw: string) => {
    const b = raw.trim(); if (!b) return;
    setText(""); setErr(""); setEmoji(false); sayTyping(false);
    const { data, error } = await sb().from("messages").insert({ conversation_id: id, sender: me!.id, body: b }).select().single();
    if (error) { setErr(guidelinesError(error) || "Couldn't send. You can only message current connections."); setText(b); }
    else { setMsgs((m) => (!m || m.some((x) => x.id === data.id) ? m : [...m, data])); loadReceipts(); }
  };
  const addEmoji = (e: string) => {
    const b = box.current; const s = b?.selectionStart ?? text.length, en = b?.selectionEnd ?? text.length;
    setText(text.slice(0, s) + e + text.slice(en));
    requestAnimationFrame(() => { b?.focus(); b?.setSelectionRange(s + e.length, s + e.length); });
  };

  return (
    <div className="-mx-4 -mt-3 flex h-[calc(100dvh-134px-env(safe-area-inset-bottom)-env(safe-area-inset-top))] flex-col overflow-hidden sm:-mx-5 md:mx-0 md:mt-0 md:h-full md:rounded-3xl md:border md:border-mist">
      {/* Header */}
      <div className="relative z-10 flex items-center gap-3 border-b border-mist bg-cream/95 px-3 py-2.5 backdrop-blur">
        <Link href="/messages" className="tap grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-surface md:hidden" aria-label="Back"><Icon name="back" /></Link>
        {isGroup ? (
          <button className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl text-left" onClick={() => setInfo(true)} aria-label="Group info">
            <div className="grid h-11 w-11 shrink-0 place-items-center rounded-[16px] bg-c2 text-lg font-extrabold text-ink">{(conv!.title || "G")[0].toUpperCase()}</div>
            <div className="min-w-0">
              <div className="truncate text-[16px] font-extrabold">{title}</div>
              {typingText ? <div className="truncate text-xs font-semibold text-brandink">{typingText}</div>
                : <div className="truncate text-xs text-ink/50">{listShown ? people.map((m) => (m.id === me!.id ? "You" : m.full_name.split(" ")[0])).join(", ") : `${total ?? "Group"} members · tap for group info`}</div>}
            </div>
          </button>
        ) : others[0] ? (
          <Link href={`/u/${others[0].username}`} className="flex min-w-0 flex-1 items-center gap-3">
            <span className="relative shrink-0"><Avatar p={others[0]} size={44} /><OnlineDot last={seen[others[0].id]} size={12} /></span>
            <div className="min-w-0">
              <div className="truncate text-[16px] font-extrabold">{title}</div>
              {typingText ? <div className="text-xs font-semibold text-brandink">{typingText}</div>
                : status ? <div className={`truncate text-xs ${isOnline(seen[others[0].id]) ? "font-semibold text-ok" : "text-ink/50"}`}>{status}</div>
                : others[0].headline ? <div className="truncate text-xs text-ink/50">{others[0].headline}</div> : null}
            </div>
          </Link>
        ) : <div className="flex-1 font-bold">{title}</div>}
        {isGroup && <button className="tap grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-muted hover:bg-surface" aria-label="Group info" onClick={() => setInfo(true)}><Icon name="info" /></button>}
        {!isGroup && others[0] && <Link href={`/u/${others[0].username}`} className="tap grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-muted hover:bg-surface" aria-label="View profile"><Icon name="user" /></Link>}
      </div>

      {pin && (
        <button className="relative z-10 flex items-center gap-3 border-b border-mist bg-surface/90 px-4 py-2 text-left backdrop-blur" onClick={() => { jumpTo(pin.message_id); if (pins.length > 1) setPinAt((i) => (i + 1) % pins.length); }} aria-label="Go to pinned message">
          <span className="flex shrink-0 flex-col gap-0.5" aria-hidden>{pins.map((p) => <span key={p.message_id} className={`w-[3px] rounded-full ${pins.length === 1 ? "h-7" : pins.length === 2 ? "h-3.5" : "h-2"} ${p === pin ? "bg-brandink" : "bg-mist"}`} />)}</span>
          <Icon name="pushpin" size={16} className="text-brandink" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-brandink">Pinned message{pins.length > 1 ? ` ${pins.indexOf(pin) + 1} of ${pins.length}` : ""}</div>
            <div className="truncate text-sm text-ink">{pin.messages?.body || "Message"}</div>
          </div>
        </button>
      )}

      {/* Messages */}
      <div className="chat-wall relative min-h-0 flex-1">
        <div ref={list} onScroll={onScroll} className="absolute inset-0 overflow-y-auto px-3 pb-3 pt-2 sm:px-4" onClick={(e) => { if (e.target === e.currentTarget) { setPicked(null); setEmoji(false); } }}>
          {msgs === null && <div className="space-y-3 pt-6">{[60, 40, 70].map((w, i) => <div key={i} className={`h-12 animate-pulse rounded-[20px] bg-surface/70 ${i % 2 ? "ml-auto" : ""}`} style={{ width: `${w}%` }} />)}</div>}
          {msgs?.length === 0 && (
            <div className="pop mx-auto mt-8 max-w-sm rounded-[26px] bg-surface/95 px-6 py-7 text-center shadow-card">
              {isGroup ? <div className="mx-auto grid h-16 w-16 place-items-center rounded-[22px] bg-c2 text-2xl font-extrabold">{(conv!.title || "G")[0]}</div>
                : others[0] && <div className="flex justify-center"><Avatar p={others[0]} size={64} /></div>}
              <h3 className="mt-3 font-display text-xl font-extrabold">{isGroup ? `Welcome to ${title}` : `Say hello to ${others[0]?.full_name.split(" ")[0] || "your connection"}`}</h3>
              <p className="mt-1 text-sm text-muted">{isGroup ? "Kick things off. Please keep client details out of chats." : "Start the conversation with a friendly note."}</p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                {(isGroup ? STARTERS_GROUP : STARTERS_DIRECT).map((s) => <button key={s} className="rounded-full border-[1.5px] border-mist bg-surface px-3.5 py-1.5 text-sm font-bold hover:border-brandink" onClick={() => send(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {msgs?.map((m, i) => {
            const prev = msgs[i - 1], next = msgs[i + 1];
            const newDay = !prev || !sameDay(prev.created_at, m.created_at);
            const startsGroup = newDay || prev.sender !== m.sender || Date.parse(m.created_at) - Date.parse(prev.created_at) > GROUP_GAP || m.id === unreadFrom;
            const endsGroup = !next || next.sender !== m.sender || !sameDay(m.created_at, next.created_at) || Date.parse(next.created_at) - Date.parse(m.created_at) > GROUP_GAP || next.id === unreadFrom;
            const mine = m.sender === me!.id; const who = byId(m.sender); const isPinned = pinned.has(m.id); const open = picked === m.id;
            const shape = mine
              ? `rounded-[20px] ${startsGroup ? "" : "rounded-tr-[6px]"} ${endsGroup ? "tail-out rounded-br-[4px]" : "rounded-br-[6px]"} bg-brand text-onbrand`
              : `rounded-[20px] ${startsGroup ? "" : "rounded-tl-[6px]"} ${endsGroup ? "tail-in rounded-bl-[4px]" : "rounded-bl-[6px]"} bg-surface text-ink shadow-[0_1px_1px_rgb(15_61_46/0.06)]`;
            return (
              <Fragment key={m.id}>
                {newDay && <div className="my-3 flex justify-center"><span className="rounded-full bg-surface px-3 py-1 text-xs font-bold text-muted shadow-card backdrop-blur">{dayLabel(m.created_at)}</span></div>}
                {m.id === unreadFrom && <div className="my-3 flex items-center gap-3 text-xs font-bold text-accentink"><span className="h-px flex-1 bg-accent/40" />Unread messages<span className="h-px flex-1 bg-accent/40" /></div>}
                <div id={"m-" + m.id} className={`slidein flex flex-col ${mine ? "items-end" : "items-start"} ${startsGroup ? "mt-2.5" : "mt-0.5"}`}>
                  <div className={`flex w-full items-end gap-2 ${mine ? "justify-end" : ""}`}>
                    {!mine && isGroup && (endsGroup && who ? <Avatar p={who} size={28} /> : <span className="w-7 shrink-0" />)}
                    <button type="button" onClick={() => setPicked(open ? null : m.id)} aria-expanded={open}
                      className={`relative max-w-[78%] px-3.5 pb-1.5 pt-2 text-left text-[15.5px] leading-snug transition md:max-w-[65%] ${shape} ${open || flash === m.id ? "ring-4 ring-accent/40" : ""}`}>
                      {!mine && isGroup && startsGroup && <span className="mb-0.5 block text-[13px] font-extrabold text-brandink">{who ? displayName(who) : "Member"}</span>}
                      <span className="whitespace-pre-wrap break-words">{m.body}</span>
                      <span className={`float-right ml-2.5 mt-1.5 inline-flex translate-y-0.5 items-center gap-1 text-[11px] ${mine ? "text-onbrand/60" : "text-ink/40"}`}>
                        {isPinned && <Icon name="pushpin" size={11} className="opacity-80" />}
                        {clockTime(m.created_at)}
                        {mine && <Ticks state={tickState(m.created_at, receipt)} group={isGroup} tone="text-onbrand" />}
                      </span>
                    </button>
                  </div>
                  {open && (
                    <div className={`pop mt-1 flex gap-1 ${!mine && isGroup ? "ml-9" : ""}`}>
                      <button className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-bold shadow-card" onClick={() => togglePin(m.id, !isPinned)}><Icon name="pushpin" size={15} />{isPinned ? "Unpin" : "Pin"}</button>
                      <button className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-bold shadow-card" onClick={() => { navigator.clipboard?.writeText(m.body); setPicked(null); }}><Icon name="copy" size={15} />Copy</button>
                    </div>
                  )}
                </div>
              </Fragment>
            );
          })}
          {typers.length > 0 && (
            <div className="slidein mt-2.5 flex items-end gap-2">
              {isGroup && byId(typers[0]) && <Avatar p={byId(typers[0])!} size={28} />}
              <div className="tail-in relative flex items-center gap-1 rounded-[20px] rounded-bl-[4px] bg-surface px-4 py-3 shadow-[0_1px_1px_rgb(15_61_46/0.06)]" aria-label={typingText}>
                <span className="typing-dot" /><span className="typing-dot" /><span className="typing-dot" />
              </div>
            </div>
          )}
        </div>
        {away && (
          <button onClick={toBottom} className="pop absolute bottom-3 right-3 grid h-11 w-11 place-items-center rounded-full bg-surface text-ink shadow-pop" aria-label="Go to newest message">
            <Icon name="back" className="-rotate-90" />
            {missed > 0 && <span className="absolute -top-1.5 -right-1 grid h-5 min-w-5 place-items-center rounded-full bg-brand px-1 text-[11px] font-extrabold text-onbrand">{missed}</span>}
          </button>
        )}
      </div>

      {err && <p className="border-t border-mist bg-cream px-4 py-2 text-sm text-danger">{err}</p>}

      {/* Composer */}
      <div className="relative border-t border-mist bg-cream/95 px-2 pb-2 pt-2 backdrop-blur">
        {emoji && (
          <>
            <div className="fixed inset-0 z-20" onClick={() => setEmoji(false)} />
            <div className="pop absolute bottom-full left-2 z-30 mb-2 grid w-[min(330px,calc(100%-16px))] grid-cols-7 gap-0.5 rounded-3xl border border-mist bg-surface p-2.5 shadow-pop" role="dialog" aria-label="Emoji">
              {EMOJI.map((e) => <button key={e} type="button" className="grid h-10 place-items-center rounded-xl text-[22px] transition hover:bg-soft active:scale-90" onClick={() => addEmoji(e)}>{e}</button>)}
            </div>
          </>
        )}
        <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <div className="flex min-w-0 flex-1 items-end rounded-[26px] border-[1.5px] border-mist bg-surface shadow-card focus-within:border-brandink">
            <button type="button" className={`tap grid h-11 w-11 shrink-0 place-items-center rounded-full ${emoji ? "text-brandink" : "text-muted"} hover:text-ink`} aria-label="Emoji" aria-expanded={emoji} onClick={() => setEmoji(!emoji)}>
              <SmileIcon />
            </button>
            <textarea ref={box} rows={1} className="max-h-[132px] min-w-0 flex-1 resize-none bg-transparent py-2.5 pr-3 text-base leading-snug text-ink outline-none placeholder:text-muted" placeholder={isGroup ? "Message the group…" : "Write a message…"} value={text}
              onChange={(e) => { setText(e.target.value); sayTyping(!!e.target.value); }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !window.matchMedia("(pointer: coarse)").matches) { e.preventDefault(); send(text); } }} />
          </div>
          <button data-haptic="send" className={`tap grid h-12 w-12 shrink-0 place-items-center rounded-full transition ${text.trim() ? "bg-brand text-onbrand shadow-pop" : "bg-soft text-muted"}`} disabled={!text.trim()} aria-label="Send"><Icon name="send" size={20} /></button>
        </form>
      </div>

      {info && isGroup && (
        <GroupInfo conv={conv!} members={members} meId={me!.id} total={total} circleId={circleId}
          onClose={() => setInfo(false)} onChanged={() => { loadConv(); loadReceipts(); }} onLeave={leave} />
      )}
    </div>
  );
}

function SmileIcon() {
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <circle cx="12" cy="12" r="9.5" /><path d="M8 14.5c1 1.4 2.4 2 4 2s3-.6 4-2" /><path d="M9 9.5h.01M15 9.5h.01" strokeWidth={2.6} />
    </svg>
  );
}
