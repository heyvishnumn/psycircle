"use client";
import Link from "next/link";
import { EXPLORE } from "@/components/GrowNav";
import { Icon } from "@/components/Icon";

/** One home for everything beyond the five main tabs: mentors, research, jobs, library, events and circles. */
export default function Explore() {
  return (
    <div className="space-y-4">
      <div>
        <h1 className="h1">Explore</h1>
        <p className="muted">Grow your career, keep learning, and meet in smaller groups.</p>
      </div>
      <ul className="grid gap-3 min-[420px]:grid-cols-2">
        {EXPLORE.map((e, i) => (
          <li key={e.key} className="rise" style={{ "--i": i } as React.CSSProperties}>
            <Link href={e.href} data-haptic="tick" className="tap card flex h-full items-start gap-3.5 transition hover:brightness-[0.98] min-[420px]:flex-col min-[420px]:gap-3">
              <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl ${e.tint}`}><Icon name={e.icon} size={24} /></span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1 font-display text-lg font-extrabold leading-tight tracking-tight">{e.label}<Icon name="arrow" size={18} className="ml-auto text-muted min-[420px]:hidden" /></span>
                <span className="mt-0.5 block text-sm leading-snug text-muted">{e.blurb}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
