import type { Feeling } from "@/lib/wellbeing";

/**
 * PsyHuddle's own mood faces: soft, rounded, sunny faces drawn in SVG (no emoji fonts, no third-party art),
 * so they look the same on every phone. Five moods, hardest to best.
 */
export function MoodFace({ feeling, size = 56, className = "" }: { feeling: Feeling; size?: number; className?: string }) {
  const id = `mf-${feeling}`;
  const ink = "#4A2A12";
  const eyes: Record<Feeling, React.ReactNode> = {
    good: <><path d="M20 27 q5 -6 10 0" /><path d="M34 27 q5 -6 10 0" /></>,
    okay: <><circle cx="24" cy="26" r="3.4" fill={ink} stroke="none" /><circle cx="40" cy="26" r="3.4" fill={ink} stroke="none" /></>,
    stretched: <><path d="M19 27 h9" /><path d="M36 27 h9" /><circle cx="24" cy="29" r="2.2" fill={ink} stroke="none" /><circle cx="40" cy="29" r="2.2" fill={ink} stroke="none" /></>,
    low: <><path d="M19 27 q5 4 10 0" /><path d="M35 27 q5 4 10 0" /><path d="M19 19 l8 -2" /><path d="M45 19 l-8 -2" /></>,
    struggling: <><path d="M18 22 l9 -4" /><path d="M46 22 l-9 -4" /><circle cx="24" cy="29" r="3" fill={ink} stroke="none" /><circle cx="40" cy="29" r="3" fill={ink} stroke="none" /></>,
  };
  const mouth: Record<Feeling, React.ReactNode> = {
    good: <path d="M20 37 q12 15 24 0 z" fill="#FF6B57" stroke={ink} />,
    okay: <path d="M23 39 q9 7 18 0" />,
    stretched: <path d="M23 42 q4.5 -3 9 0 t9 0" />,
    low: <path d="M24 44 q8 -6 16 0" />,
    struggling: <path d="M22 45 q10 -9 20 0" />,
  };
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} className={className} aria-hidden>
      <defs>
        <radialGradient id={id} cx="38%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#FFF3A6" />
          <stop offset="55%" stopColor="#FFC94D" />
          <stop offset="100%" stopColor="#FF9A4A" />
        </radialGradient>
      </defs>
      <circle cx="32" cy="32" r="29" fill={`url(#${id})`} />
      <ellipse cx="23" cy="15" rx="8" ry="4" fill="#fff" opacity=".45" />
      {(feeling === "good" || feeling === "okay") && <><circle cx="15" cy="36" r="4" fill="#FF8A73" opacity=".35" /><circle cx="49" cy="36" r="4" fill="#FF8A73" opacity=".35" /></>}
      <g fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        {eyes[feeling]}
        {mouth[feeling]}
      </g>
      {feeling === "struggling" && <path d="M45 33 q3 5 0 8 q-3 -3 0 -8 z" fill="#5AB4F0" />}
    </svg>
  );
}

/** A calm hillside in Citrus Grove colours, drawn in SVG, for the top of the check-in. */
export function CalmScene({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 180" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden>
      <defs>
        <linearGradient id="cs-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#CDEBF2" />
          <stop offset="70%" stopColor="#EEF8D6" />
        </linearGradient>
        <linearGradient id="cs-fade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="55%" stopColor="rgb(var(--surface))" stopOpacity="0" />
          <stop offset="100%" stopColor="rgb(var(--surface))" stopOpacity="1" />
        </linearGradient>
      </defs>
      <rect width="400" height="180" fill="url(#cs-sky)" />
      <circle cx="318" cy="46" r="22" fill="#FFE27A" opacity=".9" />
      <g fill="#fff" opacity=".85">
        <ellipse cx="80" cy="40" rx="34" ry="9" /><ellipse cx="102" cy="33" rx="20" ry="10" />
        <ellipse cx="240" cy="28" rx="26" ry="7" /><ellipse cx="256" cy="23" rx="14" ry="7" />
      </g>
      <path d="M0 110 Q60 70 130 96 T260 88 T400 92 V180 H0 Z" fill="#B9D9A8" />
      <path d="M0 122 Q80 92 170 116 T330 108 T400 114 V180 H0 Z" fill="#9FD16B" />
      <path d="M0 140 Q100 118 210 136 T400 132 V180 H0 Z" fill="#C8F45A" />
      <g fill="#1F6E43" opacity=".55">
        <circle cx="58" cy="118" r="7" /><rect x="57" y="122" width="2" height="8" />
        <circle cx="300" cy="112" r="6" /><rect x="299" y="116" width="2" height="7" />
        <circle cx="318" cy="114" r="5" /><rect x="317" y="117" width="2" height="6" />
      </g>
      <rect width="400" height="180" fill="url(#cs-fade)" />
    </svg>
  );
}
