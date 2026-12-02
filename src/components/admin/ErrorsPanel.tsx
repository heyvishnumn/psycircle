"use client";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { toast } from "@/lib/toast";
import { timeAgo } from "@/lib/types";
import { RELEASE } from "@/lib/errorScrub";

type Group = { id: string; source: "browser" | "server"; message: string; stack: string | null; first_seen: string; last_seen: string; count: number;
  last_path: string | null; last_browser: string | null; first_release: string | null; last_release: string | null;
  status: "open" | "fixed" | "muted"; fixed_at: string | null; last_alert_at: string | null; alerts_sent: number };
type Event = { id: number; at: string; path: string | null; browser: string | null; release: string | null; signed_in: boolean };
type Status = Group["status"];

const TEST = "Test alert from Admin > Errors";
const SOURCE: Record<Group["source"], string> = { browser: "In the app", server: "Server" };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

/** Admin > Errors (fix 041): crashes from phones, computers and the server, grouped by message, with counts. */
export function ErrorsPanel({ onCount }: { onCount?: (n: number) => void }) {
  const [list, setList] = useState<Group[] | null>(null);
  const [recent, setRecent] = useState<Record<string, { day: number; week: number }>>({});
  const [missing, setMissing] = useState(false);
  const [filter, setFilter] = useState<Status>("open");
  const [open, setOpen] = useState<string | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [testing, setTesting] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await sb().from("error_groups").select("*").order("last_seen", { ascending: false }).limit(300);
    if (error) { setMissing(true); return; }
    const rows = (data || []) as Group[];
    setList(rows); onCount?.(rows.filter((g) => g.status === "open").length);
    const { data: r } = await sb().rpc("admin_error_recent");
    setRecent(Object.fromEntries(((r || []) as { group_id: string; day: number; week: number }[]).map((x) => [x.group_id, x])));
  }, [onCount]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!open) return;
    setEvents([]);
    sb().from("error_events").select("id,at,path,browser,release,signed_in").eq("group_id", open).order("at", { ascending: false }).limit(10)
      .then(({ data }: { data: Event[] | null }) => setEvents(data || []));
  }, [open]);

  if (missing) return <div className="card muted">Error alerts need database fix 041 (supabase/fixes/041-error-alerts.sql). Run it in Supabase, then reload this page.</div>;
  if (!list) return <div className="card muted">Loading…</div>;

  const setStatus = async (g: Group, st: Status) => {
    const { error } = await sb().rpc("set_error_status", { gid: g.id, st });
    if (error) { toast.error(error.message); return; }
    toast.ok(st === "fixed" ? "Marked fixed. You'll get an email if it happens again." : st === "muted" ? "Muted. No more emails about this one." : "Opened again");
    load();
  };
  const remove = async (g: Group) => {
    if (!confirm("Delete this error and its history? If it happens again it will show up as new.")) return;
    await sb().from("error_groups").delete().eq("id", g.id);
    load();
  };
  const test = async () => {
    setTesting(true);
    await sb().from("error_groups").delete().eq("message", TEST);
    const { error } = await sb().rpc("log_app_error", { src: "browser", msg: TEST, stk: null, pth: "/admin", brw: "Test", rel: RELEASE });
    setTesting(false);
    if (error) toast.error(error.message); else toast.ok("Test error recorded. The alert email should arrive within a minute.");
    load();
  };

  const counts = { open: 0, fixed: 0, muted: 0 } as Record<Status, number>;
  list.forEach((g) => counts[g.status]++);
  const shown = list.filter((g) => g.status === filter);
  const day = list.reduce((n, g) => n + (recent[g.id]?.day || 0), 0);

  return (
    <div className="space-y-3">
      <div className="card space-y-2">
        <div className="font-bold">Crashes and errors</div>
        <p className="muted">When something breaks on a member&apos;s phone or computer, or on the server, it shows up here, grouped by message. Admins get one email when a new kind of error appears, or when one marked fixed comes back (never more than once an hour for the same error). Names, emails and message text are never recorded.</p>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {(["open", "fixed", "muted"] as Status[]).map((s) => (
            <button key={s} className={filter === s ? "chip-on" : "chip-off"} onClick={() => setFilter(s)}>{s === "open" ? "Open" : s === "fixed" ? "Fixed" : "Muted"} · {counts[s]}</button>
          ))}
          <span className="text-xs text-muted">{day} in the last 24 hours</span>
          <button className="btn-ghost ml-auto !px-3 !py-1.5 text-xs" disabled={testing} onClick={test}>{testing ? "Sending…" : "Send a test alert"}</button>
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="card py-8 text-center">
          <div aria-hidden className="text-2xl">{filter === "open" ? "✅" : "🗂️"}</div>
          <div className="mt-1 font-semibold">{filter === "open" ? "No open errors" : filter === "fixed" ? "Nothing marked fixed yet" : "Nothing muted"}</div>
          {filter === "open" && <p className="muted mt-1 text-sm">If something breaks, it will appear here and you&apos;ll get an email.</p>}
        </div>
      ) : (
        <div className="card divide-y divide-mist p-0">
          {shown.map((g) => {
            const r = recent[g.id];
            const isOpen = open === g.id;
            return (
              <div key={g.id} className="space-y-1.5 px-4 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${g.source === "server" ? "bg-ink text-brand" : "bg-soft"}`}>{SOURCE[g.source]}</span>
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-bold text-accentink">{g.count} time{g.count === 1 ? "" : "s"}</span>
                  {r?.day ? <span className="text-xs font-semibold text-danger">{r.day} today</span> : null}
                  <span className="ml-auto text-xs text-muted">last {timeAgo(g.last_seen)}</span>
                </div>
                <button className="block w-full break-words text-left font-mono text-[0.8125rem] font-semibold leading-snug" onClick={() => setOpen(isOpen ? null : g.id)} aria-expanded={isOpen}>{g.message}</button>
                <div className="text-xs text-muted">
                  First seen {when(g.first_seen)}{g.last_path ? ` · ${g.last_path}` : ""}{g.last_browser ? ` · ${g.last_browser}` : ""}{g.last_release ? ` · version ${g.last_release}` : ""}
                  {g.status === "fixed" && g.fixed_at ? ` · marked fixed ${timeAgo(g.fixed_at)}` : ""}
                  {g.alerts_sent ? ` · ${g.alerts_sent} email${g.alerts_sent === 1 ? "" : "s"} sent` : ""}
                </div>
                {isOpen && (
                  <div className="space-y-2 rounded-xl bg-soft px-3 py-2">
                    {g.stack ? <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[0.6875rem] leading-snug">{g.stack}</pre> : <div className="text-xs text-muted">No stack trace for this one.</div>}
                    <div className="text-xs font-bold">Last {events.length || ""} times</div>
                    <ul className="space-y-0.5 text-xs text-muted">
                      {events.map((e) => <li key={e.id}>{when(e.at)} · {e.path || "?"} · {e.browser || "?"}{e.signed_in ? " · signed in" : " · signed out"}</li>)}
                    </ul>
                  </div>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {g.status !== "fixed" && <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setStatus(g, "fixed")}>Mark fixed</button>}
                  {g.status === "open" && <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setStatus(g, "muted")}>Mute</button>}
                  {g.status !== "open" && <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setStatus(g, "open")}>{g.status === "muted" ? "Unmute" : "Open again"}</button>}
                  <button className="btn-ghost !px-3 !py-1.5 text-xs" onClick={() => setOpen(isOpen ? null : g.id)}>{isOpen ? "Hide details" : "Details"}</button>
                  <button className="ml-auto text-xs text-danger underline" onClick={() => remove(g)}>Delete</button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
