"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { Avatar } from "@/components/Avatar";
import { toast } from "@/lib/toast";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Flag = {
  id: string; source: string; item_id: string; excerpt: string; matched: string[];
  status: "open" | "kept" | "removed"; created_at: string; reviewed_at: string | null;
  author: Pick<Profile, "id" | "username" | "full_name" | "salutation" | "avatar_url"> | null;
};
type Term = { term: string; action: "block" | "flag"; note: string | null };

const SOURCE: Record<string, string> = {
  post: "Post", comment: "Comment", room_chat: "Room chat", job: "Job opening", event: "Event",
  research: "Research post", resource: "Library item", scheduled_room: "Scheduled room",
};
const NOT_SET_UP = "The word filter isn't set up yet. Run SQL fix 030 in Supabase.";

/** Where an admin can open the flagged item, when it has its own page. */
function itemLink(f: Flag): string | null {
  switch (f.source) {
    case "post": return `/posts/${f.item_id}`;
    case "job": return `/jobs/${f.item_id}`;
    case "event": return `/events/${f.item_id}`;
    case "scheduled_room": return `/rooms/upcoming/${f.item_id}`;
    case "research": return "/research";
    case "resource": return "/library";
    default: return null;
  }
}

/** Admin > Flagged: content the word filter let through for a person to check, plus the editable word list. */
export function ModerationPanel({ onCount }: { onCount?: (n: number) => void }) {
  const [view, setView] = useState<"flags" | "words">("flags");
  const [filter, setFilter] = useState<"open" | "kept" | "removed">("open");
  const [flags, setFlags] = useState<Flag[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");
  const [word, setWord] = useState("");
  const [action, setAction] = useState<"block" | "flag">("block");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    const [f, t] = await Promise.all([
      sb().from("moderation_flags").select("*, author:profiles!moderation_flags_author_fkey(id,username,full_name,salutation,avatar_url)")
        .order("created_at", { ascending: false }).limit(300),
      sb().from("moderation_terms").select("term,action,note").order("term"),
    ]);
    setLoaded(true);
    if (f.error || t.error) { setErr(/moderation_/.test((f.error || t.error)!.message) ? NOT_SET_UP : (f.error || t.error)!.message); return; }
    const list = (f.data || []) as Flag[];
    setFlags(list); setTerms((t.data || []) as Term[]);
    onCount?.(list.filter((x) => x.status === "open").length);
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  const review = async (f: Flag, decision: "keep" | "remove") => {
    if (decision === "remove" && !confirm(`Remove this ${(SOURCE[f.source] || "item").toLowerCase()}? The author will be told it went against the Community guidelines.`)) return;
    const { error } = await sb().rpc("moderation_review", { fid: f.id, decision });
    if (error) return toast.error("Couldn't save that. Please try again.");
    toast.ok(decision === "keep" ? "Kept. It stays up." : "Removed, and the author has been told.");
    load();
  };

  const addWord = async () => {
    const term = word.trim().toLowerCase().replace(/\s+/g, " ");
    if (term.length < 2) return;
    const { error } = await sb().from("moderation_terms").upsert({ term, action });
    if (error) return toast.error("Couldn't add that word. Please try again.");
    setWord(""); toast.ok(`“${term}” will now be ${action === "block" ? "blocked" : "flagged for review"}`); load();
  };
  const setTermAction = async (t: Term, a: Term["action"]) => {
    setTerms((xs) => xs.map((x) => (x.term === t.term ? { ...x, action: a } : x)));
    const { error } = await sb().from("moderation_terms").update({ action: a }).eq("term", t.term);
    if (error) { toast.error("Couldn't change that word."); load(); }
  };
  const removeWord = async (t: Term) => {
    if (!confirm(`Stop filtering “${t.term}”?`)) return;
    const { error } = await sb().from("moderation_terms").delete().eq("term", t.term);
    if (error) return toast.error("Couldn't remove that word.");
    load();
  };

  const count = (k: string) => flags.filter((f) => f.status === k).length;
  const shownFlags = flags.filter((f) => f.status === filter);
  const shownTerms = terms.filter((t) => !q || t.term.includes(q.toLowerCase()) || (t.note || "").toLowerCase().includes(q.toLowerCase()));
  const chip = (on: boolean) => `${on ? "chip-on" : "chip-off"} !min-h-10 !px-3 text-sm`;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button className={chip(view === "flags")} aria-pressed={view === "flags"} onClick={() => setView("flags")}>Flagged items</button>
        <button className={chip(view === "words")} aria-pressed={view === "words"} onClick={() => setView("words")}>Word list · {terms.length}</button>
      </div>
      {err && <div className="card text-sm text-danger">{err}</div>}

      {!err && view === "flags" && (
        <>
          <p className="text-sm text-muted">The word filter blocks the worst words outright. Words that can be innocent (like &ldquo;Lund University&rdquo; or a quoted insult) are posted and land here for you to keep or remove. Private messages are never sent here.</p>
          <div className="flex flex-wrap gap-2">
            {(["open", "kept", "removed"] as const).map((k) => <button key={k} className={chip(filter === k)} aria-pressed={filter === k} onClick={() => setFilter(k)}>{k === "open" ? "To check" : k === "kept" ? "Kept" : "Removed"} · {count(k)}</button>)}
          </div>
          {loaded && shownFlags.length === 0 && <div className="card muted">{filter === "open" ? "Nothing to check. Flagged posts, comments, room chat and jobs show up here." : "Nothing here."}</div>}
          {shownFlags.map((f) => {
            const link = itemLink(f);
            return (
              <div key={f.id} className={`card space-y-2 ${f.status !== "open" ? "opacity-70" : ""}`}>
                <div className="flex items-center gap-2.5">
                  {f.author ? <Avatar p={f.author} size={36} /> : <span className="h-9 w-9 rounded-full bg-soft" />}
                  <div className="min-w-0 flex-1 text-sm">
                    <div className="truncate font-semibold">{f.author ? <Link href={`/u/${f.author.username}`} className="hover:underline">{displayName(f.author)}</Link> : "Deleted member"}</div>
                    <div className="text-xs text-muted">{SOURCE[f.source] || f.source} · {timeAgo(f.created_at)}</div>
                  </div>
                </div>
                <p className="whitespace-pre-wrap break-words rounded-2xl bg-cream px-3 py-2 text-sm">{f.excerpt}</p>
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="text-muted">Matched:</span>
                  {f.matched.map((m) => <span key={m} className="rounded-full bg-accent/15 px-2 py-0.5 font-semibold text-accentink">{m.replace(/\*$/, "")}</span>)}
                </div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {link && <Link href={link} className="btn-ghost !py-2">Open</Link>}
                  {f.status === "open" ? (
                    <>
                      <button className="btn-ghost !py-2" onClick={() => review(f, "keep")}>Keep it</button>
                      <button className="btn-ghost !py-2 text-danger" onClick={() => review(f, "remove")}>Remove</button>
                    </>
                  ) : <span className="self-center text-sm text-muted">{f.status === "kept" ? "Kept" : "Removed"}{f.reviewed_at ? ` ${timeAgo(f.reviewed_at)}` : ""}</span>}
                </div>
              </div>
            );
          })}
        </>
      )}

      {!err && view === "words" && (
        <>
          <div className="card space-y-3">
            <p className="text-sm text-muted"><b className="text-ink">Block</b> stops the post and asks the member to rephrase. <b className="text-ink">Flag</b> lets it through and sends it to you. Whole words only, so &ldquo;ass&rdquo; would never catch &ldquo;assessment&rdquo;. End a word with * to also catch longer forms (fuck* catches fucking). Clinical words like suicide, abuse or rape are deliberately left off.</p>
            <div className="flex flex-wrap gap-2">
              <input className="input min-w-0 flex-1" placeholder="Add a word or phrase" value={word} maxLength={60} onChange={(e) => setWord(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") addWord(); }} />
              <select className="input !w-auto" value={action} onChange={(e) => setAction(e.target.value as Term["action"])} aria-label="What to do">
                <option value="block">Block</option><option value="flag">Flag</option>
              </select>
              <button className="btn-primary" disabled={word.trim().length < 2} onClick={addWord}>Add</button>
            </div>
          </div>
          <input className="input" placeholder="Search the list" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="card divide-y divide-mist !py-1">
            {shownTerms.map((t) => (
              <div key={t.term} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{t.term}</div>
                  {t.note && <div className="truncate text-xs text-muted">{t.note}</div>}
                </div>
                <select className="rounded-full border-[1.5px] border-mist bg-surface px-2 py-1 text-sm" value={t.action} onChange={(e) => setTermAction(t, e.target.value as Term["action"])} aria-label={`What to do with ${t.term}`}>
                  <option value="block">Block</option><option value="flag">Flag</option>
                </select>
                <button className="grid h-11 w-11 place-items-center rounded-full text-muted hover:text-danger" aria-label={`Remove ${t.term}`} onClick={() => removeWord(t)}>×</button>
              </div>
            ))}
            {shownTerms.length === 0 && <p className="py-3 text-sm text-muted">No words match.</p>}
          </div>
        </>
      )}
    </div>
  );
}
