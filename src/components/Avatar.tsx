import type { Profile } from "@/lib/types";
const TONES = ["from-brand to-brand2", "from-pink-400 to-rose-500", "from-sky-400 to-indigo-500", "from-emerald-400 to-teal-500", "from-amber-400 to-orange-500"];
const tone = (n: string) => TONES[[...n].reduce((a, c) => a + c.charCodeAt(0), 0) % TONES.length];
export function Avatar({ p, size = 40 }: { p: Pick<Profile, "full_name" | "avatar_url">; size?: number }) {
  const initials = (p.full_name || "?").split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  if (p.avatar_url)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={p.avatar_url} alt="" width={size} height={size} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />;
  return (
    <div className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br ${tone(p.full_name || "?")} font-bold text-white`} style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials}
    </div>
  );
}
