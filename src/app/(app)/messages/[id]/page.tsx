"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { guidelinesError } from "@/lib/guidelines";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon } from "@/components/Icon";
import { GroupInfo, type GroupConv, type GroupMember } from "@/components/GroupInfo";
import { Ticks, tickState, type Receipt } from "@/components/Ticks";
import { usePresence, lastSeenText, OnlineDot } from "@/lib/presence";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Msg = { id: string; body: string; sender: string; created_at: string };
type Pin = { message_id: string; pinned_at: string; messages: { body: string; sender: string } | null };

export default function Chat({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [members, setMembers] = useState<GroupMember[]>([]);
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
  const list = useRef<HTMLDivElement>(null);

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
    const { data: c } = await sb().from("conversations").select("*,conversation_members(user_id,is_admin,profiles(*))").eq("id", id).single();
    if (!c) { router.replace("/messages"); return; }
    setConv(c as GroupConv);
    setMembers(c.conversation_members as GroupMember[]);
  }, [id, router]);

  useEffect(() => {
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
        setMsgs((m) => (m.some((x) => x.id === p.new.id) ? m : [...m, p.new]));
        markRead();
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversation_members", filter: `conversation_id=eq.${id}` }, () => loadReceipts())
      .subscribe();
    return () => { sb().removeChannel(ch); };
  }, [id, loadConv, markRead, loadReceipts, loadPins]);

  // Fallback: pick up new messages, ticks and pins every 5s in case live updates are delayed.
  useEffect(() => {
    const t = setInterval(async () => {
      const { data } = await sb().from("messages").select("*").eq("conversation_id", id).order("created_at").limit(500);
      if (data) setMsgs((m) => (data.length !== m.length ? data : m));
      loadReceipts(); loadPins();
    }, 5000);
    return () => clearInterval(t);
  }, [id, loadReceipts, loadPins]);

  // Scroll only the message list (scrollIntoView would also scroll the whole page on desktop).
  const scrolled = useRef(false);
  useEffect(() => {
    const l = list.current; if (!l || !msgs.length) return;
    l.scrollTo({ top: l.scrollHeight, behavior: scrolled.current ? "smooth" : "auto" }); scrolled.current = true;
  }, [msgs.length]);
  // The pinned bar appears after the messages, making the list shorter: keep the newest message in view.
  useEffect(() => { const l = list.current; if (l && l.scrollHeight - l.scrollTop - l.clientHeight < 160) l.scrollTo({ top: l.scrollHeight }); }, [pins.length]);

  // When the member list is hidden we still need names and photos for the people who write.
  useEffect(() => {
    const known = new Set([...members.map((m) => m.user_id), ...Object.keys(senders)]);
    const missing = [...new Set(msgs.map((m) => m.sender))].filter((s) => !known.has(s));
    if (missing.length) sb().from("profiles").select("*").in("id", missing).then(({ data }: { data: Profile[] | null }) => {
      if (data) setSenders((s) => ({ ...s, ...Object.fromEntries(data.map((p) => [p.id, p])) }));
    });
  }, [msgs, members, senders]);

  const people = members.map((m) => m.profiles);
  const byId = (uid: string) => people.find((m) => m.id === uid) || senders[uid];
  const others = people.filter((m) => m.id !== me!.id);
  const seen = usePresence(conv && !conv.is_group ? others.map((o) => o.id) : []);
  const title = conv?.is_group ? conv.title : others[0] ? displayName(others[0]) : "Chat";
  const iAmAdmin = members.some((m) => m.user_id === me!.id && m.is_admin);
  const total = receipt ? receipt.others + 1 : null;
  const listShown = conv?.members_visible !== false || iAmAdmin;
  const pinned = new Set(pins.map((p) => p.message_id));
  const pin = pins[Math.min(pinAt, pins.length - 1)];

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

  return (
    <div className="-mx-4 -mt-3 flex h-[calc(100dvh-134px-env(safe-area-inset-bottom)-env(safe-area-inset-top))] flex-col overflow-hidden sm:-mx-5 md:mx-0 md:mt-0 md:h-[calc(100dvh-56px)] md:rounded-3xl md:border md:border-mist">
      <div className="flex items-center gap-3 border-b border-mist px-3 py-2.5">
        <Link href="/messages" className="tap grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-surface" aria-label="Back"><Icon name="back" /></Link>
        {conv?.is_group ? (
          <button className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl text-left" onClick={() => setInfo(true)} aria-label="Group info">
            <div className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-c2 font-bold text-ink">{(conv.title || "G")[0]}</div>
            <div className="min-w-0">
              <div className="truncate font-bold">{title}</div>
              <div className="truncate text-xs text-ink/50">{listShown ? people.map((m) => (m.id === me!.id ? "You" : m.full_name.split(" ")[0])).join(", ") : `${total ?? "Group"} members · tap for group info`}</div>
            </div>
          </button>
        ) : (
          <>
            {others[0] && <span className="relative"><Avatar p={others[0]} size={40} /><OnlineDot last={seen[others[0].id]} size={11} /></span>}
            <div className="min-w-0 flex-1">
              {others[0] ? <Link href={`/u/${others[0].username}`} className="font-bold hover:underline">{title}</Link> : <div className="font-bold">{title}</div>}
              {others[0] && seen[others[0].id] && <div className={`text-xs ${lastSeenText(seen[others[0].id]) === "Online" ? "font-semibold text-ok" : "text-ink/50"}`}>{lastSeenText(seen[others[0].id])}</div>}
            </div>
          </>
        )}
        {conv?.is_group && <button className="tap grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-muted hover:bg-surface" aria-label="Group info" onClick={() => setInfo(true)}><Icon name="info" /></button>}
      </div>

      {pin && (
        <button className="flex items-center gap-3 border-b border-mist bg-surface/80 px-4 py-2 text-left backdrop-blur" onClick={() => { jumpTo(pin.message_id); if (pins.length > 1) setPinAt((i) => (i + 1) % pins.length); }} aria-label="Go to pinned message">
          <span className="flex shrink-0 flex-col gap-0.5" aria-hidden>{pins.map((p) => <span key={p.message_id} className={`w-[3px] rounded-full ${pins.length === 1 ? "h-7" : pins.length === 2 ? "h-3.5" : "h-2"} ${p === pin ? "bg-brandink" : "bg-mist"}`} />)}</span>
          <Icon name="pushpin" size={16} className="text-brandink" />
          <div className="min-w-0 flex-1">
            <div className="text-xs font-bold text-brandink">Pinned message{pins.length > 1 ? ` ${pins.indexOf(pin) + 1} of ${pins.length}` : ""}</div>
            <div className="truncate text-sm text-ink">{pin.messages?.body || "Message"}</div>
          </div>
        </button>
      )}

      <div ref={list} className="relative flex-1 space-y-2 overflow-y-auto px-4 py-4" onClick={(e) => { if (e.target === e.currentTarget) setPicked(null); }}>
        {msgs.length === 0 && <div className="py-10 text-center"><div className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-soft text-brandink"><Icon name="chat" size={26} /></div><p className="muted mt-1">Say hello</p></div>}
        {msgs.map((m) => {
          const mine = m.sender === me!.id; const who = byId(m.sender); const isPinned = pinned.has(m.id); const open = picked === m.id;
          return (
            <div key={m.id} id={"m-" + m.id} className={`slidein flex flex-col ${mine ? "items-end" : "items-start"}`}>
              <div className={`flex max-w-full gap-2 ${mine ? "justify-end" : ""}`}>
                {!mine && conv?.is_group && who && <Avatar p={who} size={26} />}
                <button type="button" onClick={() => setPicked(open ? null : m.id)} aria-expanded={open}
                  className={`max-w-[80%] px-3.5 py-2.5 text-left text-base leading-snug transition ${mine ? "rounded-[22px] rounded-br-lg bg-brand text-onbrand" : "rounded-[22px] rounded-bl-lg bg-surface text-ink"} ${open || flash === m.id ? "ring-4 ring-accent/40" : ""}`}>
                  {!mine && conv?.is_group && <span className="block text-xs font-bold text-brandink">{who?.full_name || "Member"}</span>}
                  <span className="block whitespace-pre-wrap">{m.body}</span>
                  <span className={`mt-0.5 flex items-center justify-end gap-1 text-[10px] ${mine ? "text-onbrand/60" : "text-ink/40"}`}>
                    {isPinned && <Icon name="pushpin" size={11} className="opacity-80" />}
                    <span>{timeAgo(m.created_at)}</span>
                    {mine && <Ticks state={tickState(m.created_at, receipt)} group={!!conv?.is_group} tone="text-onbrand" />}
                  </span>
                </button>
              </div>
              {open && (
                <div className={`pop mt-1 flex gap-1 ${mine ? "" : conv?.is_group ? "ml-8" : ""}`}>
                  <button className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-bold shadow-card" onClick={() => togglePin(m.id, !isPinned)}><Icon name="pushpin" size={15} />{isPinned ? "Unpin" : "Pin"}</button>
                  <button className="flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-sm font-bold shadow-card" onClick={() => { navigator.clipboard?.writeText(m.body); setPicked(null); }}><Icon name="copy" size={15} />Copy</button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {err && <p className="px-3 py-2 text-sm text-danger">{err}</p>}
      <form className="m-2 flex items-center gap-2 rounded-full border-[1.5px] border-mist bg-surface py-1.5 pl-2 pr-1.5 shadow-card" onSubmit={async (e) => {
        e.preventDefault(); const b = text.trim(); if (!b) return;
        setText(""); setErr("");
        const { data, error } = await sb().from("messages").insert({ conversation_id: id, sender: me!.id, body: b }).select().single();
        if (error) { setErr(guidelinesError(error) || "Couldn't send. You can only message current connections."); setText(b); }
        else { setMsgs((m) => (m.some((x) => x.id === data.id) ? m : [...m, data])); loadReceipts(); }
      }}>
        <input className="min-w-0 flex-1 rounded-full bg-transparent px-3 py-2 text-base text-ink outline-none placeholder:text-muted" placeholder="Write a message…" value={text} onChange={(e) => setText(e.target.value)} />
        <button data-haptic="send" className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-onbrand disabled:opacity-40" disabled={!text.trim()} aria-label="Send"><Icon name="send" size={18} /></button>
      </form>

      {info && conv?.is_group && (
        <GroupInfo conv={conv} members={members} meId={me!.id} total={total} circleId={circleId}
          onClose={() => setInfo(false)} onChanged={() => { loadConv(); loadReceipts(); }} onLeave={leave} />
      )}
    </div>
  );
}
