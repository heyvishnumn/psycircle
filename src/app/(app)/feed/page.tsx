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

  const listening = (r: Room) => r.room_participants.filter((x) => Date.now() - new Date(x.last_seen).getTime() < 180000).length;

  return (
    <div className="space-y-4">
      {/* Live rooms: big swipeable cards */}
      <section className="rise" style={{ "--i": 0 } as React.CSSProperties}>
        <h2 className="sec mb-3 mt-1">Live now {rooms.length > 0 && <Link href="/rooms">See all {rooms.length}</Link>}</h2>
        <div key={rooms.length} className="no-bar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 sm:-mx-5 sm:scroll-px-5 sm:px-5">
          {rooms.map((r, i) => (
            <Link key={r.id} href={`/rooms/${r.id}`} className={`relative flex min-h-[200px] w-[78%] max-w-[300px] shrink-0 snap-start flex-col overflow-hidden rounded-3xl p-[18px] transition active:scale-[0.98] ${i % 2 ? "bg-gradient-to-br from-c2 to-surface to-70%" : "bg-gradient-to-br from-c1 to-surface to-70%"}`}>
              <span className={`aura ${i % 2 ? "peach" : ""}`} aria-hidden />
              <span className={`relative inline-flex items-center gap-2 self-start rounded-full px-2.5 py-1 text-xs font-semibold ${i % 2 ? "bg-accent/15 text-accent" : "bg-brand/15 text-brand"}`}><span className="eq" aria-hidden><i /><i /><i /><i /></span>{listening(r)} listening</span>
              <h3 className="relative mb-auto mt-3.5 line-clamp-3 text-xl font-semibold leading-tight">{r.title}</h3>
              <div className="relative mt-4 flex items-center justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2"><Avatar p={r.host} size={32} className="ring-2 ring-surface" /><span className="truncate text-sm text-ink2">{r.host.full_name.split(" ")[0]}</span></span>
                <span className="rounded-full bg-brand px-[18px] py-2.5 text-sm font-bold text-onbrand">Join</span>
              </div>
            </Link>
          ))}
          <Link href="/rooms" className={`flex min-h-[200px] shrink-0 snap-start flex-col items-center justify-center gap-3 rounded-3xl border-2 border-dashed border-mist p-5 text-center text-muted transition hover:border-brand/50 hover:text-ink ${rooms.length ? "w-[44%] max-w-[170px]" : "w-full"}`}>
            <span className="grid h-14 w-14 place-items-center rounded-full bg-soft text-brand"><Icon name="plus" size={26} /></span>
            <span className="text-sm font-semibold">{rooms.length ? "Start a room" : "No live rooms right now. Start one"}</span>
          </Link>
        </div>
      </section>

      {askPush && (
        <div className="card rise flex items-center gap-3" style={{ "--i": 1 } as React.CSSProperties}>
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand/15 text-brand"><Icon name="bell" size={20} /></div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">Turn on notifications</div>
            <div className="text-xs text-muted">{pushMsg || "Know right away when someone messages you, even with the app closed."}</div>
          </div>
          <button className="btn-primary !px-3 !py-1.5 text-xs" onClick={async () => { const r = await enablePush(me!.id); if (r === "On") setAskPush(false); else setPushMsg(r); }}>Turn on</button>
          <button className="text-muted hover:text-ink" aria-label="Dismiss" onClick={() => { setAskPush(false); try { localStorage.setItem("psy_push_hide", "1"); } catch { /* ignore */ } }}><Icon name="x" size={18} /></button>
        </div>
      )}

      {/* Composer */}
      <form id="compose" className="card rise space-y-3" style={{ "--i": 1 } as React.CSSProperties} onSubmit={async (e) => {
        e.preventDefault(); if (!body.trim()) return;
        const { error } = await sb().from("posts").insert({ author: me!.id, body: body.trim(), topic });
        if (!error) { setBody(""); setFocus(false); load(); }
      }}>
        <div className="flex gap-3">
          <Avatar p={me!} size={40} />
          <textarea ref={composer} className={`flex-1 resize-none rounded-2xl bg-cream px-4 py-2.5 text-[15px] text-ink outline-none transition placeholder:text-muted focus:ring-2 focus:ring-brand/40 ${focus || body ? "min-h-28" : "h-11"}`}
            placeholder="What's on your mind?" value={body} onFocus={() => setFocus(true)} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
        </div>
        {(focus || body) && (
          <>
            <div className="flex flex-wrap gap-2">
              {topics.map((t) => <button type="button" key={t.slug} onClick={() => setTopic(t.slug)} className={topic === t.slug ? "chip-on !py-1 !text-xs" : "chip-off !py-1 !text-xs"}>#{t.name}</button>)}
            </div>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-xs text-muted">No case details or anything that could identify a client.</p>
              <button type="button" className="btn-ghost" onClick={() => { if (!body.trim() || confirm("Discard this post?")) { setBody(""); setFocus(false); composer.current?.blur(); } }}>Cancel</button>
              <button className="btn-primary px-6" disabled={!body.trim()}>Post</button>
            </div>
          </>
        )}
      </form>

      {/* Topic filter */}
      <div>
        <h2 className="sec mb-3 mt-2">From your circle</h2>
        <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
          <button onClick={() => setFilter("")} className={`shrink-0 ${!filter ? "chip-on" : "chip-off"}`}>For you</button>
          {topics.map((t) => <button key={t.slug} onClick={() => setFilter(t.slug)} className={`shrink-0 ${filter === t.slug ? "chip-on" : "chip-off"}`}>{t.name}</button>)}
        </div>
      </div>

      {posts.length === 0 && (
        <div className="card py-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-soft text-brand"><Icon name="comment" size={26} /></div>
          <div className="font-bold">No posts yet</div>
          <p className="muted">Be the first to start a conversation.</p>
        </div>
      )}
      <div>
      {posts.map((p, i) => {
        const liked = p.post_likes.some((l) => l.user_id === me!.id);
        const mine = p.author.id === me!.id || me!.is_admin;
        return (
          <article key={p.id} id={p.id} className="rise flex gap-3 pt-3.5" style={{ "--i": i + 2 } as React.CSSProperties}>
            <div className="rail"><Link href={`/u/${p.author.username}`} aria-label={displayName(p.author)}><Avatar p={p.author} size={40} /></Link></div>
            <div className="min-w-0 flex-1 border-b border-mist pb-4">
              <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5 text-[15px]">
                    <Link href={`/u/${p.author.username}`} className="font-semibold hover:underline">{displayName(p.author)}</Link>
                    <Badge role={p.author.role} />
                    <span className="text-[13px] text-muted">{timeAgo(p.created_at)}</span>
                  </div>
                  {p.author.headline && <div className="line-clamp-1 text-[13px] text-muted">{p.author.headline}</div>}
                </div>
                <div className="relative -mr-1.5 -mt-1">
                  <button className="rounded-full p-1.5 text-muted hover:bg-surface hover:text-ink" aria-label="More" onClick={() => setMenu(menu === p.id ? "" : p.id)}><Icon name="more" size={20} /></button>
                  {menu === p.id && (
                    <div className="menu w-40">
                      {mine
                        ? <button className="text-danger" onClick={async () => { setMenu(""); if (confirm("Delete this post?")) { await sb().from("posts").delete().eq("id", p.id); load(); } }}>Delete post</button>
                        : <button className="text-danger" onClick={() => { setMenu(""); setReport({ user: p.author.id, post: p.id }); }}>Report</button>}
                      <button onClick={() => { setMenu(""); share(p); }}>Share link</button>
                    </div>
                  )}
                </div>
              </div>
              <p className="mb-2.5 mt-1.5 whitespace-pre-wrap text-base leading-relaxed text-ink2">{p.body}</p>
              <button className="tag hover:brightness-125" onClick={() => setFilter(p.topic)}>{topicName(p.topic)}</button>
              <div className="mt-2.5 flex items-center gap-5 text-sm font-medium text-muted">
                <span className="flex items-center gap-1.5">
                  <LikeButton liked={liked} onToggle={async () => {
                    if (liked) await sb().from("post_likes").delete().match({ post_id: p.id, user_id: me!.id });
                    else await sb().from("post_likes").insert({ post_id: p.id, user_id: me!.id });
                    load();
                  }} />
                  {p.post_likes.length > 0 && <button className={`min-h-8 hover:underline ${liked ? "text-accent" : ""}`} aria-label={`${p.post_likes.length} found this helpful. See who`} onClick={() => setLikersOf(p.id)}>{p.post_likes.length}</button>}
                </span>
                <button className="flex min-h-8 items-center gap-1.5 hover:text-ink" aria-label="Comments" onClick={() => setOpen({ ...open, [p.id]: !open[p.id] })}><Icon name="comment" size={19} />{p.comments.length > 0 && p.comments.length}</button>
                <button className="flex min-h-8 items-center gap-1.5 hover:text-ink" aria-label="Share" onClick={() => share(p)}><Icon name="share" size={19} /></button>
              </div>
              {open[p.id] && (
                <div className="slidein mt-3 space-y-3">
                  {p.comments.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((c) => (
                    <div key={c.id} className="flex gap-2">
                      <Link href={`/u/${c.author.username}`}><Avatar p={c.author} size={30} /></Link>
                      <div className="min-w-0">
                        <div className="rounded-2xl rounded-tl-md bg-surface px-3 py-2 text-sm">
                          <Link href={`/u/${c.author.username}`} className="font-semibold">{displayName(c.author)}</Link>
                          <p className="whitespace-pre-wrap text-ink2">{c.body}</p>
                        </div>
                        <div className="mt-0.5 px-2 text-[11px] text-muted">{timeAgo(c.created_at)}</div>
                      </div>
                    </div>
                  ))}
                  <form className="flex items-center gap-2" onSubmit={async (e) => {
                    e.preventDefault(); const b = (reply[p.id] || "").trim(); if (!b) return;
                    await sb().from("comments").insert({ post_id: p.id, author: me!.id, body: b });
                    setReply({ ...reply, [p.id]: "" }); load();
                  }}>
                    <Avatar p={me!} size={30} />
                    <input className="min-w-0 flex-1 rounded-full border border-mist bg-surface px-4 py-2 text-sm text-ink outline-none placeholder:text-muted focus:ring-2 focus:ring-brand/40" placeholder="Write a comment…" value={reply[p.id] || ""} onChange={(e) => setReply({ ...reply, [p.id]: e.target.value })} />
                    <button className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-onbrand disabled:opacity-40" disabled={!(reply[p.id] || "").trim()} aria-label="Send"><Icon name="send" size={16} /></button>
                  </form>
                </div>
              )}
            </div>
          </article>
        );
      })}
      </div>
      {likersOf && <LikersSheet postId={likersOf} onClose={closeLikers} />}
      {toast && <div style={{ bottom: "calc(6.5rem + env(safe-area-inset-bottom))" }} className="slidein fixed inset-x-0 z-50 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm font-semibold text-cream shadow-pop md:!bottom-8">{toast}</div>}
      {report && <ReportDialog userId={report.user} postId={report.post} onClose={() => setReport(null)} />}
    </div>
  );
}

/** Heart that bursts into small peach sparks when you like a post. */
function LikeButton({ liked, onToggle }: { liked: boolean; onToggle: () => void }) {
  const [burst, setBurst] = useState(0);
  return (
    <button className={`relative flex min-h-8 items-center ${liked ? "text-accent" : "hover:text-ink"}`} aria-label={liked ? "Remove helpful" : "Helpful"} aria-pressed={liked}
      onClick={() => { if (!liked) { setBurst(Date.now()); setTimeout(() => setBurst(0), 650); } onToggle(); }}>
      <span key={burst} className={burst ? "pop" : ""}><Icon name="heart" size={19} filled={liked} /></span>
      {burst > 0 && Array.from({ length: 7 }, (_, k) => {
        const a = (k / 7) * Math.PI * 2;
        return <i key={k} className="spark" style={{ "--x": `${Math.cos(a) * 22}px`, "--y": `${Math.sin(a) * 22}px` } as React.CSSProperties} />;
      })}
    </button>
  );
}
