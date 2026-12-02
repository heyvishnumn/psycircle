"use client";
import { RowsLoading } from "./Skeleton";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { guidelinesError } from "@/lib/guidelines";
import { sb } from "@/lib/supabase";
import { useAuth } from "./Auth";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { Ticks, tickState, type Receipt } from "./Ticks";
import { usePresence, OnlineDot } from "@/lib/presence";
import { myConnections, other } from "@/lib/connections";
import { listTime } from "@/lib/chat";
import { displayName, type Profile } from "@/lib/types";

type Member = { user_id: string; last_read_at: string; pinned_at?: string | null; profiles: Profile };
type Conv = { id: string; is_group: boolean; title: string | null; members_visible?: boolean; last_message_at: string; conversation_members: Member[]; messages: { body: string; created_at: string; sender: string }[] };
type Filter = "all" | "unread" | "groups";

/** The Messages list: search, All / Unread / Groups, chats pinned to the top, unread counts, ticks, online dots.
 *  Long-press (phone), right-click or the … button (desktop) opens Pin to top / Mark as read. */
export function ChatList() {
  const { me } = useAuth();
  const path = usePathname();
  const [convs, setConvs] = useState<Conv[] | null>(null);
  const [receipts, setReceipts] = useState<Record<string, Receipt> | null>(null);
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [menu, setMenu] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const { data } = await sb().from("conversations")
      .select("*,conversation_members(*,profiles(*)),messages(body,created_at,sender)")
      .order("last_message_at", { ascending: false })
      .order("created_at", { referencedTable: "messages", ascending: false })
      .limit(1, { referencedTable: "messages" });
    setConvs((data || []) as Conv[]);
    const [r, u] = await Promise.all([sb().rpc("my_chat_receipts"), sb().rpc("my_unread_counts")]);
    setReceipts(r.error ? null : Object.fromEntries(((r.data || []) as (Receipt & { conversation_id: string })[]).map((x) => [x.conversation_id, x])));
    setCounts(u.error ? null : Object.fromEntries(((u.data || []) as { conversation_id: string; unread: number }[]).map((x) => [x.conversation_id, x.unread])));
  }, []);

  useEffect(() => {
    load();
    const ch = sb().channel("inbox").on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, load).subscribe();
    const t = setInterval(load, 30000);
    return () => { sb().removeChannel(ch); clearInterval(t); };
  }, [load]);
  // Opening a chat marks it read, so refresh the list when you come back to it.
  useEffect(() => { const t = setTimeout(load, 800); return () => clearTimeout(t); }, [path, load]);

  const mine = (c: Conv) => c.conversation_members.find((m) => m.user_id === me!.id);
  const otherP = (c: Conv) => c.conversation_members.find((m) => m.user_id !== me!.id)?.profiles;
  const name = (c: Conv) => (c.is_group ? c.title || "Group" : displayName(otherP(c) || { salutation: null, full_name: "Member" }));
  const unreadOf = (c: Conv) => {
    if (counts) return counts[c.id] || 0;
    const last = c.messages[0]; const m = mine(c);
    return last && m && last.sender !== me!.id && last.created_at > m.last_read_at ? 1 : 0;
  };
  const seen = usePresence((convs || []).filter((c) => !c.is_group).map((c) => otherP(c)?.id).filter((x): x is string => !!x));

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (convs || [])
      .filter((c) => filter === "all" || (filter === "groups" ? c.is_group : unreadOf(c) > 0))
      .filter((c) => !term || name(c).toLowerCase().includes(term) || (c.messages[0]?.body || "").toLowerCase().includes(term)
        || (c.is_group && c.conversation_members.some((m) => m.profiles.full_name.toLowerCase().includes(term))))
      .sort((a, b) => {
        const pa = mine(a)?.pinned_at || "", pb = mine(b)?.pinned_at || "";
        if (pa || pb) return pa && pb ? pb.localeCompare(pa) : pa ? -1 : 1;
        return (b.messages[0]?.created_at || b.last_message_at).localeCompare(a.messages[0]?.created_at || a.last_message_at);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [convs, q, filter, counts]);

  const totalUnread = (convs || []).reduce((n, c) => n + (unreadOf(c) > 0 ? 1 : 0), 0);

  const act = async (c: Conv, what: "pin" | "unpin" | "read") => {
    setMenu(null); setErr("");
    const { error } = what === "read" ? await sb().rpc("mark_chat_read", { conv: c.id }) : await sb().rpc("pin_chat", { conv: c.id, pin: what === "pin" });
    if (error) setErr("That isn't switched on yet. Please try again later."); else load();
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="px-4 pb-2 pt-1 sm:px-5 md:px-4 md:pt-4">
        <div className="flex items-center gap-2">
          <h1 className="h1">Chats</h1>
          {totalUnread > 0 && <span className="pop rounded-full bg-accent px-2.5 py-0.5 text-xs font-extrabold text-onaccent">{totalUnread} new</span>}
          <button className="tap ml-auto flex h-11 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-bold text-cream" onClick={() => setCreating(true)} data-haptic="tick">
            <Icon name="plus" size={18} />New group
          </button>
        </div>
        <label className="mt-3 flex items-center gap-2 rounded-full border-[1.5px] border-mist bg-surface px-4 py-2.5 shadow-card focus-within:border-brandink">
          <Icon name="search" size={18} className="text-muted" />
          <input className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted" placeholder="Search chats or people" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search chats" />
          {q && <button type="button" className="text-muted" aria-label="Clear search" onClick={() => setQ("")}><Icon name="x" size={16} /></button>}
        </label>
        <div className="mt-3 flex gap-2" role="tablist" aria-label="Show">
          {(["all", "unread", "groups"] as Filter[]).map((f) => (
            <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}
              className={`rounded-full px-4 py-1.5 text-sm font-bold transition ${filter === f ? "bg-brand text-onbrand" : "bg-soft text-muted hover:text-ink"}`}>
              {f === "all" ? "All" : f === "unread" ? `Unread${totalUnread ? ` · ${totalUnread}` : ""}` : "Groups"}
            </button>
          ))}
        </div>
        {err && <p className="mt-2 text-sm text-danger">{err}</p>}
      </div>

      <div className="-mx-0 min-h-0 flex-1 overflow-y-auto pb-4 md:px-2">
        {convs === null && [0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3 px-4 py-3"><div className="h-[52px] w-[52px] sk rounded-full" /><div className="flex-1 space-y-2"><div className="h-3.5 w-1/3 sk rounded-full" /><div className="h-3 w-2/3 sk rounded-full" /></div></div>
        ))}
        {convs?.length === 0 && <EmptyChats onGroup={() => setCreating(true)} />}
        {convs && convs.length > 0 && shown.length === 0 && (
          <p className="px-6 py-10 text-center text-muted">{q ? <>No chats match &ldquo;{q}&rdquo;.</> : filter === "unread" ? "You're all caught up ✨" : "No group chats yet."}</p>
        )}
        {shown.map((c, i) => {
          const last = c.messages[0];
          const unread = unreadOf(c);
          const p = otherP(c);
          const pinned = !!mine(c)?.pinned_at;
          const active = path === `/messages/${c.id}`;
          const fromMe = last?.sender === me!.id;
          const who = !fromMe && c.is_group && last ? c.conversation_members.find((m) => m.user_id === last.sender)?.profiles.full_name.split(" ")[0] : null;
          return (
            <div key={c.id} className="group relative" style={{ "--i": i } as React.CSSProperties}
              onContextMenu={(e) => { e.preventDefault(); setMenu(c.id); }}>
              <Link href={`/messages/${c.id}`} {...longPress(() => setMenu(c.id))}
                className={`rise flex items-center gap-3 px-4 py-3 transition sm:px-5 md:rounded-2xl md:px-3 ${active ? "bg-c1" : "hover:bg-surface"}`}>
                {c.is_group
                  ? <div className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[18px] bg-c2 text-lg font-extrabold text-ink">{(c.title || "G")[0].toUpperCase()}</div>
                  : p ? <span className="relative shrink-0"><Avatar p={p} size={52} /><OnlineDot last={seen[p.id]} size={14} /></span> : null}
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-2">
                    <div className={`min-w-0 flex-1 truncate text-[0.9688rem] ${unread ? "font-extrabold" : "font-bold"}`}>{name(c)}</div>
                    {last && <span className={`shrink-0 text-xs ${unread ? "font-bold text-brandink" : "text-muted"}`}>{listTime(last.created_at)}</span>}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1.5">
                    {fromMe && <Ticks state={tickState(last.created_at, receipts ? receipts[c.id] || { delivered_upto: null, read_upto: null, others: 0 } : null)} group={c.is_group} tone="text-muted" />}
                    <div className={`min-w-0 flex-1 truncate text-sm ${unread ? "font-semibold text-ink" : "text-muted"}`}>
                      {who && <span className="font-semibold text-ink2">{who}: </span>}
                      {last ? last.body : <span className="italic">{c.is_group ? "Group created. Say hello 👋" : "No messages yet"}</span>}
                    </div>
                    {pinned && <Icon name="pushpin" size={14} className="shrink-0 text-muted" />}
                    {unread > 0 && <span className="pop grid h-[22px] min-w-[22px] shrink-0 place-items-center rounded-full bg-brand px-1.5 text-[0.75rem] font-extrabold text-onbrand" aria-label={`${unread} unread`}>{unread > 99 ? "99+" : unread}</span>}
                  </div>
                </div>
              </Link>
              <button className="absolute right-2 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-surface text-muted shadow-card hover:text-ink md:group-hover:grid" aria-label="Chat options" onClick={() => setMenu(menu === c.id ? null : c.id)}><Icon name="more" size={18} /></button>
              {menu === c.id && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setMenu(null)} />
                  <div className="menu pop right-4 top-12 z-40 min-w-[180px]" role="menu">
                    <button role="menuitem" onClick={() => act(c, pinned ? "unpin" : "pin")}><span className="flex items-center gap-2"><Icon name="pushpin" size={16} />{pinned ? "Unpin chat" : "Pin to top"}</span></button>
                    {unread > 0 && <button role="menuitem" onClick={() => act(c, "read")}><span className="flex items-center gap-2"><Icon name="check" size={16} />Mark as read</span></button>}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
      {creating && <NewGroupSheet onClose={() => setCreating(false)} />}
    </div>
  );
}

/** Touch-and-hold for half a second opens the row's menu (and stops the tap from opening the chat). */
function longPress(fn: () => void) {
  let t: ReturnType<typeof setTimeout> | null = null; let fired = false;
  const clear = () => { if (t) clearTimeout(t); t = null; };
  return {
    onTouchStart: () => { fired = false; t = setTimeout(() => { fired = true; fn(); navigator.vibrate?.(12); }, 500); },
    onTouchEnd: clear, onTouchMove: clear,
    onClick: (e: React.MouseEvent) => { if (fired) { e.preventDefault(); fired = false; } },
  };
}

function EmptyChats({ onGroup }: { onGroup: () => void }) {
  return (
    <div className="mx-4 mt-6 rounded-[26px] bg-surface px-6 py-8 text-center shadow-card">
      <ChatDoodle />
      <h2 className="mt-3 font-display text-xl font-extrabold">Your chats live here</h2>
      <p className="mx-auto mt-1 max-w-xs text-sm text-muted">Message anyone you&apos;re connected with, or start a group for your peer circle.</p>
      <div className="mt-4 flex flex-wrap justify-center gap-2">
        <Link href="/network" className="btn-primary">Find people</Link>
        <button className="btn-ghost" onClick={onGroup}>New group</button>
      </div>
    </div>
  );
}

/** Two hand-drawn speech bubbles with a lime and a coral blob, in the doodle style. */
export function ChatDoodle({ className = "mx-auto h-24 w-36" }: { className?: string }) {
  const line = { fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 150 100" className={`doodle text-muted ${className}`} aria-hidden focusable="false">
      <ellipse cx="54" cy="44" rx="40" ry="30" className="dd-lime" />
      <ellipse cx="104" cy="62" rx="30" ry="22" className="dd-coral" />
      <g {...line}>
        <path d="M20 40c0-16 14-26 34-26s34 10 34 26-14 26-34 26c-5 0-9-.5-13-1.6L26 72l3-12c-6-5-9-12-9-20z" />
        <path d="M40 36h28M40 46h18" />
        <path d="M128 60c0-12-10-20-24-20-3 0-6 .4-8.6 1.2" />
        <path d="M80 62c0 12 10 20 24 20 4 0 7-.5 10-1.5l10 6-2.5-10c4-4 6.5-9 6.5-14.5" />
        <circle cx="96" cy="62" r="1.6" /><circle cx="104" cy="62" r="1.6" /><circle cx="112" cy="62" r="1.6" />
      </g>
      <path d="M130 18l2 6 6 2-6 2-2 6-2-6-6-2 6-2z" className="dd-coral-solid" />
    </svg>
  );
}

function NewGroupSheet({ onClose }: { onClose: () => void }) {
  const { me } = useAuth();
  const router = useRouter();
  const [friends, setFriends] = useState<Profile[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    myConnections(me!.id).then((c) => setFriends(c.filter((x) => x.status === "accepted").map((x) => other(x, me!.id))));
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    nameRef.current?.focus();
    return () => document.removeEventListener("keydown", esc);
  }, [me, onClose]);

  const list = (friends || []).filter((f) => !q.trim() || displayName(f).toLowerCase().includes(q.trim().toLowerCase()));
  const chosen = (friends || []).filter((f) => picked.includes(f.id));
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="New group" className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-surface shadow-lg sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-mist px-5 py-3">
          <h2 className="font-bold">New group</h2>
          <button className="ml-auto grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink" aria-label="Close" onClick={onClose}><Icon name="x" size={20} /></button>
        </div>
        <div className="space-y-3 px-5 pt-4">
          <div className="flex items-center gap-3">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-[18px] bg-c2 text-lg font-extrabold">{(title.trim() || "G")[0].toUpperCase()}</div>
            <input ref={nameRef} className="input" maxLength={80} placeholder="Group name, e.g. CBT peer group" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          {chosen.length > 0 && (
            <div className="flex gap-2 overflow-x-auto pb-1">
              {chosen.map((f) => (
                <button key={f.id} className="pop flex shrink-0 items-center gap-1.5 rounded-full bg-c1 py-1 pl-1 pr-2.5 text-sm font-bold" onClick={() => toggle(f.id)} aria-label={`Remove ${displayName(f)}`}>
                  <Avatar p={f} size={24} />{f.full_name.split(" ")[0]}<Icon name="x" size={14} />
                </button>
              ))}
            </div>
          )}
          <label className="flex items-center gap-2 rounded-full bg-soft px-4 py-2">
            <Icon name="search" size={16} className="text-muted" />
            <input className="min-w-0 flex-1 bg-transparent text-[0.9375rem] outline-none placeholder:text-muted" placeholder="Search your connections" value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {friends === null && <RowsLoading n={3} card={false} button={false} label="Loading connections" />}
          {friends?.length === 0 && <p className="px-3 py-4 text-sm text-muted">Connect with people first to add them to a group.</p>}
          {list.map((f) => {
            const on = picked.includes(f.id);
            return (
              <button key={f.id} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-left transition ${on ? "bg-c1" : "hover:bg-cream"}`} onClick={() => toggle(f.id)} aria-pressed={on}>
                <Avatar p={f} size={40} />
                <div className="min-w-0 flex-1"><div className="truncate text-sm font-bold">{displayName(f)}</div>{f.headline && <div className="truncate text-xs text-muted">{f.headline}</div>}</div>
                <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full border-2 transition ${on ? "border-brandink bg-brand text-onbrand" : "border-mist"}`}>{on && <Icon name="check" size={14} />}</span>
              </button>
            );
          })}
        </div>
        <div className="border-t border-mist p-4">
          {err && <p className="mb-2 text-sm text-danger">{err}</p>}
          <button className="btn-primary w-full" disabled={busy || !title.trim() || picked.length < 2} onClick={async () => {
            setBusy(true); setErr("");
            const { data, error } = await sb().rpc("create_group_chat", { group_title: title.trim(), members: picked });
            setBusy(false);
            if (error) setErr(guidelinesError(error) || error.message); else { onClose(); router.push(`/messages/${data}`); }
          }}>{picked.length < 2 ? picked.length === 1 ? "Add 1 more person" : "Add at least 2 people" : `Create group · ${picked.length + 1} people`}</button>
        </div>
      </div>
    </div>
  );
}
