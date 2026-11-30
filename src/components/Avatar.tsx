import type { Profile } from "@/lib/types";
// Bright pastel initials backgrounds (Citrus Grove), with forest-green letters.
const TONES = ["#C8F45A", "#FFC6A8", "#E3EBC9", "#FFE7A3", "#CDE7F5", "#F5D0E4", "#DDF5A6", "#FFD9B8"];
const tone = (n: string) => TONES[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];
export function Avatar({ p, size = 40, className = "" }: { p: Pick<Profile, "full_name" | "avatar_url">; size?: number; className?: string }) {
  const initials = (p.full_name || "?").split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  if (p.avatar_url)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={p.avatar_url} alt="" width={size} height={size} className={`shrink-0 rounded-full object-cover ${className}`} style={{ width: size, height: size }} />;
  return (
    <div className={`grid shrink-0 place-items-center rounded-full font-extrabold text-[#0F3D2E] ${className}`} style={{ width: size, height: size, fontSize: size * 0.36, background: tone(p.full_name || "?") }}>
      {initials}
    </div>
  );
}
