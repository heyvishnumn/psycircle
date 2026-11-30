import type { Profile } from "@/lib/types";
// Muted, warm initials backgrounds that sit well on the navy theme.
const TONES = ["#c2785c", "#5a7fa8", "#8a6aa8", "#4f8a72", "#b0894a", "#a8606f", "#3f5f8a", "#6b8f7a"];
const tone = (n: string) => TONES[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];
export function Avatar({ p, size = 40, className = "" }: { p: Pick<Profile, "full_name" | "avatar_url">; size?: number; className?: string }) {
  const initials = (p.full_name || "?").split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  if (p.avatar_url)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={p.avatar_url} alt="" width={size} height={size} className={`shrink-0 rounded-full object-cover ${className}`} style={{ width: size, height: size }} />;
  return (
    <div className={`grid shrink-0 place-items-center rounded-full font-semibold text-white ${className}`} style={{ width: size, height: size, fontSize: size * 0.36, background: tone(p.full_name || "?") }}>
      {initials}
    </div>
  );
}
