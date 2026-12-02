"use client";
import { EmptyState, TilesLoading } from "@/components/Skeleton";
import Link from "next/link";
import { Icon } from "@/components/Icon";
import { PlanCard, useUpcoming } from "@/components/ScheduledRooms";
import { tzName } from "@/lib/scheduled";

export default function Upcoming() {
  const { list, reload } = useUpcoming(50);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/rooms" aria-label="Back to rooms" className="grid h-11 w-11 place-items-center rounded-full bg-surface"><Icon name="back" /></Link>
        <h1 className="h1">Upcoming rooms</h1>
        <Link href="/rooms/upcoming/new" className="btn-primary ml-auto"><Icon name="plus" size={18} />Schedule</Link>
      </div>
      <p className="muted">Planned voice rooms for journal clubs, supervision circles and Q&amp;As. Times are shown in your time ({tzName()}). Tap Going or Remind me and we&apos;ll alert you 15 minutes before and when it goes live.</p>
      {!list && <TilesLoading label="Loading planned rooms" />}
      {list && list.length === 0 && <EmptyState icon="bell" title="Nothing planned yet" text="Plan a journal club, a Q&A or a case discussion. Members can RSVP and get a reminder before it starts."
        action={{ label: "Schedule a room", icon: "plus", href: "/rooms/upcoming/new" }} />}
      <div className="space-y-3">{(list || []).map((p, i) => <PlanCard key={p.id} plan={p} i={i} onChange={reload} />)}</div>
    </div>
  );
}
