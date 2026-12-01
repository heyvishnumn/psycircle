import Link from "next/link";
import { Icon } from "./Icon";
import type { Completeness } from "@/lib/completeness";

// "Profile complete" meter shown only to the member themselves.
export function ProfileMeter({ c, editLink, max = 3 }: { c: Completeness; editLink?: boolean; max?: number }) {
  if (c.done) return (
    <div className="card flex items-center gap-3 py-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand text-onbrand"><Icon name="check" size={18} /></span>
      <div className="text-sm"><b>Profile complete.</b> <span className="text-muted">Members can see who you are and what you do.</span></div>
    </div>
  );
  return (
    <div className="card space-y-2.5" aria-label={`Profile ${c.percent}% complete`}>
      <div className="flex items-baseline gap-2">
        <div className="label mb-0">Profile strength</div>
        <b className="ml-auto text-lg">{c.percent}%</b>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-soft" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={c.percent}>
        <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${Math.max(c.percent, 4)}%` }} />
      </div>
      <p className="text-sm text-muted">Complete profiles get more connections and referrals.{c.missing.length > 0 && " Still to do:"}</p>
      <ul className="space-y-1 text-sm">
        {c.missing.slice(0, max).map((m) => <li key={m.key} className="flex items-center gap-2"><span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />{m.label}</li>)}
        {c.missing.length > max && <li className="text-muted">and {c.missing.length - max} more</li>}
      </ul>
      {editLink && <Link href="/profile/edit" className="btn-primary w-full">Finish my profile</Link>}
    </div>
  );
}
