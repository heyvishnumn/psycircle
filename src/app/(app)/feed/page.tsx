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
import { UpcomingStrip } from "@/components/ScheduledRooms";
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
      {/* Live rooms: floating bubbles with a turning lime-to-coral ring */}
      <section className="rise" style={{ "--i": 0 } as React.CSSProperties}>
        <h2 className="sec mb-1 mt-1">Live huddles {rooms.length > 0 && <Link href="/rooms">See all {rooms.length}</Link>}</h2>
        <div className="no-bar -mx-4 flex gap-3 overflow-x-auto px-4 pb-1 pt-2 sm:-mx-5 sm:px-5">
          {rooms.map((r, i) => (
            <Link key={r.id} href={`/rooms/${r.id}`} data-haptic="join" aria-label={`${r.title}, ${listening(r)} listening. Join`} className="tap flex w-[84px] shrink-0 flex-col items-center gap-2 text-center">
              <span className="bob relative grid h-[76px] w-[76px] place-items-center" style={{ animationDelay: `${-i * 0.8}s` }}>
                <span className="spin ring-live absolute inset-0 rounded-full" aria-hidden />
                <span className="relative rounded-full border-[3px] border-cream"><Avatar p={r.host} size={64} /></span>
                <span className="absolute -bottom-1.5 flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-extrabold text-onaccent"><span className="eq !h-2.5" aria-hidden><i className="!h-2.5 !w-[2px]" /><i className="!h-2.5 !w-[2px]" /><i className="!h-2.5 !w-[2px]" /></span>{listening(r)}</span>
              </span>
              <span className="line-clamp-2 text-[13px] font-semibold leading-tight">{r.title}</span>
            </Link>
          ))}
          <Link href="/rooms" data-haptic="tick" className="tap flex w-[84px] shrink-0 flex-col items-center gap-2 text-center">
            <span className="grid h-[76px] w-[76px] place-items-center rounded-full border-2 border-dashed border-ink/30 bg-surface text-ink"><Icon name="plus" size={28} /></span>
            <span className="text-[13px] font-semibold leading-tight">{rooms.length ? "Start a room" : "No one live. Start one"}</span>
          </Link>
        </div>
      </section>

      <UpcomingStrip />

      {askPush && (
        <div className="card rise flex items-center gap-3" style={{ "--i": 1 } as React.CSSProperties}>
          <div className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand text-onbrand"><Icon name="bell" size={20} /></div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">Turn on notifications</div>
            <div className="text-[13px] text-muted">{pushMsg || "Know right away when someone messages you, even with the app closed."}</div>
          </div>
          <button className="btn-primary !min-h-10 !px-4 !py-1.5 text-sm" onClick={async () => { const r = await enablePush(me!.id); if (r === "On") setAskPush(false); else setPushMsg(r); }}>Turn on</button>
          <button className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:text-ink" aria-label="Dismiss" onClick={() => { setAskPush(false); try { localStorage.setItem("psy_push_hide", "1"); } catch { /* ignore */ } }}><Icon name="x" size={18} /></button>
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
          <textarea ref={composer} className={`flex-1 resize-none rounded-[22px] bg-cream px-4 py-2.5 text-base text-ink outline-none transition-[height] placeholder:text-muted focus:ring-2 focus:ring-brand ${focus || body ? "min-h-28" : "h-11"}`}
            placeholder="Share with the circle…" value={body} onFocus={() => setFocus(true)} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
        </div>
        {(focus || body) && (
          <>
            <div className="flex flex-wrap gap-2">
              {topics.map((t) => <button type="button" key={t.slug} onClick={() => setTopic(t.slug)} data-haptic="tick" className={topic === t.slug ? "chip-on !min-h-9 !px-3 !text-sm" : "chip-off !min-h-9 !px-3 !text-sm"}>#{t.name}</button>)}
            </div>
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-[13px] text-muted">No case details or anything that could identify a client.</p>
              <button type="button" className="btn-ghost" onClick={() => { if (!body.trim() || confirm("Discard this post?")) { setBody(""); setFocus(false); composer.current?.blur(); } }}>Cancel</button>
              <button data-haptic="send" className="btn-primary px-6" disabled={!body.trim()}>Post</button>
            </div>
          </>
        )}
      </form>

      {/* Topic filter */}
      <div>
        <h2 className="sec mb-3 mt-2">From your circle</h2>
        <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
          <button data-haptic="tick" onClick={() => setFilter("")} className={`shrink-0 ${!filter ? "chip-on" : "chip-off"}`}>For you</button>
          {topics.map((t) => <button key={t.slug} data-haptic="tick" onClick={() => setFilter(t.slug)} className={`shrink-0 ${filter === t.slug ? "chip-on" : "chip-off"}`}>{t.name}</button>)}
        </div>
      </div>

      {posts.length === 0 && (
        <div className="card py-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><Icon name="comment" size={26} /></div>
          <div className="font-bold">No posts yet</div>
          <p className="muted">Be the first to start a conversation.</p>
        </div>
      )}
      <div className="space-y-3">
      {posts.map((p, i) => {
        const liked = p.post_likes.some((l) => l.user_id === me!.id);
        const mine = p.author.id === me!.id || me!.is_admin;
        return (
          <article key={p.id} id={p.id} className="rise card !rounded-[28px] !p-[18px]" style={{ "--i": i + 2 } as React.CSSProperties}>
            <div className="min-w-0">
              <div className="flex items-start gap-2.5">
                <Link href={`/u/${p.author.username}`} aria-label={displayName(p.author)} className="shrink-0"><Avatar p={p.author} size={44} /></Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-base">
                    <Link href={`/u/${p.author.username}`} className="font-bold hover:underline">{displayName(p.author)}</Link>
                    <Badge role={p.author.role} />
                    <span className="text-[13px] text-muted">{timeAgo(p.created_at)}</span>
                  </div>
                  {p.author.headline && <div className="line-clamp-1 text-[13px] text-muted">{p.author.headline}</div>}
                </div>
                <div className="relative -mr-1.5 -mt-1">
                  <button className="grid h-10 w-10 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink" aria-label="More" onClick={() => setMenu(menu === p.id ? "" : p.id)}><Icon name="more" size={20} /></button>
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
              <p className="mb-3 mt-3 whitespace-pre-wrap text-base leading-relaxed text-ink">{p.body}</p>
              <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
                <span className={`flex h-10 items-center gap-1.5 rounded-full pl-3.5 pr-3.5 transition-colors ${liked ? "bg-brand" : "bg-cream"}`}>
                  <LikeButton liked={liked} onToggle={async () => {
                    if (liked) await sb().from("post_likes").delete().match({ post_id: p.id, user_id: me!.id });
                    else await sb().from("post_likes").insert({ post_id: p.id, user_id: me!.id });
                    load();
                  }} />
                  {p.post_likes.length > 0 && <button className="min-h-8 hover:underline" aria-label={`${p.post_likes.length} found this helpful. See who`} onClick={() => setLikersOf(p.id)}>{p.post_likes.length}</button>}
                </span>
                <button className="tap flex h-10 items-center gap-1.5 rounded-full bg-cream px-3.5" aria-label="Comments" onClick={() => setOpen({ ...open, [p.id]: !open[p.id] })}><Icon name="comment" size={19} />{p.comments.length > 0 && p.comments.length}</button>
                <button className="tap grid h-10 w-10 place-items-center rounded-full bg-cream" aria-label="Share" onClick={() => share(p)}><Icon name="share" size={19} /></button>
                <button className="tag ml-auto hover:border-ink/40" onClick={() => setFilter(p.topic)}>#{topicName(p.topic)}</button>
              </div>
              {open[p.id] && (
                <div className="slidein mt-3 space-y-3">
                  {p.comments.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((c) => (
                    <div key={c.id} className="flex gap-2">
                      <Link href={`/u/${c.author.username}`}><Avatar p={c.author} size={30} /></Link>
                      <div className="min-w-0">
                        <div className="rounded-[18px] rounded-tl-md bg-cream px-3.5 py-2 text-[15px]">
                          <Link href={`/u/${c.author.username}`} className="font-semibold">{displayName(c.author)}</Link>
                          <p className="whitespace-pre-wrap text-ink2">{c.body}</p>
                        </div>
                        <div className="mt-0.5 px-2 text-xs text-muted">{timeAgo(c.created_at)}</div>
                      </div>
                    </div>
                  ))}
                  <form className="flex items-center gap-2" onSubmit={async (e) => {
                    e.preventDefault(); const b = (reply[p.id] || "").trim(); if (!b) return;
                    await sb().from("comments").insert({ post_id: p.id, author: me!.id, body: b });
                    setReply({ ...reply, [p.id]: "" }); load();
                  }}>
                    <Avatar p={me!} size={30} />
                    <input className="min-w-0 flex-1 rounded-full border-[1.5px] border-mist bg-surface px-4 py-2 text-base text-ink outline-none placeholder:text-muted focus:border-brandink" placeholder="Write a comment…" value={reply[p.id] || ""} onChange={(e) => setReply({ ...reply, [p.id]: e.target.value })} />
                    <button data-haptic="send" className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-onbrand disabled:opacity-40" disabled={!(reply[p.id] || "").trim()} aria-label="Send"><Icon name="send" size={16} /></button>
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

/** Heart that bursts into small coral sparks when you like a post. */
function LikeButton({ liked, onToggle }: { liked: boolean; onToggle: () => void }) {
  const [burst, setBurst] = useState(0);
  return (
    <button data-haptic={liked ? "soft" : "tick"} className={`relative flex min-h-8 items-center ${liked ? "text-accentink" : ""}`} aria-label={liked ? "Remove helpful" : "Helpful"} aria-pressed={liked}
      onClick={() => { if (!liked) { setBurst(Date.now()); setTimeout(() => setBurst(0), 650); } onToggle(); }}>
      <span key={burst} className={burst ? "pop" : ""}><Icon name="heart" size={19} filled={liked} /></span>
      {burst > 0 && Array.from({ length: 7 }, (_, k) => {
        const a = (k / 7) * Math.PI * 2;
        return <i key={k} className="spark" style={{ "--x": `${Math.cos(a) * 22}px`, "--y": `${Math.sin(a) * 22}px` } as React.CSSProperties} />;
      })}
    </button>
  );
}
