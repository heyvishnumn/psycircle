import Link from "next/link";
import type { Profile } from "@/lib/types";
import { displayName } from "@/lib/types";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
export function PersonRow({ p, right }: { p: Profile; right?: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <Link href={`/u/${p.username}`} className="flex min-w-0 flex-1 items-center gap-3">
        <Avatar p={p} />
        <div className="min-w-0">
          <div className="truncate font-semibold">{displayName(p)}</div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink/60">
            <Badge role={p.role} />
            <span className="truncate">{p.headline || [p.city, p.country].filter(Boolean).join(", ")}</span>
          </div>
        </div>
      </Link>
      {right}
    </div>
  );
}
