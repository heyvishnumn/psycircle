import Link from "next/link";

/** Switches between the career pages: mentorship, the research board and jobs. */
export function GrowNav({ at }: { at: "mentorship" | "research" | "jobs" }) {
  const item = (k: "mentorship" | "research" | "jobs", href: string, label: string) => (
    <Link href={href} aria-current={at === k ? "page" : undefined} data-haptic="tick"
      className={at === k ? "chip-on !min-h-9 !px-3.5 !text-sm" : "chip-off !min-h-9 !px-3.5 !text-sm"}>{label}</Link>
  );
  return (
    <div className="flex flex-wrap gap-2">
      {item("mentorship", "/mentorship", "Mentorship")}
      {item("research", "/research", "Research board")}
      {item("jobs", "/jobs", "Jobs")}
    </div>
  );
}
