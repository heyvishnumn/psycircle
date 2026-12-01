import { ROLE_BADGE, ROLE_LABEL, type Role } from "@/lib/types";
// Role pill. PsyHuddle team members (team_title set by an admin, SQL 031) show their title instead, in the normal badge style.
export function Badge({ role, team }: { role: Role; team?: string | null }) {
  if (team) return <TeamBadge title={team} />;
  return <span className={`inline-block max-w-full truncate align-middle whitespace-nowrap rounded-full border px-2 py-px text-xs font-bold ${ROLE_BADGE[role]}`}>{ROLE_LABEL[role]}</span>;
}
export function TeamBadge({ title }: { title: string }) {
  return <span title={`PsyHuddle team · ${title}`} className="inline-block max-w-full truncate align-middle whitespace-nowrap rounded-full border border-ink bg-ink px-2 py-px text-xs font-bold text-cream">{title}</span>;
}
