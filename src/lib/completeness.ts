import type { Profile } from "./types";

// One shared definition of a "complete" profile. Used by the profile meter and
// can be reused anywhere else that asks "has this member finished their profile?".
export type CompletenessItem = { key: string; label: string; done: boolean };
export type Completeness = { percent: number; done: boolean; items: CompletenessItem[]; missing: CompletenessItem[] };

type P = Partial<Profile>;
const has = (s?: string | null) => !!s && s.trim().length > 0;

export function profileCompleteness(p: P, opts: { workCount?: number } = {}): Completeness {
  const pro = p.role === "registered" || p.role === "unregistered";
  const items: CompletenessItem[] = [
    { key: "photo", label: "Add a profile photo", done: has(p.avatar_url) },
    { key: "headline", label: "Write a one-line headline", done: has(p.headline) },
    { key: "bio", label: "Add a short About section", done: has(p.bio) },
    { key: "location", label: "Add your city and country", done: has(p.city) && has(p.country) },
    { key: "organisation", label: p.role === "student" ? "Add your college or university" : "Add your current role and organisation", done: has(p.organisation) },
    { key: "languages", label: "Pick the languages you speak", done: (p.languages?.length ?? 0) > 0 },
  ];
  if (p.role !== "student") items.push({ key: "specialisations", label: p.role === "researcher" ? "Pick your areas of interest" : "Pick your specialisations", done: (p.specialisations?.length ?? 0) > 0 });
  if (pro) items.push({ key: "licence", label: "Add your registration details", done: !!p.not_registered || (has(p.licence_number) && has(p.licence_body)) });
  if (p.role !== "student" && opts.workCount !== undefined) items.push({ key: "work", label: "Add a job to your work history", done: opts.workCount > 0 });
  const n = items.filter((i) => i.done).length;
  const percent = Math.round((n / items.length) * 100);
  return { percent, done: n === items.length, items, missing: items.filter((i) => !i.done) };
}
