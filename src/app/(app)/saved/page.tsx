"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { useLive, useTablesLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Icon } from "@/components/Icon";
import { LikersSheet } from "@/components/LikersSheet";
import { PostCard, POST_SELECT, type Post } from "@/components/PostCard";
import { ReportDialog } from "@/components/ReportDialog";
import { useTopics } from "@/components/TopicsSheet";

/** Your saved posts, newest save first. Only you can see this list. */
export default function Saved() {
  const { me } = useAuth();
  const { topicName } = useTopics(me!.id);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [toast, setToast] = useState("");
  const [report, setReport] = useState<{ user: string; post: string } | null>(null);
  const [likersOf, setLikersOf] = useState<{ id: string; kind: "likes" | "helpful" } | null>(null);
  const closeLikers = useCallback(() => setLikersOf(null), []);

  const load = useCallback(async () => {
    const { data } = await sb().from("saved_posts").select(`created_at, post:posts(${POST_SELECT})`).eq("user_id", me!.id).order("created_at", { ascending: false }).limit(100);
    // A post you can no longer see (deleted, or you and the author blocked each other) comes back empty: skip it.
    setPosts(((data || []) as unknown as { post: Post | null }[]).map((d) => d.post).filter((p): p is Post => !!p));
  }, [me]);
  useEffect(() => { load(); }, [load]);
  useLive(load);
  // Likes, Helpful marks and comments from anyone show up without a refresh.
  useTablesLive(["post_likes", "post_helpful", "comments"], load);

  const showToast = (m: string) => { setToast(m); setTimeout(() => setToast((t) => (t === m ? "" : t)), 2200); };
  const share = async (p: Post) => {
    const url = `${location.origin}/feed#${p.id}`;
    try { if (navigator.share) await navigator.share({ title: "PsyHuddle", text: p.body.slice(0, 100), url }); else { await navigator.clipboard.writeText(url); showToast("Link copied"); } } catch { /* cancelled */ }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Link href={`/u/${me!.username}`} className="grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-surface" aria-label="Back to profile"><Icon name="back" /></Link>
        <div>
          <h1 className="font-display text-2xl font-extrabold tracking-tight">Saved</h1>
          <p className="text-[13px] text-muted">Only you can see what you save.</p>
        </div>
      </div>
      {posts === null && <p className="muted px-1">Loading…</p>}
      {posts?.length === 0 && (
        <div className="card py-10 text-center">
          <div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><Icon name="bookmark" size={26} /></div>
          <div className="font-bold">Nothing saved yet</div>
          <p className="muted">Tap the bookmark on any post to keep it here.</p>
          <Link href="/feed" className="btn-primary mx-auto mt-4 w-fit px-6">Go to the feed</Link>
        </div>
      )}
      <div className="space-y-3">
        {posts?.map((p, i) => (
          <PostCard key={p.id} p={p} me={me!} index={i} topicName={topicName} onChanged={load}
            onUnsaved={(id) => setPosts((ps) => (ps || []).filter((x) => x.id !== id))}
            onReport={(user, post) => setReport({ user, post })} onShare={share}
            onPeople={(id, kind) => setLikersOf({ id, kind })} onToast={showToast} />
        ))}
      </div>
      {likersOf && <LikersSheet postId={likersOf.id} kind={likersOf.kind} onClose={closeLikers} />}
      {toast && <div style={{ bottom: "calc(6.5rem + env(safe-area-inset-bottom))" }} className="slidein fixed inset-x-0 z-50 mx-auto w-fit rounded-full bg-ink px-4 py-2 text-sm font-semibold text-cream shadow-pop md:!bottom-8">{toast}</div>}
      {report && <ReportDialog userId={report.user} postId={report.post} onClose={() => setReport(null)} />}
    </div>
  );
}
