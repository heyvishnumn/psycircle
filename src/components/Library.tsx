"use client";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { friendlyError, toast } from "@/lib/toast";
import { useAuth } from "./Auth";
import { Icon } from "./Icon";
import type { Profile } from "@/lib/types";

/** Resource library pieces: types, icons, the Share sheet and the Report dialog. Kept in one file so the library stays self-contained. */

export type ResourceKind = "paper" | "tool" | "reading_list" | "video" | "course" | "link";
export type Resource = {
  id: string; title: string; url: string; description: string | null; kind: ResourceKind; topics: string[];
  hidden: boolean; created_at: string; author: Profile; resource_votes: { user_id: string }[];
};
export type Topic = { slug: string; name: string };

export const KINDS: [ResourceKind, string, string][] = [
  ["paper", "Paper", "Papers"], ["tool", "Tool", "Tools"], ["reading_list", "Reading list", "Reading lists"],
  ["video", "Video", "Videos"], ["course", "Course", "Courses"], ["link", "Link", "Links"],
];
export const kindLabel = (k: ResourceKind) => KINDS.find((x) => x[0] === k)?.[1] || "Link";

export const RESOURCE_REPORT_REASONS = [
  "Broken or wrong link", "Spam or promotion", "Misleading or unsafe information",
  "Pirated or illegally shared copy", "Breach of client confidentiality", "Other",
];

const PATHS: Record<string, string> = {
  book: "M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5zM4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5",
  bookmark: "M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z",
  external: "M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3",
  helpful: "M7 10v12M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88z",
  flag: "M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1zM4 22v-7",
  paper: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8M10 9H8",
  tool: "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z",
  reading_list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  video: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM10 8l6 4-6 4z",
  course: "M22 10 12 5 2 10l10 5zM6 12v5c3 3 9 3 12 0v-5",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
};
export function LibIcon({ name, size = 20, filled = false, className = "" }: { name: string; size?: number; filled?: boolean; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={filled ? "currentColor" : "none"} stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" className={`shrink-0 ${className}`} aria-hidden>
      <path d={PATHS[name]} />
    </svg>
  );
}

/** "https://www.apa.org/x" -> "apa.org" */
export function domainOf(url: string) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
}
/** Adds https:// when someone pastes "apa.org/..." and checks it is a real web link. */
export function cleanUrl(raw: string): string | null {
  let s = raw.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  try { const u = new URL(s); return u.hostname.includes(".") && !/\s/.test(s) ? u.toString() : null; } catch { return null; }
}

/** Bottom sheet on phones, centred card on desktop. */
function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div role="dialog" aria-label={title} className="slidein max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-[28px] bg-surface p-5 shadow-pop sm:rounded-[28px]" style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }} onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center">
          <h2 className="font-display text-xl font-extrabold tracking-tight">{title}</h2>
          <button className="ml-auto grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink" aria-label="Close" onClick={onClose}><Icon name="x" size={20} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ShareResourceSheet({ topics, onClose, onShared }: { topics: Topic[]; onClose: () => void; onShared: (id: string) => void }) {
  const { me } = useAuth();
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [desc, setDesc] = useState("");
  const [kind, setKind] = useState<ResourceKind>("paper");
  const [picked, setPicked] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (s: string) => setPicked((p) => (p.includes(s) ? p.filter((x) => x !== s) : p.length >= 3 ? p : [...p, s]));
  return (
    <Sheet title="Share a resource" onClose={onClose}>
      <form className="space-y-4" onSubmit={async (e) => {
        e.preventDefault(); setErr("");
        const link = cleanUrl(url);
        if (!link) return setErr("That doesn't look like a web link. Paste the full address, like https://www.apa.org/...");
        if (title.trim().length < 3) return setErr("Add a short title (3 characters or more).");
        setBusy(true);
        const { data, error } = await sb().from("resources")
          .insert({ author: me!.id, url: link, title: title.trim(), description: desc.trim() || null, kind, topics: picked })
          .select("id").single();
        setBusy(false);
        if (error) { const m = error.code === "23505" ? "Someone has already shared this link. Search for it in the library and mark it helpful instead." : friendlyError(error, "share this link"); toast.error(m); return setErr(m); }
        onShared((data as { id: string }).id);
      }}>
        <div><label className="label" htmlFor="res-url">Link</label>
          <input id="res-url" className="input" inputMode="url" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} required /></div>
        <div><label className="label" htmlFor="res-title">Title</label>
          <input id="res-title" className="input" maxLength={200} placeholder="e.g. PHQ-9 scoring guide" value={title} onChange={(e) => setTitle(e.target.value)} required /></div>
        <div><span className="label">Type</span>
          <div className="flex flex-wrap gap-2">
            {KINDS.map(([k, l]) => <button type="button" key={k} data-haptic="tick" onClick={() => setKind(k)} className={`${kind === k ? "chip-on" : "chip-off"} gap-1.5 !min-h-10 !px-3 !text-sm`}><LibIcon name={k} size={16} />{l}</button>)}
          </div></div>
        <div><span className="label">Topics <span className="font-semibold normal-case tracking-normal">(up to 3)</span></span>
          <div className="flex flex-wrap gap-2">
            {topics.map((t) => <button type="button" key={t.slug} data-haptic="tick" aria-pressed={picked.includes(t.slug)} onClick={() => toggle(t.slug)} className={`${picked.includes(t.slug) ? "chip-on" : "chip-off"} !min-h-10 !px-3 !text-sm ${!picked.includes(t.slug) && picked.length >= 3 ? "opacity-40" : ""}`}>#{t.name}</button>)}
          </div></div>
        <div><label className="label" htmlFor="res-desc">Why is it useful? <span className="font-semibold normal-case tracking-normal">(optional)</span></label>
          <textarea id="res-desc" className="input min-h-24" maxLength={600} placeholder="One or two lines for the circle" value={desc} onChange={(e) => setDesc(e.target.value)} />
          <div className="mt-1 text-right text-xs text-muted">{desc.length}/600</div></div>
        <p className="text-[0.8125rem] text-muted">Share links that are free or legally shared. No client details or anything that could identify a client.</p>
        {err && <p role="alert" className="text-sm font-semibold text-danger">{err}</p>}
        <div className="flex gap-2">
          <button type="button" className="btn-ghost flex-1" onClick={onClose}>Cancel</button>
          <button data-haptic="send" className="btn-primary flex-1" disabled={busy}>{busy ? "Sharing…" : "Share"}</button>
        </div>
      </form>
    </Sheet>
  );
}

export function ReportResourceDialog({ resource, onClose }: { resource: Resource; onClose: () => void }) {
  const { me } = useAuth();
  const [reason, setReason] = useState(RESOURCE_REPORT_REASONS[0]);
  const [desc, setDesc] = useState("");
  const [block, setBlock] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <Sheet title="Report this link" onClose={onClose}>
      {msg ? (
        <><p>{msg}</p><button className="btn-primary mt-4 w-full" onClick={onClose}>Close</button></>
      ) : (
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          const { error } = await sb().from("resource_reports").insert({ resource_id: resource.id, reporter: me!.id, reason, description: desc.trim() || null });
          if (block) await sb().from("blocks").insert({ blocker: me!.id, blocked: resource.author.id });
          setMsg(error ? (error.code === "23505" ? "You've already reported this link. The PsyHuddle team will look at it." : error.message)
            : "Thanks. The PsyHuddle team will look at it. The member won't see who reported it. If several members report a link, it is hidden until it's reviewed.");
        }}>
          <p className="line-clamp-2 text-sm text-muted">&ldquo;{resource.title}&rdquo; · {domainOf(resource.url)}</p>
          <div><label className="label" htmlFor="rr-reason">Reason</label><select id="rr-reason" className="input" value={reason} onChange={(e) => setReason(e.target.value)}>{RESOURCE_REPORT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
          <div><label className="label" htmlFor="rr-desc">Anything to add? <span className="font-semibold normal-case tracking-normal">(optional)</span></label><textarea id="rr-desc" className="input min-h-20" maxLength={1000} value={desc} onChange={(e) => setDesc(e.target.value)} /></div>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} /> Also block the member who shared it</label>
          <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={onClose}>Cancel</button><button className="btn-primary flex-1">Send report</button></div>
        </form>
      )}
    </Sheet>
  );
}
