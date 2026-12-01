import { ROLE_BADGE, ROLE_LABEL, type Role } from "@/lib/types";
// Role pill. PsyHuddle team members (team_title set by an admin, SQL 031) get a gold team badge with their title instead.
export function Badge({ role, team }: { role: Role; team?: string | null }) {
  if (team) return <TeamBadge title={team} />;
  return <span className={`inline-block max-w-full truncate align-middle whitespace-nowrap rounded-full border px-2 py-px text-xs font-bold ${ROLE_BADGE[role]}`}>{ROLE_LABEL[role]}</span>;
}
export function TeamBadge({ title }: { title: string }) {
  return (
    <span title={`PsyHuddle team · ${title}`} className="inline-flex max-w-full items-center gap-1 align-middle whitespace-nowrap rounded-full border border-[#E0A526] bg-gradient-to-r from-[#FFE58A] via-[#FFD25C] to-[#F7B733] px-2 py-px text-xs font-bold text-[#4A3200] shadow-[inset_0_1px_0_rgb(255_255_255/0.6)]">
      <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden className="shrink-0"><path fill="currentColor" d="m12 2 2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.2 5.8 20.9l1.6-7L2 9.2l7.1-.6z" /></svg>
      <span className="truncate">{title}</span>
    </span>
  );
}
