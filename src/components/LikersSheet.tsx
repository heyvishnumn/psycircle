"use client";
import { RowsLoading } from "./Skeleton";
import { Icon } from "./Icon";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { displayName, type Profile } from "@/lib/types";

/** A pop-up list of everyone who liked a post, or marked it helpful. */
export function LikersSheet({ postId, kind = "likes", onClose }: { postId: string; kind?: "likes" | "helpful"; onClose: () => void }) {
  const title = kind === "helpful" ? "Found this helpful" : "Liked by";
  const [people, setPeople] = useState<Profile[] | null>(null);
  useEffect(() => {
    sb().from(kind === "helpful" ? "post_helpful" : "post_likes").select("profiles!inner(*)").eq("post_id", postId)
      .then(({ data }: { data: { profiles: Profile }[] | null }) => setPeople((data || []).map((d) => d.profiles)));
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [postId, kind, onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label={title} className="max-h-[75vh] w-full max-w-md overflow-hidden rounded-t-3xl bg-surface shadow-lg sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-mist px-5 py-3">
          <h2 className="font-bold">{title}</h2>
          <button className="ml-auto grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink" aria-label="Close" onClick={onClose}><Icon name="x" size={20} /></button>
        </div>
        <div className="max-h-[60vh] divide-y divide-mist/70 overflow-y-auto px-2">
          {people === null && <RowsLoading n={3} card={false} button={false} label="Loading" />}
          {people?.length === 0 && <p className="px-3 py-4 text-sm text-muted">No one yet.</p>}
          {people?.map((p) => (
            <Link key={p.id} href={`/u/${p.username}`} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 hover:bg-cream" onClick={onClose}>
              <Avatar p={p} size={40} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 truncate text-sm font-semibold">{displayName(p)} <Badge role={p.role} team={p.team_title} /></div>
                {p.headline && <div className="truncate text-xs text-muted">{p.headline}</div>}
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
