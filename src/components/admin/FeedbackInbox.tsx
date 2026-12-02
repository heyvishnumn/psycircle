"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { Avatar } from "@/components/Avatar";
import { FEEDBACK_LABEL, type Feedback } from "@/lib/feedback";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Row = Feedback & { user: Pick<Profile, "id" | "username" | "full_name" | "salutation" | "avatar_url"> | null };
const FILTERS = [["new", "New"], ["seen", "Seen"], ["resolved", "Resolved"], ["all", "All"]] as const;

/** Admin inbox for tester feedback. Reports the number of new notes so the tab can show it. */
export function FeedbackInbox({ onCount }: { onCount?: (n: number) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState<(typeof FILTERS)[number][0]>("new");
  const [shots, setShots] = useState<Record<string, string>>({});
  const [loaded, setLoaded] = useState(false);
  const [err, setErr] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await sb().from("feedback")
      .select("*, user:profiles!feedback_user_id_fkey(id,username,full_name,salutation,avatar_url)")
      .order("created_at", { ascending: false }).limit(300);
    if (error) { setErr(error.message.includes("feedback") ? "The feedback table isn't set up yet. Run SQL fix 020 in Supabase." : error.message); setLoaded(true); return; }
    const list = (data || []) as Row[];
    setRows(list); setLoaded(true);
    onCount?.(list.filter((r) => r.status === "new").length);
    // Screenshots live in a private bucket, so show them through short-lived links.
    const paths = list.map((r) => r.screenshot_path).filter(Boolean) as string[];
    if (paths.length) {
      const { data: signed } = await sb().storage.from("feedback").createSignedUrls(paths, 3600);
      setShots(Object.fromEntries((signed || []).filter((s: { signedUrl: string | null }) => s.signedUrl).map((s: { path: string; signedUrl: string }) => [s.path, s.signedUrl])));
    }
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  const setStatus = async (r: Row, status: Row["status"]) => {
    setRows((xs) => xs.map((x) => (x.id === r.id ? { ...x, status } : x)));
    await sb().from("feedback").update({ status }).eq("id", r.id);
    if (status === "resolved" && r.user) {
      await sb().from("notifications").insert({ user_id: r.user.id, kind: "admin", body: "The team marked your feedback as resolved. Thank you for helping improve PsyHuddle.", link: "/feedback" });
    }
    load();
  };

  const count = (k: string) => (k === "all" ? rows.length : rows.filter((r) => r.status === k).length);
  const shown = rows.filter((r) => filter === "all" || r.status === filter);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(([k, l]) => <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} className={`${filter === k ? "chip-on" : "chip-off"} !min-h-10 !px-3 text-sm`}>{l} · {count(k)}</button>)}
      </div>
      {err && <div className="card text-sm text-danger">{err}</div>}
      {loaded && !err && shown.length === 0 && <div className="card muted">{filter === "new" ? "Nothing new. Testers can send notes from the flag button or Settings." : "Nothing here."}</div>}
      {shown.map((r) => (
        <div key={r.id} className={`card space-y-2 ${r.status === "resolved" ? "opacity-70" : ""}`}>
          <div className="flex items-center gap-2.5">
            {r.user ? <Avatar p={r.user} size={36} /> : <span className="h-9 w-9 rounded-full bg-soft" />}
            <div className="min-w-0 flex-1 text-sm">
              <div className="truncate">{r.user ? <Link href={`/u/${r.user.username}`} className="font-bold hover:underline">{displayName(r.user)}</Link> : <b>Member</b>} · {timeAgo(r.created_at)}</div>
              <div className="text-[0.8125rem] font-semibold text-accentink">{FEEDBACK_LABEL[r.category] || r.category}</div>
            </div>
            <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${r.status === "new" ? "bg-accent text-onaccent" : r.status === "seen" ? "bg-c2 text-ink" : "bg-brand text-onbrand"}`}>{r.status === "new" ? "New" : r.status === "seen" ? "Seen" : "Resolved"}</span>
          </div>
          <p className="whitespace-pre-wrap text-[0.9375rem]">{r.message}</p>
          {r.screenshot_path && (shots[r.screenshot_path]
            ? <a href={shots[r.screenshot_path]} target="_blank" rel="noreferrer" className="block w-fit">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={shots[r.screenshot_path]} alt="Screenshot from the tester" className="max-h-56 rounded-xl border border-mist" /></a>
            : <p className="text-[0.8125rem] text-muted">Screenshot attached (loading)</p>)}
          <div className="rounded-2xl bg-soft px-3 py-2 text-[0.8125rem] text-muted">
            <div><b className="text-ink">Page:</b> {r.page ? <Link href={r.page} className="underline">{r.page}</Link> : "not known"}</div>
            <div><b className="text-ink">Device:</b> {r.device || "not known"}</div>
          </div>
          <div className="flex flex-wrap gap-2 pt-1">
            {r.status === "new" && <button className="btn-ghost !py-1.5 text-sm" onClick={() => setStatus(r, "seen")}>Mark as seen</button>}
            {r.status !== "resolved" && <button className="btn-primary !py-1.5 text-sm" onClick={() => setStatus(r, "resolved")}>Mark resolved</button>}
            {r.status === "resolved" && <button className="btn-ghost !py-1.5 text-sm" onClick={() => setStatus(r, "seen")}>Reopen</button>}
          </div>
        </div>
      ))}
    </div>
  );
}
