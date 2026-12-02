"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { friendlyError, toast } from "@/lib/toast";
import { sb } from "@/lib/supabase";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { Verified } from "./Verified";
import { Icon } from "./Icon";
import { Poll } from "./Poll";
import { postCard, ShareCardSheet } from "./ShareCardSheet";
import { displayName, timeAgo, type Profile } from "@/lib/types";

export type PollOption = { id: string; position: number; label: string; votes: number };
export type Comment = { id: string; body: string; created_at: string; author: Profile };
export type Post = {
  id: string; body: string; topic: string; created_at: string; author: Profile; comments: Comment[];
  post_likes: { user_id: string }[];
  post_helpful?: { user_id: string }[];
  /** Only ever holds your own save (saves are private), so non-empty means "saved by me". */
  saved_posts?: { user_id: string }[];
  /** Polls (SQL 032): when the poll closes, its choices with totals, and only ever your own vote. */
  poll_closes_at?: string | null;
  poll_options?: PollOption[];
  poll_votes?: { option_id: string; user_id: string }[];
};

/** Everything the feed and the Saved list ask for in one go. */
export const POST_SELECT = "*, author:profiles!posts_author_fkey(*), comments(*, author:profiles!comments_author_fkey(*)), post_likes(user_id), post_helpful(user_id), saved_posts(user_id), poll_options(id, position, label, votes), poll_votes(option_id, user_id)";

type Props = {
  p: Post; me: Profile; index?: number; topicName: (slug: string) => string;
  onChanged: () => unknown; onTopic?: (slug: string) => void; onReport: (userId: string, postId: string) => void;
  onShare: (p: Post) => void; onPeople: (postId: string, kind: "likes" | "helpful") => void; onToast: (msg: string) => void;
  /** Called after unsaving, so the Saved list can drop the post at once. */
  onUnsaved?: (postId: string) => void;
  /** Show the comments straight away (the single-post page). */
  startOpen?: boolean;
};

export function PostCard({ p, me, index = 0, topicName, onChanged, onTopic, onReport, onShare, onPeople, onToast, onUnsaved, startOpen = false }: Props) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState(startOpen);
  const [picture, setPicture] = useState(false);
  const [reply, setReply] = useState("");
  // Optimistic state: the button and count change the moment you tap. Writes go out one after another
  // (so a quick like-unlike can't arrive out of order), and the card only takes the server's numbers
  // again once nothing of yours is still on its way. If a write fails, that tap is undone.
  const server = {
    liked: p.post_likes.some((l) => l.user_id === me.id), likes: p.post_likes.length,
    helped: (p.post_helpful || []).some((h) => h.user_id === me.id), helpful: (p.post_helpful || []).length,
    saved: (p.saved_posts || []).some((s) => s.user_id === me.id),
  };
  const [s, setRaw] = useState(server);
  const cur = useRef(s);
  const setS = (v: typeof server) => { cur.current = v; setRaw(v); };
  const pending = useRef(0);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const key = JSON.stringify(server);
  const latest = useRef(key);
  latest.current = key;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (!pending.current) setS(JSON.parse(key)); }, [key]);
  const mine = p.author.id === me.id || me.is_admin;

  const react = (kind: "like" | "helpful") => {
    const like = kind === "like";
    const was = like ? cur.current.liked : cur.current.helped;
    const flip = (c: typeof server, on: boolean) => like
      ? { ...c, liked: on, likes: Math.max(0, c.likes + (on ? 1 : -1)) }
      : { ...c, helped: on, helpful: Math.max(0, c.helpful + (on ? 1 : -1)) };
    setS(flip(cur.current, !was));
    pending.current++;
    const table = like ? "post_likes" : "post_helpful";
    queue.current = queue.current.then(async () => {
      const { error } = was
        ? await sb().from(table).delete().match({ post_id: p.id, user_id: me.id })
        : await sb().from(table).insert({ post_id: p.id, user_id: me.id });
      // 23505: it was already there (e.g. tapped on two devices). That still means "on".
      if (error && error.code !== "23505") {
        setS(flip(cur.current, was));
        onToast("Couldn't update. Try again");
      }
    }).finally(() => {
      pending.current--;
      if (pending.current) return;
      // Reload, then take the server's view (it may also include other people's taps meanwhile).
      Promise.resolve(onChanged()).then(() => setTimeout(() => { if (!pending.current) setS(JSON.parse(latest.current)); }, 60));
    });
  };

  const save = async () => {
    const was = cur.current.saved;
    setS({ ...cur.current, saved: !was });
    const { error } = was
      ? await sb().from("saved_posts").delete().match({ post_id: p.id, user_id: me.id })
      : await sb().from("saved_posts").insert({ post_id: p.id, user_id: me.id });
    if (error) { setS({ ...cur.current, saved: was }); onToast("Couldn't update. Try again"); return; }
    onToast(was ? "Removed from Saved" : "Saved. Find it on your profile");
    if (was) onUnsaved?.(p.id);
    onChanged();
  };

  return (
    <article id={p.id} className="rise card !rounded-[28px] !p-[18px]" style={{ "--i": index } as React.CSSProperties}>
      <div className="flex items-start gap-2.5">
        <Link href={`/u/${p.author.username}`} aria-label={displayName(p.author)} className="shrink-0"><Avatar p={p.author} size={44} /></Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-base">
            <Link href={`/u/${p.author.username}`} className="font-bold hover:underline">{displayName(p.author)}</Link>
            <Verified p={p.author} />
            <Badge role={p.author.role} team={p.author.team_title} />
            <span className="text-[0.8125rem] text-muted">{timeAgo(p.created_at)}</span>
          </div>
          <div className="flex min-w-0 items-center gap-1.5 text-[0.8125rem] text-muted">
            {onTopic
              ? <button className="-my-1 shrink-0 py-1 font-bold text-brandink hover:underline" onClick={() => onTopic(p.topic)}>#{topicName(p.topic)}</button>
              : <span className="shrink-0 font-bold text-brandink">#{topicName(p.topic)}</span>}
            {p.author.headline && <><span aria-hidden>·</span><span className="line-clamp-1">{p.author.headline}</span></>}
          </div>
        </div>
        <div className="relative -mr-1.5 -mt-1">
          <button className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink" aria-label="More" onClick={() => setMenu(!menu)}><Icon name="more" size={20} /></button>
          {menu && (
            <div className="menu w-44">
              <button onClick={() => { setMenu(false); save(); }}>{s.saved ? "Remove from Saved" : "Save post"}</button>
              <button onClick={() => { setMenu(false); onShare(p); }}>Share link</button>
              {mine && p.poll_closes_at && new Date(p.poll_closes_at).getTime() > Date.now() && (
                <button onClick={async () => { setMenu(false); if (!confirm("End this poll now? The totals so far become final.")) return;
                  const { error } = await sb().rpc("poll_end", { p_post: p.id });
                  if (error) toast.error(friendlyError(error, "end the poll")); else { toast.ok("Poll ended"); onChanged(); } }}>End poll now</button>
              )}
              {/* Only your own posts can leave the app as a picture. */}
              {p.author.id === me.id && <button onClick={() => { setMenu(false); setPicture(true); }}>Share as picture</button>}
              {mine
                ? <button className="text-danger" onClick={async () => { setMenu(false); if (confirm("Delete this post?")) { await sb().from("posts").delete().eq("id", p.id); onUnsaved?.(p.id); onChanged(); } }}>Delete post</button>
                : <button className="text-danger" onClick={() => { setMenu(false); onReport(p.author.id, p.id); }}>Report</button>}
            </div>
          )}
        </div>
      </div>
      <p className="mb-3 mt-3 whitespace-pre-wrap text-base leading-relaxed text-ink">{p.body}</p>
      {p.poll_closes_at && (p.poll_options?.length || 0) > 0 && <Poll p={p} me={me} onChanged={onChanged} />}
      <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink">
        <span className={`flex h-10 items-center gap-1.5 rounded-full px-3.5 transition-colors ${s.liked ? "bg-brand" : "bg-cream"}`}>
          <BurstButton on={s.liked} icon="heart" label="Like" onLabel="Unlike" onToggle={() => react("like")} />
          {s.likes > 0 && <button className="min-h-8 hover:underline" aria-label={`${s.likes} ${s.likes === 1 ? "like" : "likes"}. See who`} onClick={() => onPeople(p.id, "likes")}>{s.likes}</button>}
        </span>
        <span className={`flex h-10 items-center gap-1.5 rounded-full px-3.5 transition-colors ${s.helped ? "bg-accent text-onaccent" : "bg-cream"}`}>
          <BurstButton on={s.helped} icon="bulb" label="Mark as helpful" onLabel="Remove helpful" text="Helpful" onToggle={() => react("helpful")} />
          {s.helpful > 0 && <button className="min-h-8 hover:underline" aria-label={`${s.helpful} found this helpful. See who`} onClick={() => onPeople(p.id, "helpful")}>{s.helpful}</button>}
        </span>
        <button className="tap flex h-10 items-center gap-1.5 rounded-full bg-cream px-3.5" aria-label={`Comments${p.comments.length ? `, ${p.comments.length}` : ""}`} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="comment" size={19} />{p.comments.length > 0 && p.comments.length}</button>
        <button className="tap hidden h-11 w-11 place-items-center rounded-full bg-cream min-[420px]:grid" aria-label="Share" onClick={() => onShare(p)}><Icon name="share" size={19} /></button>
        <SaveButton saved={s.saved} onToggle={save} />
      </div>
      {picture && <ShareCardSheet target={postCard(p, me, topicName(p.topic))} onClose={() => setPicture(false)} />}
      {open && (
        <div className="slidein mt-3 space-y-3">
          {[...p.comments].sort((a, b) => a.created_at.localeCompare(b.created_at)).map((c) => (
            <div key={c.id} className="flex gap-2">
              <Link href={`/u/${c.author.username}`}><Avatar p={c.author} size={30} /></Link>
              <div className="min-w-0">
                <div className="rounded-[18px] rounded-tl-md bg-cream px-3.5 py-2 text-[0.9375rem]">
                  <Link href={`/u/${c.author.username}`} className="font-semibold">{displayName(c.author)}</Link>
                  <p className="whitespace-pre-wrap text-ink2">{c.body}</p>
                </div>
                <div className="mt-0.5 px-2 text-xs text-muted">{timeAgo(c.created_at)}</div>
              </div>
            </div>
          ))}
          <form className="flex items-center gap-2" onSubmit={async (e) => {
            e.preventDefault(); const b = reply.trim(); if (!b) return;
            const { error } = await sb().from("comments").insert({ post_id: p.id, author: me.id, body: b });
            if (error) { toast.error(friendlyError(error, "post your comment")); return; }
            setReply(""); onChanged();
          }}>
            <Avatar p={me} size={30} />
            <input className="min-w-0 flex-1 rounded-full border-[1.5px] border-mist bg-surface px-4 py-2 text-base text-ink outline-none placeholder:text-muted focus:border-brandink" placeholder="Write a comment…" value={reply} onChange={(e) => setReply(e.target.value)} />
            <button data-haptic="send" className="tap grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand text-onbrand disabled:opacity-40" disabled={!reply.trim()} aria-label="Send"><Icon name="send" size={16} /></button>
          </form>
        </div>
      )}
    </article>
  );
}

/** Heart or bulb that bursts into small sparks when switched on. Sparks and the pop are skipped when
 *  animations are off (Settings) or the device asks for reduced motion; see globals.css. */
function BurstButton({ on, icon, label, onLabel, text, onToggle }: { on: boolean; icon: string; label: string; onLabel: string; text?: string; onToggle: () => void }) {
  const [burst, setBurst] = useState(0);
  return (
    <button data-haptic={on ? "soft" : "tick"} className={`relative flex min-h-8 items-center gap-1.5 ${on && icon === "heart" ? "text-accentink" : ""}`} aria-label={on ? onLabel : label} aria-pressed={on}
      onClick={() => { if (!on) { setBurst(Date.now()); setTimeout(() => setBurst(0), 650); } onToggle(); }}>
      <span key={burst} className={burst ? "pop" : ""}><Icon name={icon} size={19} filled={on && icon === "heart"} /></span>
      {text && <span className="hidden min-[380px]:inline">{text}</span>}
      {burst > 0 && Array.from({ length: 7 }, (_, k) => {
        const a = (k / 7) * Math.PI * 2;
        return <i key={k} className={`spark ${icon === "bulb" ? "spark-lime" : ""}`} style={{ "--x": `${Math.cos(a) * 22}px`, "--y": `${Math.sin(a) * 22}px` } as React.CSSProperties} />;
      })}
    </button>
  );
}

/** Bookmark that drops in when you save. */
function SaveButton({ saved, onToggle }: { saved: boolean; onToggle: () => void }) {
  const [anim, setAnim] = useState(0);
  return (
    <button data-haptic={saved ? "soft" : "tick"} aria-pressed={saved} aria-label={saved ? "Remove from Saved" : "Save post"}
      className={`tap ml-auto grid h-10 w-10 place-items-center rounded-full transition-colors ${saved ? "bg-ink text-brand" : "bg-cream"}`}
      onClick={() => { if (!saved) { setAnim(Date.now()); setTimeout(() => setAnim(0), 500); } onToggle(); }}>
      <span key={anim} className={anim ? "drop" : ""}><Icon name="bookmark" size={19} filled={saved} /></span>
    </button>
  );
}
