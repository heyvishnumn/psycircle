"use client";
import { PostsLoading } from "@/components/Skeleton";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive, useTablesLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Icon } from "@/components/Icon";
import { LikersSheet } from "@/components/LikersSheet";
import { PostCard, POST_SELECT, type Post } from "@/components/PostCard";
import { ReportDialog } from "@/components/ReportDialog";
import { useTopics } from "@/components/TopicsSheet";
import { toast } from "@/lib/toast";

/** One post on its own, with its comments open. Opened from search and from post links. */
export default function PostPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const { topicName } = useTopics(me!.id);
  const [post, setPost] = useState<Post | null | undefined>(undefined);
  const [report, setReport] = useState<{ user: string; post: string } | null>(null);
  const [likersOf, setLikersOf] = useState<{ id: string; kind: "likes" | "helpful" } | null>(null);
  const closeLikers = useCallback(() => setLikersOf(null), []);

  const load = useCallback(async () => {
    // A deleted post, or one between members who blocked each other, comes back empty.
    const { data } = await sb().from("posts").select(POST_SELECT).eq("id", id).maybeSingle();
    setPost((data as Post | null) || null);
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useLive(load);
  useTablesLive(["post_likes", "post_helpful", "comments", "poll_options"], load);

  const share = async (p: Post) => {
    const url = `${location.origin}/posts/${p.id}`;
    try { if (navigator.share) await navigator.share({ title: "PsyHuddle", text: p.body.slice(0, 100), url }); else { await navigator.clipboard.writeText(url); toast("Link copied"); } } catch { /* cancelled */ }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <button onClick={() => (history.length > 1 ? router.back() : router.push("/feed"))} className="grid h-11 w-11 place-items-center rounded-full text-ink hover:bg-surface" aria-label="Back"><Icon name="back" /></button>
        <h1 className="font-display text-2xl font-extrabold tracking-tight">Post</h1>
      </div>
      {post === undefined && <PostsLoading n={1} />}
      {post === null && (
        <div className="card py-10 text-center">
          <div className="font-bold">This post isn&apos;t available</div>
          <p className="muted">It may have been deleted.</p>
          <Link href="/feed" className="btn-primary mx-auto mt-4 w-fit px-6">Go to the feed</Link>
        </div>
      )}
      {post && (
        <PostCard p={post} me={me!} topicName={topicName} onChanged={() => { load(); }} startOpen
          onTopic={(slug) => router.push(`/feed?topic=${slug}`)}
          onReport={(user, p) => setReport({ user, post: p })} onShare={share}
          onPeople={(pid, kind) => setLikersOf({ id: pid, kind })} onToast={(t) => toast(t)} />
      )}
      {likersOf && <LikersSheet postId={likersOf.id} kind={likersOf.kind} onClose={closeLikers} />}
      {report && <ReportDialog userId={report.user} postId={report.post} onClose={() => setReport(null)} />}
    </div>
  );
}
