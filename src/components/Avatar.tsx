import type { Profile } from "@/lib/types";
export function Avatar({ p, size = 40 }: { p: Pick<Profile, "full_name" | "avatar_url">; size?: number }) {
  const initials = (p.full_name || "?").split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  if (p.avatar_url)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={p.avatar_url} alt="" width={size} height={size} className="rounded-full object-cover shrink-0" style={{ width: size, height: size }} />;
  return (
    <div className="grid shrink-0 place-items-center rounded-full bg-ink font-semibold text-cream" style={{ width: size, height: size, fontSize: size * 0.38 }}>
      {initials}
    </div>
  );
}
