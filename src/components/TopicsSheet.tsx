"use client";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { Icon } from "./Icon";

export type Topic = { slug: string; name: string };

/** All topics, plus the ones you follow (null while loading), with a follow toggle that updates at once. */
export function useTopics(meId: string) {
  const [topics, setTopics] = useState<Topic[]>([]);
  const [follows, setFollows] = useState<string[] | null>(null);
  useEffect(() => {
    sb().from("topics").select("*").order("name").then(({ data }: { data: Topic[] | null }) => setTopics(data || []));
    sb().from("topic_follows").select("topic").eq("user_id", meId)
      .then(({ data, error }: { data: { topic: string }[] | null; error: unknown }) => setFollows(error ? [] : (data || []).map((d) => d.topic)));
  }, [meId]);
  /** Returns a short message for a toast. */
  const toggleFollow = useCallback(async (slug: string) => {
    const on = !!follows?.includes(slug);
    const name = topics.find((t) => t.slug === slug)?.name || slug;
    setFollows((f) => (on ? (f || []).filter((x) => x !== slug) : [...(f || []), slug]));
    const { error } = on
      ? await sb().from("topic_follows").delete().match({ user_id: meId, topic: slug })
      : await sb().from("topic_follows").insert({ user_id: meId, topic: slug });
    if (error) {
      setFollows((f) => (on ? [...(f || []), slug] : (f || []).filter((x) => x !== slug)));
      return "Couldn't update. Try again";
    }
    return on ? `Unfollowed ${name}` : `Following ${name}`;
  }, [follows, topics, meId]);
  const topicName = useCallback((s: string) => topics.find((t) => t.slug === s)?.name || s, [topics]);
  return { topics, follows, toggleFollow, topicName };
}

/** A pop-up to follow or unfollow topics: tap a topic to flip it. */
export function TopicsSheet({ topics, follows, onToggle, onClose }: { topics: Topic[]; follows: string[]; onToggle: (slug: string) => void; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="Topics you follow" className="slidein max-h-[80vh] w-full max-w-md overflow-hidden rounded-t-3xl bg-surface shadow-lg sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-mist px-5 py-3">
          <div>
            <h2 className="font-bold">Topics you follow</h2>
            <p className="text-[0.8125rem] text-muted">{follows.length ? `${follows.length} followed. Their posts fill your Following feed.` : "Tap topics to follow them."}</p>
          </div>
          <button className="ml-auto grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-cream" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
        </div>
        <div className="flex max-h-[55vh] flex-wrap gap-2 overflow-y-auto p-5">
          {topics.map((t) => {
            const on = follows.includes(t.slug);
            return (
              <button key={t.slug} data-haptic={on ? "soft" : "tick"} aria-pressed={on} onClick={() => onToggle(t.slug)} className={`${on ? "chip-on" : "chip-off"} !min-h-11 !px-4`}>
                <Icon name={on ? "check" : "plus"} size={15} /> {t.name}
              </button>
            );
          })}
        </div>
        <div className="border-t border-mist p-4" style={{ paddingBottom: "calc(1rem + env(safe-area-inset-bottom))" }}>
          <button className="btn-primary w-full" onClick={onClose}>Done</button>
        </div>
      </div>
    </div>
  );
}
