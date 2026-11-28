"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { ReportDialog } from "@/components/ReportDialog";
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

  const load = useCallback(async () => {
    let q = sb().from("posts").select("*, author:profiles!posts_author_fkey(*), comments(*, author:profiles!comments_author_fkey(*)), post_likes(user_id)").order("created_at", { ascending: false }).limit(50);
    if (filter) q = q.eq("topic", filter);
    const { data } = await q;
    setPosts((data || []) as Post[]);
  }, [filter]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    sb().from("topics").select("*").order("name").then(({ data }: { data: Topic[] | null }) => setTopics(data || []));
    sb().rpc("end_stale_rooms").then(() => sb().from("rooms").select("id,title,host:profiles!rooms_host_fkey(*),room_participants(user_id,last_seen)").eq("live", true).eq("is_private", false).order("created_at", { ascending: false }).limit(3)
      .then(({ data }: { data: Room[] | null }) => setRooms(data || [])));
  }, []);

  const topicName = (s: string) => topics.find((t) => t.slug === s)?.name || s;

  return (
    <div className="grid gap-5 md:grid-cols-[1fr_260px]">
      <div className="space-y-4">
        {rooms.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-1">
            {rooms.map((r) => (
              <Link key={r.id} href={`/rooms/${r.id}`} className="min-w-56 rounded-2xl bg-ink p-3 text-cream">
                <div className="flex items-center gap-2 text-xs"><span className="h-2 w-2 animate-pulse rounded-full bg-coral" />LIVE · {r.room_participants.filter((p) => Date.now() - new Date(p.last_seen).getTime() < 90000).length} listening</div>
                <div className="mt-1 font-semibold">{r.title}</div>
                <div className="text-xs text-cream/60">Hosted by {displayName(r.host)}</div>
              </Link>
            ))}
          </div>
        )}
        <form className="card space-y-3" onSubmit={async (e) => {
          e.preventDefault(); if (!body.trim()) return;
          const { error } = await sb().from("posts").insert({ author: me!.id, body: body.trim(), topic });
          if (!error) { setBody(""); load(); }
        }}>
          <div className="flex gap-3">
            <Avatar p={me!} />
            <textarea className="input min-h-20 flex-1" placeholder="Share an insight, question or event with the community…" value={body} onChange={(e) => setBody(e.target.value)} maxLength={5000} />
          </div>
          <p className="text-xs text-ink/50">Please don&apos;t post case details or anything that could identify a client.</p>
          <div className="flex items-center gap-2">
            <select className="input w-auto" value={topic} onChange={(e) => setTopic(e.target.value)}>{topics.map((t) => <option key={t.slug} value={t.slug}>{t.name}</option>)}</select>
            <button className="btn-primary ml-auto" disabled={!body.trim()}>Post</button>
          </div>
        </form>

        {posts.length === 0 && <div className="card text-center muted">No posts yet. Be the first to start a conversation.</div>}
        {posts.map((p) => {
          const liked = p.post_likes.some((l) => l.user_id === me!.id);
          return (
            <article key={p.id} id={p.id} className="card">
              <div className="flex items-start gap-3">
                <Link href={`/u/${p.author.username}`}><Avatar p={p.author} /></Link>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={`/u/${p.author.username}`} className="font-semibold hover:underline">{displayName(p.author)}</Link>
                    <Badge role={p.author.role} />
                  </div>
                  <div className="text-xs text-ink/50">{timeAgo(p.created_at)} · <button className="underline" onClick={() => setFilter(p.topic)}>{topicName(p.topic)}</button></div>
                </div>
                {p.author.id === me!.id || me!.is_admin ? (
                  <button className="text-xs text-ink/50 hover:text-red-600" onClick={async () => { if (confirm("Delete this post?")) { await sb().from("posts").delete().eq("id", p.id); load(); } }}>Delete</button>
                ) : (
                  <button className="text-xs text-ink/50 hover:text-red-600" onClick={() => setReport({ user: p.author.id, post: p.id })}>Report</button>
                )}
              </div>
              <p className="mt-3 whitespace-pre-wrap text-[15px] leading-relaxed">{p.body}</p>
              <div className="mt-3 flex gap-4 border-t border-mist pt-2 text-sm">
                <button className={liked ? "font-semibold text-coral" : ""} onClick={async () => {
                  if (liked) await sb().from("post_likes").delete().match({ post_id: p.id, user_id: me!.id });
                  else await sb().from("post_likes").insert({ post_id: p.id, user_id: me!.id });
                  load();
                }}>♥ {p.post_likes.length || ""} Helpful</button>
                <button onClick={() => setOpen({ ...open, [p.id]: !open[p.id] })}>💬 {p.comments.length || ""} Comments</button>
              </div>
              {open[p.id] && (
                <div className="mt-3 space-y-3">
                  {p.comments.sort((a, b) => a.created_at.localeCompare(b.created_at)).map((c) => (
                    <div key={c.id} className="flex gap-2">
                      <Avatar p={c.author} size={30} />
                      <div className="flex-1 rounded-xl bg-cream px-3 py-2 text-sm">
                        <Link href={`/u/${c.author.username}`} className="font-semibold">{displayName(c.author)}</Link> <span className="text-xs text-ink/40">{timeAgo(c.created_at)}</span>
                        <p className="whitespace-pre-wrap">{c.body}</p>
                      </div>
                    </div>
                  ))}
                  <form className="flex gap-2" onSubmit={async (e) => {
                    e.preventDefault(); const b = (reply[p.id] || "").trim(); if (!b) return;
                    await sb().from("comments").insert({ post_id: p.id, author: me!.id, body: b });
                    setReply({ ...reply, [p.id]: "" }); load();
                  }}>
                    <input className="input" placeholder="Write a comment…" value={reply[p.id] || ""} onChange={(e) => setReply({ ...reply, [p.id]: e.target.value })} />
                    <button className="btn-primary">Send</button>
                  </form>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <aside className="space-y-3">
        <div className="card">
          <div className="label">Topics</div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => setFilter("")} className={`rounded-full px-3 py-1 text-xs ${!filter ? "bg-ink text-cream" : "bg-cream"}`}>All</button>
            {topics.map((t) => <button key={t.slug} onClick={() => setFilter(t.slug)} className={`rounded-full px-3 py-1 text-xs ${filter === t.slug ? "bg-ink text-cream" : "bg-cream"}`}>{t.name}</button>)}
          </div>
        </div>
        <Link href="/network?tab=invite" className="card block hover:border-ink"><div className="font-semibold">Invite colleagues</div><p className="muted">Share your personal invite link.</p></Link>
      </aside>
      {report && <ReportDialog userId={report.user} postId={report.post} onClose={() => setReport(null)} />}
    </div>
  );
}
