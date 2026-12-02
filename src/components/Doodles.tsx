/**
 * Light hand-drawn doodles for empty corners of the app, in Citrus Grove colours.
 * Thin forest lines at low strength, soft lime and coral blobs behind them, so they sit quietly behind real content.
 * Everything is drawn here (no outside art). Gentle sway/float animations stop when Animations is off in Settings
 * or the device asks for less motion (see the motion rules in globals.css).
 */

const line = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** Under the desktop side menu: a potted plant, a talk bubble with a heart, and a few sparkles. */
export function SideDoodle() {
  return (
    <svg viewBox="0 0 220 190" className="doodle h-full max-h-[190px] w-full" aria-hidden focusable="false">
      {/* soft blobs */}
      <path d="M38 150c-6-26 14-50 42-52s50 16 52 40-18 40-46 41-42-6-48-29z" className="dd-lime" />
      <circle cx="170" cy="58" r="22" className="dd-coral" />
      {/* plant pot */}
      <g {...line}>
        <path d="M58 146h52l-7 34H65z" />
        <path d="M55 146h58" />
      </g>
      {/* leaves, swaying from the pot */}
      <g {...line} className="dd-sway" style={{ transformOrigin: "84px 146px" }}>
        <path d="M84 146c0-20 0-38 2-58" />
        <path d="M85 104c-14-4-26-14-30-30 16 0 28 10 30 30z" />
        <path d="M85 120c12-6 24-6 34-18-14-4-28 2-34 18z" />
        <path d="M86 88c4-12 12-20 22-24-2 12-10 20-22 24z" />
        <path d="M84 132c-10-2-18-8-22-16 10-2 18 4 22 16z" />
      </g>
      {/* talk bubble with a heart */}
      <g className="dd-float" {...line}>
        <path d="M140 40c0-12 10-20 30-20s32 8 32 22-12 22-30 22c-4 0-8 0-11-1l-13 9 3-12c-7-4-11-11-11-20z" />
        <path d="M171 50c-6-4-11-8-11-12 0-4 5-6 8-3l3 3 3-3c3-3 8-1 8 3 0 4-5 8-11 12z" className="dd-heart" />
      </g>
      {/* sparkles and dots */}
      <g {...line} strokeWidth={1.8}>
        <path d="M30 40v14M23 47h14" />
        <path d="M128 92v8M124 96h8" />
        <path d="M188 150c6 0 10-4 10-10 0 6 4 10 10 10-6 0-10 4-10 10 0-6-4-10-10-10z" />
      </g>
      <circle cx="40" cy="96" r="3" className="dd-dot" />
      <circle cx="150" cy="176" r="2.5" className="dd-dot-ink" />
    </svg>
  );
}

/** Under the right column: three people in a huddle with talk bubbles above, and leaves on each side. */
export function RailDoodle() {
  return (
    <svg viewBox="0 0 280 210" className="doodle h-full max-h-[210px] w-full" aria-hidden focusable="false">
      <ellipse cx="140" cy="150" rx="104" ry="44" className="dd-lime" />
      <circle cx="230" cy="44" r="16" className="dd-coral" />
      {/* bubbles */}
      <g className="dd-float" {...line}>
        <path d="M86 30c0-10 9-17 24-17s25 7 25 17-10 17-24 17h-6l-10 8 2-10c-7-3-11-8-11-15z" />
        <path d="M100 30h20M100 37h12" />
      </g>
      <g className="dd-float dd-late" {...line}>
        <path d="M152 46c0-9 8-15 21-15s21 6 21 15-8 15-20 15c-3 0-5 0-7-1l-10 7 2-9c-5-3-7-7-7-12z" />
        <circle cx="164" cy="46" r="1.6" className="dd-dot-ink" />
        <circle cx="173" cy="46" r="1.6" className="dd-dot-ink" />
        <circle cx="182" cy="46" r="1.6" className="dd-dot-ink" />
      </g>
      {/* people: heads and shoulders leaning in */}
      <g {...line}>
        <circle cx="92" cy="104" r="15" />
        <path d="M62 170c0-28 12-44 30-44 12 0 20 6 26 16" />
        <circle cx="188" cy="104" r="15" />
        <path d="M218 170c0-28-12-44-30-44-12 0-20 6-26 16" />
        <circle cx="140" cy="112" r="16" />
        <path d="M108 178c0-30 14-46 32-46s32 16 32 46" />
        <path d="M134 112q6 5 12 0" />
      </g>
      {/* little heart between them */}
      <path d="M140 92c-5-3-8-6-8-9 0-3 4-5 6-2l2 2 2-2c2-3 6-1 6 2 0 3-3 6-8 9z" className="dd-heart" {...line} strokeWidth={1.6} />
      {/* leaves */}
      <g {...line} className="dd-sway" style={{ transformOrigin: "30px 190px" }}>
        <path d="M30 190c2-24 8-44 20-60" />
        <path d="M40 152c-14-2-22-12-24-24 12 2 22 10 24 24z" />
        <path d="M46 138c10-6 16-16 16-28-10 6-16 16-16 28z" />
      </g>
      <g {...line} className="dd-sway dd-late" style={{ transformOrigin: "252px 190px" }}>
        <path d="M252 190c-2-20-8-36-18-50" />
        <path d="M242 160c12-2 20-10 22-22-12 2-20 10-22 22z" />
        <path d="M238 146c-10-4-16-12-16-22 10 4 16 12 16 22z" />
      </g>
      <g {...line} strokeWidth={1.8}>
        <path d="M30 40v12M24 46h12" />
        <path d="M254 96c5 0 8-3 8-8 0 5 3 8 8 8-5 0-8 3-8 8 0-5-3-8-8-8z" />
      </g>
      <circle cx="58" cy="66" r="3" className="dd-dot" />
    </svg>
  );
}

/** Beside the "No one live" bubble on Home: a curly arrow back to it, a note, and a small mic with sound waves. */
export function HuddleHint() {
  return (
    <div className="doodle relative hidden min-w-0 flex-1 min-[360px]:flex items-start gap-1 self-stretch pt-2" aria-hidden>
      <svg viewBox="0 0 70 60" className="h-[52px] w-[60px] shrink-0" focusable="false">
        <g {...line}>
          {/* curly arrow from the note back to the + bubble */}
          <path d="M66 18c-14-6-30-2-34 10-3 9 6 14 11 7 4-6-2-14-12-12-10 2-18 12-24 24" />
          <path d="M3 37l4 12 11-6" />
        </g>
      </svg>
      <div className="min-w-0 pt-1">
        <p className="font-display text-[0.9375rem] font-semibold leading-snug text-muted">Quiet right now.<br className="sm:hidden" /> Be the first to go live.</p>
        <svg viewBox="0 0 180 56" className="mt-1 h-[52px] w-[168px] max-w-full" focusable="false">
          <ellipse cx="34" cy="30" rx="26" ry="22" className="dd-lime" />
          <g {...line}>
            {/* mic */}
            <rect x="26" y="10" width="16" height="26" rx="8" />
            <path d="M20 28c0 9 6 15 14 15s14-6 14-15M34 43v8M26 51h16" />
          </g>
          <g {...line} className="dd-pulse">
            <path d="M56 20c4 4 4 12 0 16" />
            <path d="M64 14c8 8 8 20 0 28" />
          </g>
          {/* two small listeners */}
          <g {...line}>
            <circle cx="104" cy="22" r="7" />
            <path d="M90 50c0-12 6-18 14-18s14 6 14 18" />
            <circle cx="142" cy="22" r="7" />
            <path d="M128 50c0-12 6-18 14-18s14 6 14 18" />
          </g>
          <circle cx="166" cy="12" r="4" className="dd-coral-solid" />
        </svg>
      </div>
    </div>
  );
}

/**
 * A faint doodle wallpaper behind every signed-in page. It sits under the cards (which are white), so it only
 * shows in the gaps: page edges, between cards, under menus and in short pages. Static, so no motion to switch off.
 */
export function DoodleWallpaper() {
  return (
    <svg className="doodle-wall pointer-events-none fixed inset-0 -z-10 h-full w-full" aria-hidden focusable="false">
      <defs>
        <pattern id="psy-doodles" width="420" height="400" patternUnits="userSpaceOnUse">
          {/* soft colour blobs */}
          <circle cx="78" cy="300" r="20" className="dw-lime" />
          <circle cx="330" cy="70" r="14" className="dw-coral" />
          <circle cx="250" cy="330" r="11" className="dw-lime" />
          <g {...line} strokeWidth={1.8}>
            {/* leaf sprig */}
            <g transform="translate(30 40) rotate(-12)">
              <path d="M10 60c4-20 10-36 22-50" />
              <path d="M18 36c-12-2-18-10-18-20 10 2 16 10 18 20z" />
              <path d="M24 24c8-6 12-14 12-24-8 6-12 14-12 24z" />
            </g>
            {/* talk bubble with lines */}
            <g transform="translate(150 30) rotate(6)">
              <path d="M0 18C0 8 9 0 26 0s28 8 28 18-11 18-26 18c-3 0-6 0-8-1l-11 8 3-10C4 30 0 24 0 18z" />
              <path d="M14 15h24M14 22h14" />
            </g>
            {/* heart */}
            <path d="M282 170c-9-6-15-11-15-17 0-6 7-9 11-5l4 4 4-4c4-4 11-1 11 5 0 6-6 11-15 17z" />
            {/* brain-ish outline: two lobes and a centre line */}
            <g transform="translate(60 160) rotate(-6)">
              <path d="M24 4c-8-6-20 0-18 10-8 2-10 14-2 18-2 8 8 14 16 10 4 6 12 6 14 0" />
              <path d="M34 4c8-6 20 0 18 10 8 2 10 14 2 18 2 8-8 14-16 10" />
              <path d="M34 4v38" />
              <path d="M14 18c4 0 8 2 8 6M46 18c-4 0-8 2-8 6" />
            </g>
            {/* two people side by side */}
            <g transform="translate(180 220)">
              <circle cx="12" cy="8" r="7" />
              <path d="M0 40c0-14 5-22 12-22s12 8 12 22" />
              <circle cx="40" cy="10" r="6" />
              <path d="M30 40c0-12 4-18 10-18s10 6 10 18" />
            </g>
            {/* sparkle and plus */}
            <path d="M360 230c6 0 10-4 10-10 0 6 4 10 10 10-6 0-10 4-10 10 0-6-4-10-10-10z" />
            <path d="M120 110v12M114 116h12" />
            <path d="M390 340v10M385 345h10" />
            {/* squiggle */}
            <path d="M300 280c8-8 14 8 22 0s14 8 22 0" />
            {/* small open book */}
            <g transform="translate(330 120) rotate(8)">
              <path d="M0 6c8-4 16-4 22 2v26c-6-6-14-6-22-2z" />
              <path d="M44 6c-8-4-16-4-22 2v26c6-6 14-6 22-2z" />
            </g>
            {/* tiny mic with a wave */}
            <g transform="translate(20 340) rotate(-8)">
              <rect x="0" y="0" width="12" height="20" rx="6" />
              <path d="M-5 12c0 7 5 12 11 12s11-5 11-12M6 24v8" />
              <path d="M22 6c3 3 3 9 0 12" />
            </g>
            {/* little cup of tea */}
            <g transform="translate(120 330)">
              <path d="M0 8h26v10c0 8-6 14-13 14S0 26 0 18z" />
              <path d="M26 12c6 0 8 6 2 9" />
              <path d="M9 0c-3 3 3 4 0 7M17 0c-3 3 3 4 0 7" />
            </g>
          </g>
          <circle cx="215" cy="140" r="3" className="dw-dot" />
          <circle cx="400" cy="190" r="2.5" className="dw-dot" />
          <circle cx="40" cy="240" r="2.5" className="dw-ink" />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill="url(#psy-doodles)" />
    </svg>
  );
}
