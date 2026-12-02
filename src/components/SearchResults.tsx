"use client";
import Link from "next/link";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { Verified } from "./Verified";
import { Icon } from "./Icon";
import { LibIcon, kindLabel } from "./Library";
import { DateBlock } from "./Events";
import { displayName, timeAgo, type Profile } from "@/lib/types";
import { whenText, type PsyEvent } from "@/lib/events";
import { TYPE_LABEL, placeText, type Job } from "@/lib/jobs";
import { marks, snippet, type ResourceHit, type Topic } from "@/lib/search";
import type { Post } from "./PostCard";

/** Text with the searched words picked out. */
export function Hl({ text, q }: { text: string; q: string }) {
  return <>{marks(text, q).map((m, i) => m.hit ? <mark key={i} className="rounded-sm bg-brand/70 text-ink">{m.t}</mark> : <span key={i}>{m.t}</span>)}</>;
}

const row = "tap flex min-h-14 items-center gap-3 rounded-2xl px-2 py-2 transition hover:bg-cream";

export function PersonHit({ p, q, mentor, onGo }: { p: Profile; q: string; mentor?: boolean; onGo?: () => void }) {
  const sub = p.headline || [p.city, p.country].filter(Boolean).join(", ");
  return (
    <Link href={`/u/${p.username}`} onClick={onGo} className={row}>
      <Avatar p={p} size={44} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold"><Hl text={displayName(p)} q={q} /> <Verified p={p} /> <span className="text-sm font-normal text-muted">@{p.username}</span></div>
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-muted">
          <Badge role={p.role} team={p.team_title} />
          {mentor && <span className="shrink-0 rounded-full bg-c2 px-2 py-px font-bold text-[#7A2A14]">Mentor</span>}
          {sub && <span className="truncate"><Hl text={sub} q={q} /></span>}
        </div>
      </div>
    </Link>
  );
}

export function TopicHit({ t, q, following, onToggle, onGo }: { t: Topic; q: string; following?: boolean; onToggle?: () => void; onGo?: () => void }) {
  return (
    <div className="flex items-center gap-1">
      <Link href={`/feed?topic=${t.slug}`} onClick={onGo} className={`${row} min-w-0 flex-1`}>
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-brand font-display text-xl font-extrabold text-onbrand" aria-hidden>#</span>
        <div className="min-w-0">
          <div className="truncate font-semibold"><Hl text={t.name} q={q} /></div>
          <div className="text-xs text-muted">{following ? "You follow this topic" : "Topic · see its posts"}</div>
        </div>
      </Link>
      {onToggle && (
        <button data-haptic={following ? "soft" : "tick"} aria-pressed={following} onClick={onToggle}
          className={`${following ? "chip-on" : "chip-off"} !min-h-10 shrink-0 !px-3 !text-sm`}>
          <Icon name={following ? "check" : "plus"} size={14} />{following ? "Following" : "Follow"}
        </button>
      )}
    </div>
  );
}

export function PostHit({ p, q, onGo }: { p: Post; q: string; onGo?: () => void }) {
  return (
    <Link href={`/posts/${p.id}`} onClick={onGo} className={`${row} !items-start`}>
      <Avatar p={p.author} size={36} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm"><span className="font-semibold">{displayName(p.author)}</span> <span className="text-muted">· {timeAgo(p.created_at)}</span></div>
        <div className="line-clamp-2 text-[0.875rem] text-ink2"><Hl text={snippet(p.body, q)} q={q} /></div>
      </div>
    </Link>
  );
}

export function ResourceHitRow({ r, q, onGo }: { r: ResourceHit; q: string; onGo?: () => void }) {
  return (
    <Link href={`/library?r=${r.id}`} onClick={onGo} className={row}>
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-soft text-ink" aria-hidden><LibIcon name="book" size={20} /></span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold"><Hl text={r.title} q={q} /></div>
        <div className="truncate text-xs text-muted">{kindLabel(r.kind)}{r.description ? <> · <Hl text={r.description} q={q} /></> : null}</div>
      </div>
    </Link>
  );
}

export function EventHit({ e, q, onGo }: { e: PsyEvent; q: string; onGo?: () => void }) {
  return (
    <Link href={`/events/${e.id}`} onClick={onGo} className={row}>
      <span className="origin-left scale-[.72] -mr-4 -my-3"><DateBlock iso={e.starts_at} /></span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold"><Hl text={e.title} q={q} /></div>
        <div className="truncate text-xs text-muted">{whenText(e)}</div>
      </div>
    </Link>
  );
}

export function JobHit({ j, q, onGo }: { j: Job; q: string; onGo?: () => void }) {
  return (
    <Link href={`/jobs/${j.id}`} onClick={onGo} className={row}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand text-onbrand"><Icon name="briefcase" size={19} /></span>
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold"><Hl text={j.title} q={q} /> · <Hl text={j.organisation} q={q} /></div>
        <div className="truncate text-xs text-muted">{TYPE_LABEL[j.job_type]} · {placeText(j)}</div>
      </div>
    </Link>
  );
}
