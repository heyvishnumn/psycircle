// Blue-tick style mark for members an admin has checked. Only admins can grant it (SQL 028).
// PsyHuddle team members (team_title, SQL 031) get the same tick in gold.
export function Verified({ p, size = 16 }: { p: { verified_at?: string | null; team_title?: string | null }; size?: number }) {
  if (!p.verified_at) return null;
  const label = p.team_title ? "Verified PsyHuddle team" : "Verified by PsyHuddle";
  return (
    <span title={label} aria-label={label} role="img" className={`inline-block shrink-0 align-[-0.15em] ${p.team_title ? "text-[#D99A0B]" : "text-brandink"}`}>
      <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
        <path fill="currentColor" d="M12 1.5l2.6 1.9 3.2-.1 1 3.1 2.6 1.9-1 3.1 1 3.1-2.6 1.9-1 3.1-3.2-.1L12 22.5l-2.6-1.9-3.2.1-1-3.1-2.6-1.9 1-3.1-1-3.1 2.6-1.9 1-3.1 3.2.1z" />
        <path d="m7.8 12.2 2.8 2.8 5.6-5.8" fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}
