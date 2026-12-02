import Link from "next/link";
import { Icon } from "./Icon";

export type ExploreKey = "mentorship" | "research" | "jobs" | "library" | "events" | "circles";

/** Everything that lives under Explore, in the order the Explore page shows it. */
export const EXPLORE: { key: ExploreKey; href: string; label: string; short: string; icon: string; blurb: string; tint: string }[] = [
  { key: "mentorship", href: "/mentorship", label: "Mentorship", short: "Mentors", icon: "cap", blurb: "Ask a senior for guidance, or offer to mentor someone newer.", tint: "bg-brand text-onbrand" },
  { key: "research", href: "/research", label: "Research board", short: "Research", icon: "bulb", blurb: "Find collaborators, participants and research assistants.", tint: "bg-c1 text-brandink" },
  { key: "jobs", href: "/jobs", label: "Jobs", short: "Jobs", icon: "briefcase", blurb: "Openings in clinics, schools, NGOs and labs. Internships too.", tint: "bg-c2 text-accentink" },
  { key: "library", href: "/library", label: "Library", short: "Library", icon: "book", blurb: "Papers, tools and reading lists shared by the circle.", tint: "bg-c1 text-brandink" },
  { key: "events", href: "/events", label: "Events", short: "Events", icon: "calendar", blurb: "Webinars, workshops and conferences, in your time zone.", tint: "bg-accent text-onaccent" },
  { key: "circles", href: "/circles", label: "Supervision circles", short: "Circles", icon: "circle", blurb: "Small private groups that meet to talk through cases.", tint: "bg-ink text-brand" },
];

/** Paths that count as "inside Explore", so the menu can light up Explore on them. */
export const EXPLORE_PATHS = ["/explore", ...EXPLORE.map((e) => e.href)];

/**
 * Chip row at the top of every Explore page: a way back to Explore, then a hop to any sibling page.
 * Scrolls sideways on phones so it always stays one line.
 */
export function GrowNav({ at }: { at: ExploreKey }) {
  return (
    <nav aria-label="Explore" className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 sm:-mx-5 sm:px-5">
      <Link href="/explore" data-haptic="tick" className="chip-off shrink-0 gap-1.5 !px-3.5 !text-sm"><Icon name="compass" size={16} />Explore</Link>
      {EXPLORE.map((e) => (
        <Link key={e.key} href={e.href} aria-current={at === e.key ? "page" : undefined} data-haptic="tick"
          className={`${at === e.key ? "chip-on" : "chip-off"} shrink-0 !px-3.5 !text-sm`}>{e.short}</Link>
      ))}
    </nav>
  );
}
export const ExploreNav = GrowNav;
