import Link from "next/link";
import type { Profile } from "@/lib/types";
import { displayName } from "@/lib/types";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { Verified } from "./Verified";
import { OnlineDot, lastSeenText, isOnline } from "@/lib/presence";
export function PersonRow({ p, right, last }: { p: Profile; right?: React.ReactNode; last?: string }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <Link href={`/u/${p.username}`} className="flex min-w-0 flex-1 items-center gap-3">
        <span className="relative shrink-0"><Avatar p={p} /><OnlineDot last={last} /></span>
        <div className="min-w-0">
          <div className="flex items-center gap-1 font-semibold"><span className="truncate">{displayName(p)}</span><Verified p={p} /></div>
          {last && <div className={`text-xs ${isOnline(last) ? "text-ok" : "text-ink/50"}`}>{lastSeenText(last)}</div>}
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink/60">
            <Badge role={p.role} team={p.team_title} />
            <span className="truncate">{p.headline || [p.city, p.country].filter(Boolean).join(", ")}</span>
          </div>
        </div>
      </Link>
      {right}
    </div>
  );
}
