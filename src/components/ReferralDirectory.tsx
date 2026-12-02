"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { sb } from "@/lib/supabase";
import { SearchSelect } from "./SearchSelect";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { COUNTRIES } from "@/lib/countries";
import { APPROACHES, LANGUAGES, MODE_MATCH, SPECIALISATIONS } from "@/lib/profileOptions";
import { displayName, type Profile } from "@/lib/types";

export type DirFilters = { q: string; country: string; city: string; language: string; specialty: string; mode: "" | "online" | "in_person" };
export const NO_FILTERS: DirFilters = { q: "", country: "", city: "", language: "", specialty: "", mode: "" };
const MODES: [DirFilters["mode"], string][] = [["", "Any"], ["online", "Online"], ["in_person", "In person"]];
const ANY_COUNTRY = "Any country", ANY_LANG = "Any language", ANY_SPEC = "Any specialty";
const clean = (s: string) => s.replace(/[%,()*]/g, "").trim();

/** "Find a psychologist" for a new referral: registered psychologists who accept referrals, with filters. */
export function ReferralDirectory({ me, f, setF, onChoose }: { me: Profile; f: DirFilters; setF: (f: DirFilters) => void; onChoose: (p: Profile) => void }) {
  const [found, setFound] = useState<Profile[] | null>(null);
  const [open, setOpen] = useState(false);
  const active = [f.country, f.city, f.language, f.specialty].filter(Boolean).length;

  useEffect(() => {
    const t = setTimeout(async () => {
      const args = { q: clean(f.q) || null, f_country: f.country || null, f_city: clean(f.city) || null, f_language: f.language || null, f_specialty: f.specialty || null, f_mode: f.mode || null, lim: 30 };
      const { data, error } = await sb().rpc("find_referral_psychologists", args);
      if (!error) { setFound((data || []) as Profile[]); return; }
      // SQL 029 not run yet: same filters as a plain query.
      let qq = sb().from("profiles").select("*").eq("role", "registered").eq("accepts_referrals", true).eq("status", "active").neq("id", me.id).order("full_name").limit(30);
      if (args.q) qq = qq.or(`full_name.ilike.%${args.q}%,city.ilike.%${args.q}%,headline.ilike.%${args.q}%`);
      if (args.f_country) qq = qq.eq("country", args.f_country);
      if (args.f_city) qq = qq.ilike("city", `%${args.f_city}%`);
      if (args.f_language) qq = qq.contains("languages", [args.f_language]);
      if (args.f_specialty) qq = qq.contains("specialisations", [args.f_specialty]);
      if (f.mode) qq = qq.overlaps("session_modes", MODE_MATCH[f.mode]);
      const res = await qq; setFound((res.data || []) as Profile[]);
    }, 250);
    return () => clearTimeout(t);
  }, [f, me.id]);

  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        <input className="input flex-1" placeholder="Name or keyword" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <button type="button" aria-expanded={open} className={`btn-ghost shrink-0 ${active ? "!bg-brand/25" : ""}`} onClick={() => setOpen(!open)}>
          Filters{active ? ` · ${active}` : ""}
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Session mode">
        {MODES.map(([k, l]) => (
          <button key={k || "any"} type="button" aria-pressed={f.mode === k} onClick={() => setF({ ...f, mode: k })}
            className={`rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors ${f.mode === k ? "border-brand bg-brand text-onbrand" : "border-mist bg-surface text-ink2 hover:border-ink/30"}`}>{l}</button>
        ))}
      </div>

      {open && (
        <div className="grid gap-2 rounded-2xl bg-cream p-3 sm:grid-cols-2">
          <div><label className="label">Country</label><SearchSelect value={f.country} placeholder={ANY_COUNTRY} options={[ANY_COUNTRY, ...COUNTRIES]} onChange={(v) => setF({ ...f, country: v === ANY_COUNTRY ? "" : v })} /></div>
          <div><label className="label">City</label><input className="input" placeholder="Any city" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })} /></div>
          <div><label className="label">Language</label><SearchSelect value={f.language} placeholder={ANY_LANG} options={[ANY_LANG, ...LANGUAGES]} onChange={(v) => setF({ ...f, language: v === ANY_LANG ? "" : v })} /></div>
          <div><label className="label">Specialty</label><SearchSelect value={f.specialty} placeholder={ANY_SPEC} sections={[["", [ANY_SPEC]], ["Areas", SPECIALISATIONS], ["Approaches", APPROACHES]]} onChange={(v) => setF({ ...f, specialty: v === ANY_SPEC ? "" : v })} /></div>
          {active > 0 && <button type="button" className="text-left text-sm font-semibold underline sm:col-span-2" onClick={() => setF({ ...NO_FILTERS, q: f.q, mode: f.mode })}>Clear filters</button>}
        </div>
      )}

      <div className="text-[0.8125rem] text-muted" aria-live="polite">
        {found === null ? "Searching…" : found.length === 0 ? "" : `${found.length === 30 ? "30+" : found.length} registered psycholog${found.length === 1 ? "ist" : "ists"} accepting referrals`}
      </div>
      {found && found.length === 0 && (
        <div className="rounded-2xl bg-cream p-3 text-sm text-ink2">
          No one matches yet. Try fewer filters. Filters only find people who added these details to their profile.
          {active > 0 && <button type="button" className="ml-1 font-semibold underline" onClick={() => setF({ ...NO_FILTERS, q: f.q, mode: f.mode })}>Clear filters</button>}
        </div>
      )}
      <div className="max-h-[26rem] divide-y divide-mist overflow-y-auto">
        {(found || []).map((p) => <DirRow key={p.id} p={p} f={f} onChoose={() => onChoose(p)} />)}
      </div>
    </div>
  );
}

function DirRow({ p, f, onChoose }: { p: Profile; f: DirFilters; onChoose: () => void }) {
  const place = [p.city, p.country].filter(Boolean).join(", ");
  const modes = (p.session_modes || []).filter((m) => m !== "Group sessions");
  // Show the chosen specialty first so it is clear why someone matched.
  const specs = [...(p.specialisations || [])].sort((a, b) => Number(b === f.specialty) - Number(a === f.specialty)).slice(0, 3);
  const more = (p.specialisations || []).length - specs.length;
  return (
    <div className="flex items-start gap-3 py-2.5">
      <Link href={`/u/${p.username}`} className="shrink-0"><Avatar p={p} /></Link>
      <div className="min-w-0 flex-1 space-y-1">
        <Link href={`/u/${p.username}`} className="block truncate font-semibold">{displayName(p)}</Link>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted">
          <Badge role={p.role} team={p.team_title} />{place && <span>📍 {place}</span>}
        </div>
        {(modes.length > 0 || (p.languages || []).length > 0) && (
          <div className="text-xs text-ink2">{[modes.join(", "), (p.languages || []).join(", ")].filter(Boolean).join(" · ")}</div>
        )}
        {specs.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {specs.map((s) => <span key={s} className={`rounded-full px-2 py-0.5 text-[0.75rem] font-semibold ${s === f.specialty ? "bg-brand/20 text-ink" : "bg-soft text-ink2"}`}>{s}</span>)}
            {more > 0 && <span className="px-1 text-[0.75rem] text-muted">+{more} more</span>}
          </div>
        )}
      </div>
      <button type="button" className="btn-ghost shrink-0 !px-3.5 !py-2 text-sm" onClick={onChoose}>Choose</button>
    </div>
  );
}
