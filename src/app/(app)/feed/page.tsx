"use client";
import Link from "next/link";
import { useCallback, useEffect, useState, useRef } from "react";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { ReportDialog } from "@/components/ReportDialog";
import { Icon } from "@/components/Icon";
import { LikersSheet } from "@/components/LikersSheet";
import { enablePush, pushStatus } from "@/lib/push";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Comment = { id: string; body: string; created_at: string; author: Profile };
type Post = { id: string; body: string; topic: string; created_at: string; author: Profile; comments: Comment[]; post_likes: { user_id: string }[] };
type Topic = { slug: string; name: string };
type Room = { id: string; title: string; host: Profile; room_participants: { user_id: string; last_seen: string }[] };

export default function Feed() {
  const { me } = useAuth();
  const [posts, setPosts] = useState<Post[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [filter, setFilter] = useState("");
  const [body, setBody] = useState("");
  const [topic, setTopic] = useState("general");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [reply, setReply] = useState<Record<string, string>>({});
  const [report, setReport] = useState<{ user: string; post: string } | null>(null);
  const [menu, setMenu] = useState("");
  const [focus, setFocus] = useState(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  // Opened from the "New post" button on another page: jump straight into writing.
  useEffect(() => {
    const open = () => {
      setFocus(true);
      setTimeout(() => { composer.current?.scrollIntoView({ behavior: "smooth", block: "center" }); composer.current?.focus(); }, 50);
    };
    if (new URLSearchParams(window.location.search).get("compose")) { open(); window.history.replaceState(null, "", "/feed"); }
    window.addEventListener("psy:compose", open);
    return () => window.removeEventListener("psy:compose", open);
  }, []);
  const [toast, setToast] = useState("");
  const [likersOf, setLikersOf] = useState<string | null>(null);
  const closeLikers = useCallback(() => setLikersOf(null), []);
  const [askPush, setAskPush] = useState(false);
  const [pushMsg, setPushMsg] = useState("");
  useEffect(() => {
    let hidden = false; try { hidden = localStorage.getItem("psy_push_hide") === "1"; } catch { /* ignore */ }
    if (!hidden) pushStatus().then((st) => setAskPush(st === "off"));
  }, []);

  const load = useCallback(async () => {
    let q = sb().from("posts").select("*, author:profiles!posts_author_fkey(*), comments(*, author:profiles!comments_author_fkey(*)), post_likes(user_id)").order("created_at", { ascending: false }).limit(50);
    if (filter) q = q.eq("topic", filter);
    const { data } = await q;
    setPosts((data || []) as Post[]);
  }, [filter]);

  useEffect(() => { load(); }, [load]);
  useLive(load);
  useEffect(() => {
    sb().from("topics").select("*").order("name").then(({ data }: { data: Topic[] | null }) => setTopics(data || []));
  }, []);
  // Live rooms: load now, on every refresh, and the moment any room starts or ends.
  const loadRooms = useCallback(() => {
    sb().rpc("end_stale_rooms").then(() => sb().from("rooms").select("id,title,host:profiles!rooms_host_fkey(*),room_participants(user_id,last_seen)").eq("live", true).eq("is_private", false).order("created_at", { ascending: false }).limit(10)
      .then(({ data }: { data: Room[] | null }) => setRooms(data || [])));
  }, []);
  useEffect(() => {
    loadRooms();
    const ch = sb().channel("feed-rooms").on("postgres_changes", { event: "*", schema: "public", table: "rooms" }, loadRooms).subscribe();
    return () => { sb().removeChannel(ch); };
  }, [loadRooms]);
  useLive(loadRooms);

  const topicName = (s: string) => topics.find((t) => t.slug === s)?.name || s;

  const share = async (p: Post) => {
    const url = `${location.origin}/feed#${p.id}`;
    try { if (navigator.share) await navigator.share({ title: "PsyHuddle", text: p.body.slice(0, 100), url }); else { await navigator.clipboard.writeText(url); setToast("Link copied"); setTimeout(() => setToast(""), 2000); } } catch { /* cancelled */ }
  };

  return (
    <div className="space-y-4">
      {/* Live rooms, story style */}
      <div className="-mx-3 flex gap-3 overflow-x-auto px-3 pb-1 sm:mx-0 sm:px-0 [scrollbar-width:none]">
        <Link href="/rooms" className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 text-center">
          <span className="grid h-[64px] w-[64px] place-items-center rounded-full border-2 border-dashed border-brand/40 bg-white text-brand"><Icon name="plus" size={26} /></span>
          <span className="text-[11px] font-semibold leading-tight">Start a room</span>
        </Link>
        {rooms.map((r) => (
          <Link key={r.id} href={`/rooms/${r.id}`} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 text-center">
            <span className="relative rounded-full bg-gradient-to-tr from-accent via-brand2 to-brand p-[3px]">
              <span className="block rounded-full bg-white p-[2px]"><Avatar p={r.host} size={54} /></span>
              <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 rounded-md bg-accent px-1.5 text-[9px] font-extrabold uppercase tracking-wide text-onaccent">Live</span>
            </span>
            <span className="line-clamp-2 text-[11px] font-semibold leading-tight">{r.title}</span>
          </Link>
        ))}
      </div>

      {askPush && (
        <div className="card flex items-center gap-3 border-brand/30 bg-soft/60">
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-gradient-to-br from-brand to-brand2 text-white"><Icon name="bell" size={20} /></div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">Turn on notifications</div>
            <div className="text-xs text-ink/60">{pushMsg || "Know right away when someone messages you, even with the app closed."}</div>
          </div>
          <button className="btn-primary !px-3 !py-1.5 text-xs" onClick={async () => { const r = await enablePush(me!.id); if (r === "On") setAskPush(false); else setPushMsg(r); }}>Turn on</button>
          <button className="text-ink/40 hover:text-ink" aria-label="Dismiss" onClick={() => { setAskPush(false); try { localStorage.setItem("psy_push_hide", "1"); } catch { /* ignore */ } }}>✕</button>
        </div>
      )}

      {/* Composer */}
      <form id="compose" className="card space-y-3" onSubmit={async (e) => {
        e.preventDefault(); if (!body.trim()) return;
        const { error } = await sb().from("posts").insert({ author: me!.id, body: body.trim(), topic });
        if (!error) { setBody(""); setFocus(false); load(); }
      }}>
        <div className="flex gap-3">
          <Avatar p={me!} size={44} />
          <textarea ref={composer} className={`flex-1 resize-none rounded-2xl bg-cream px-4 py-3 text-[15px] outline-none transition placeholder:text-ink/40 focus:bg-white focus:ring-2 focus:ring-brand/30 ${focus || body ? "min-h-28" : "h-12"}`}
            placeholder={`What's on your mind, ${me!.full_name.split(" ")[0] || "there"}?`} value={body} onFocus={() => setFocus(true)} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
        </div>
        {(focus || body) && (
          <>
            <div className="flex flex-wrap gap-2">
              {topics.map((t) => <button type="button" key={t.slug} onClick={() => setTopic(t.slug)} className={topic === t.slug ? "chip-on !py-1 !text-xs" : "chip-off !py-1 !text-xs"}>#{t.name}</button>)}
            </div>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-xs text-ink/45">No case details or anything that could identify a client.</p>
              <button type="button" className="btn-ghost" onClick={() => { if (!body.trim() || confirm("Discard this post?")) { setBody(""); setFocus(false); composer.current?.blur(); } }}>Cancel</button>
              <button className="btn-primary px-6" disabled={!body.trim()}>Post</button>
            </div>
          </>
        )}
      </form>

      {/* Topic filter */}
      <div className="-mx-3 flex gap-2 overflow-x-auto px-3 sm:mx-0 sm:px-0 [scrollbar-width:none]">
        <button onClick={() => setFilter("")} className={`shrink-0 ${!filter ? "chip-on" : "chip-off"}`}>For you</button>
        {topics.map((t) => <button key={t.slug} onClick={() => setFilter(t.slug)} className={`shrink-0 ${filter === t.slug ? "chip-on" : "chip-off"}`}>{t.name}</button>)}
      </div>

      {posts.length === 0 && (
        <div className="card py-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-soft text-brand"><Icon name="comment" size={26} /></div>
          <div className="font-bold">No posts yet</div>
          <p className="muted">Be the first to start a conversation.</p>
        </div>
      )}
      {posts.map((p) => {
        const liked = p.post_likes.some((l) => l.user_id === me!.id);
        const mine = p.author.id === me!.id || me!.is_admin;
        return (
          <article key={p.id} id={p.id} className="card p-0">
            <div className="flex items-start gap-3 px-4 pt-4">
              <Link href={`/u/${p.author.username}`}><Avatar p={p.author} size={44} /></Link>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <Link href={`/u/${p.author.username}`} className="font-bold hover:underline">{displayName(p.author)}</Link>
                  <Badge role={p.author.role} />
                </div>
                {p.author.headline && <div className="line-clamp-1 text-xs text-ink/55">{p.author.headline}</div>}
                <div className="text-xs text-ink/40">{timeAgo(p.created_at)}</div>
              </div>
              <div className="relative">
                <button className="rounded-full p-1.5 text-ink/40 hover:bg-cream hover:text-ink" aria-label="More" onClick={() => setMenu(menu === p.id ? "" : p.id)}><Icon name="more" size={20} /></button>
                {menu === p.id && (
                  <div className="absolute right-0 z-10 mt-1 w-40 overflow-hidden rounded-2xl border border-mist bg-white py-1 text-sm shadow-pop">
                    {mine
                      ? <button className="w-full px-4 py-2 text-left text-red-600 hover:bg-cream" onClick={async () => { setMenu(""); if (confirm("Delete this post?")) { await sb().from("posts").delete().eq("id", p.id); load(); } }}>Delete post</button>
                      : <button className="w-full px-4 py-2 text-left text-red-600 hover:bg-cream" onClick={() => { setMenu(""); setReport({ user: p.author.id, post: p.id }); }}>Report</button>}
                    <button className="w-full px-4 py-2 text-left hover:bg-cream" onClick={() => { setMenu(""); share(p); }}>Share link</button>
                  </div>
                )}
              </div>
            </div>
            <p className="mt-3 whitespace-pre-wrap px-4 text-[15px] leading-relaxed">{p.body}</p>
            <div className="px-4 pt-2"><button className="text-sm font-semibold text-brand hover:underline" onClick={() => setFilter(p.topic)}>#{topicName(p.topic)}</button></div>
            {(p.post_likes.length > 0 || p.comments.length > 0) && (
              <div className="flex gap-3 px-4 pt-2 text-xs text-ink/45">
                {p.post_likes.length > 0 && <button className="flex items-center gap-1 hover:underline" onClick={() => setLikersOf(p.id)}><span className="grid h-4 w-4 place-items-center rounded-full bg-accent text-onaccent"><Icon name="heart" size={10} filled /></span>{p.post_likes.length} found this helpful</button>}
                {p.comments.length > 0 && <button className="ml-auto hover:underline" onClick={() => setOpen({ ...open, [p.id]: !open[p.id] })}>{p.comments.length} comment{p.comments.length > 1 ? "s" : ""}</button>}
              </div>
            )}
            <div className="mx-4 mt-2 grid grid-cols-3 border-t border-mist/70 py-1 text-sm font-semibold text-ink/60">
              <button className={`flex items-center justify-center gap-1.5 rounded-xl py-2 hover:bg-cream ${liked ? "text-accent" : ""}`} onClick={async () => {
                if (liked) await sb().from("post_likes").delete().match({ post_id: p.id, user_id: me!.id });
                else await sb().from("post_likes").insert({ post_id: p.id, user_id: me!.id });
                load();
              }}><Icon name="heart" size={19} filled={liked} /> Helpful</button>
              <button className="flex items-center justify-center gap-1.5 rounded-xl py-2 hover:bg-cream" onClick={() => setOpen({ ...open, [p.id]: !open[p.id] })}><Icon name="comment" size={19} /> Comment</button>
              <button className="flex items-center justify-center gap-1.5 rounded-xl py-2 hover:bg-cream" onClick={() => share(p)}><Icon name="share" size={19} /> Share</button>
            </div>
            {open[p.id] && (
              <div className="space-y-3 border-t border-mist/70 px-4 py-3">
                {p.comments.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((c) => (
                  <div key={c.id} className="flex gap-2">
                    <Link href={`/u/${c.author.username}`}><Avatar p={c.author} size={32} /></Link>
                    <div className="min-w-0">
                      <div className="rounded-2xl rounded-tl-md bg-cream px-3 py-2 text-sm">
                        <Link href={`/u/${c.author.username}`} className="font-bold">{displayName(c.author)}</Link>
                        <p className="whitespace-pre-wrap">{c.body}</p>
                      </div>
                      <div className="mt-0.5 px-2 text-[11px] text-ink/40">{timeAgo(c.created_at)}</div>
                    </div>
                  </div>
                ))}
                <form className="flex items-center gap-2" onSubmit={async (e) => {
                  e.preventDefault(); const b = (reply[p.id] || "").trim(); if (!b) return;
                  await sb().from("comments").insert({ post_id: p.id, author: me!.id, body: b });
                  setReply({ ...reply, [p.id]: "" }); load();
                }}>
                  <Avatar p={me!} size={32} />
                  <input className="flex-1 rounded-full bg-cream px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-brand/30" placeholder="Write a comment…" value={reply[p.id] || ""} onChange={(e) => setReply({ ...reply, [p.id]: e.target.value })} />
                  <button className="grid h-9 w-9 place-items-center rounded-full bg-brand text-white disabled:opacity-40" disabled={!(reply[p.id] || "").trim()} aria-label="Send"><Icon name="send" size={16} /></button>
                </form>
              </div>
            )}
          </article>
        );
      })}
      {likersOf && <LikersSheet postId={likersOf} onClose={closeLikers} />}
      {toast && <div style={{ bottom: "calc(6rem + env(safe-area-inset-bottom))" }} className="fixed inset-x-0 z-50 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white shadow-pop md:!bottom-8">{toast}</div>}
      {report && <ReportDialog userId={report.user} postId={report.post} onClose={() => setReport(null)} />}
    </div>
  );
}
