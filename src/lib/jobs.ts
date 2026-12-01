// Shared labels and helpers for the Jobs board.
import type { Profile, Role } from "./types";

export type JobType = "full_time" | "part_time" | "contract" | "internship" | "research_assistant" | "fellowship" | "volunteer";
export type Workplace = "on_site" | "hybrid" | "remote";
export type ApplyHow = "message" | "link" | "email";

export type Job = {
  id: string; poster: string; title: string; organisation: string; job_type: JobType; workplace: Workplace;
  city: string | null; country: string | null; open_to: Role[]; experience: string | null; qualifications: string | null;
  pay: string | null; description: string; apply_how: ApplyHow; apply_link: string | null; apply_email: string | null;
  closes_on: string | null; open: boolean; hidden: boolean; created_at: string; updated_at: string;
  p?: Profile;
};

export const JOB_SELECT = "*, p:profiles!job_posts_poster_fkey(*)";

export const TYPE_LABEL: Record<JobType, string> = {
  full_time: "Full-time", part_time: "Part-time", contract: "Contract or freelance", internship: "Internship",
  research_assistant: "Research assistant", fellowship: "Fellowship or traineeship", volunteer: "Volunteer",
};
/** Shorter names for the filter chips. */
export const TYPE_SHORT: Record<JobType, string> = {
  full_time: "Full-time", part_time: "Part-time", contract: "Contract", internship: "Internships",
  research_assistant: "Research assistant", fellowship: "Fellowships", volunteer: "Volunteer",
};
export const TYPE_TONE: Record<JobType, string> = {
  full_time: "bg-brand text-onbrand", part_time: "bg-[#E3EBC9] text-ink", contract: "bg-soft text-ink2",
  internship: "bg-[#FFE7A3] text-[#5C4300]", research_assistant: "bg-c2 text-[#7A2A14]",
  fellowship: "bg-accent/15 text-accentink", volunteer: "bg-soft text-ink2",
};
export const WORKPLACE_LABEL: Record<Workplace, string> = { on_site: "On-site", hybrid: "Hybrid", remote: "Remote" };

/** Who an opening suits, in plain words (matches the member badges). */
export const OPEN_TO_LABEL: Record<Role, string> = {
  registered: "Registered psychologists", unregistered: "Psychology professionals", researcher: "Researchers", student: "Students",
};

export const JOB_REPORT_REASONS = [
  "Fake or scam", "Asks applicants to pay", "Not related to psychology", "Misleading pay or details",
  "Discriminatory", "Already filled or out of date", "Other",
];

const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const today = todayStr;

/** True once the poster closed it or its closing date has passed. */
export const isClosed = (j: Job) => !j.open || (!!j.closes_on && j.closes_on < todayStr());

export const placeText = (j: Job) => {
  const where = [j.city, j.country].filter(Boolean).join(", ");
  if (j.workplace === "remote") return where ? `Remote (${where})` : "Remote";
  return `${WORKPLACE_LABEL[j.workplace]} · ${where}`;
};

export const dateText = (d: string) =>
  new Date(d + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: new Date(d + "T00:00").getFullYear() === new Date().getFullYear() ? undefined : "numeric" });

/** "Closes in 3 days", "Closes today", "Closed 2 Dec" and so on. */
export function closingText(j: Job) {
  if (!j.open) return "Closed by poster";
  if (!j.closes_on) return null;
  const days = Math.round((new Date(j.closes_on + "T00:00").getTime() - new Date(todayStr() + "T00:00").getTime()) / 86400e3);
  if (days < 0) return `Closed ${dateText(j.closes_on)}`;
  if (days === 0) return "Closes today";
  if (days === 1) return "Closes tomorrow";
  if (days <= 7) return `Closes in ${days} days`;
  return `Apply by ${dateText(j.closes_on)}`;
}

export const closingSoon = (j: Job) => {
  if (isClosed(j) || !j.closes_on) return false;
  return new Date(j.closes_on + "T00:00").getTime() - new Date(todayStr() + "T00:00").getTime() <= 7 * 86400e3;
};
