"use client";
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
      {list && list.length === 0 && (
        <div className="card py-10 text-center"><div className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full bg-brand text-onbrand"><Icon name="bell" size={26} /></div>
          <div className="font-bold">Nothing planned yet</div><p className="muted">Schedule a room and your colleagues can RSVP.</p></div>
      )}
      <div className="space-y-3">{(list || []).map((p, i) => <PlanCard key={p.id} plan={p} i={i} onChange={reload} />)}</div>
    </div>
  );
}
