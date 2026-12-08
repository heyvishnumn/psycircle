"use client";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { pushSoon } from "@/lib/push";
import { toast } from "@/lib/toast";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { displayName, type Role } from "@/lib/types";

type Waiting = { id: string; username: string; salutation: string | null; full_name: string; headline: string | null; role: Role;
  city: string | null; country: string | null; avatar_url: string | null; email: string | null; waitlisted_at: string; created_at: string };
export type Pilot = { cap: number | null; members: number; waiting: number };

/** Weekdays (Mon to Fri) that have passed since a date: the waiting list promises 7 working days. */
function workingDaysSince(iso: string) {
  const d = new Date(iso); d.setHours(0, 0, 0, 0);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  let n = 0;
  while (d < today) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n++; }
  return n;
}

/** Member cap and the waiting list: who is waiting, letting them in, changing the cap. */
export function WaitlistPanel({ onChange }: { onChange?: (p: Pilot) => void }) {
  const [pilot, setPilot] = useState<Pilot | null>(null);
  const [list, setList] = useState<Waiting[]>([]);
  const [missing, setMissing] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [capText, setCapText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [o, w] = await Promise.all([sb().rpc("pilot_overview"), sb().rpc("admin_waitlist")]);
    if (o.error) { setMissing(true); return; }
    const p = o.data as Pilot;
    setPilot(p); onChange?.(p); setCapText(p.cap ? String(p.cap) : "");
    setList((w.data || []) as Waiting[]);
  }, [onChange]);
  useEffect(() => { load(); }, [load]);

  if (missing) return <div className="card muted">The waiting list needs database fix 023 (supabase/fixes/023-pilot-cap-waitlist.sql). Run it in Supabase, then reload this page.</div>;
  if (!pilot) return <div className="card muted">Loading…</div>;

  const letIn = async (ids: string[]) => {
    if (!ids.length) return;
    setBusy(true);
    const { data, error } = await sb().rpc("admin_let_in", { ids });
    if (error) { setBusy(false); toast.error("Couldn't let them in. Please try again."); return; }
    pushSoon();
    setPicked(new Set()); load();
    // One-time welcome email (fix 043). The in-app notification has already gone, so a failed email only gets a note.
    const { data: { session } } = await sb().auth.getSession();
    const res = await fetch("/api/welcome-email", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${session?.access_token || ""}` }, body: JSON.stringify({ ids }) }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    const who = data === 1 ? "Let in" : `${data} people let in`;
    if (res?.ok) toast.ok(j.failed ? `${who}. ${j.sent} welcome emails sent, ${j.failed} couldn't be sent.` : `${who}. They've been notified${j.sent ? " and emailed" : ""}.`);
    else toast.error(`${who} and notified, but the welcome email didn't go: ${j.error || "please try again later"}`);
  };
  const saveCap = async (cap: number | null) => {
    const { error } = await sb().rpc("admin_set_pilot_cap", { new_cap: cap });
    if (error) { toast.error(error.message.includes("at least") ? "The cap must be 1 or more." : "Couldn't save the cap."); return; }
    toast.ok(cap ? `Member cap set to ${cap}` : "Cap removed. New sign-ups go straight in.");
    load();
  };
  const room = pilot.cap ? Math.max(pilot.cap - pilot.members, 0) : null;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const fill = room && list.length ? list.slice(0, room).map((w) => w.id) : [];

  return (
    <div className="space-y-3">
      <div className="card space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="font-bold">Member places</div>
          <div className="text-sm text-muted">{pilot.cap ? `${pilot.members} of ${pilot.cap} used` : `${pilot.members} members, no cap`}{pilot.waiting ? ` · ${pilot.waiting} waiting` : ""}</div>
        </div>
        {pilot.cap && <div className="h-2.5 overflow-hidden rounded-full bg-soft"><div className="h-full rounded-full bg-brand" style={{ width: `${Math.min(100, (pilot.members / pilot.cap) * 100)}%` }} /></div>}
        <p className="muted">When the cap is reached, new sign-ups finish their profile and then see a waiting list screen that says they&apos;ll be onboarded within 7 working days. Raising the cap doesn&apos;t let anyone in by itself. Use the buttons below.</p>
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const n = parseInt(capText, 10); if (!n || n < 1) { toast.error("Enter a number of 1 or more."); return; } saveCap(n); }}>
          <label className="text-sm font-semibold" htmlFor="cap">Cap</label>
          <input id="cap" className="input w-24 py-2" inputMode="numeric" value={capText} onChange={(e) => setCapText(e.target.value.replace(/\D/g, ""))} placeholder="None" />
          <button className="btn-primary !py-2">Save</button>
          {pilot.cap && <button type="button" className="text-sm underline" onClick={() => saveCap(null)}>Remove cap</button>}
        </form>
      </div>

      {list.length === 0 ? <div className="card muted">Nobody is waiting.</div> : (
        <>
          <div className="flex flex-wrap gap-2">
            {!pilot.cap && <button className="btn-primary" disabled={busy} onClick={() => letIn(list.map((w) => w.id))}>Let everyone in ({list.length})</button>}
            {fill.length > 0 && <button className="btn-primary" disabled={busy} onClick={() => letIn(fill)}>Let in next {fill.length} (up to the cap)</button>}
            {picked.size > 0 && <button className="btn-primary" disabled={busy} onClick={() => letIn([...picked])}>Let in {picked.size} selected</button>}
            {list.length > 1 && <button className="btn-ghost" disabled={busy} onClick={() => setPicked(picked.size === list.length ? new Set() : new Set(list.map((w) => w.id)))}>{picked.size === list.length ? "Clear selection" : "Select all"}</button>}
          </div>
          <div className="card divide-y divide-mist p-0">
            {list.map((w, i) => {
              const days = workingDaysSince(w.waitlisted_at);
              return (
                <div key={w.id} className="flex items-start gap-3 px-4 py-3 text-sm">
                  <input type="checkbox" className="mt-3 h-5 w-5 shrink-0" checked={picked.has(w.id)} onChange={() => toggle(w.id)} aria-label={`Select ${w.full_name}`} />
                  <Avatar p={w} size={40} />
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-semibold">{i + 1}. {displayName(w)}</span><Badge role={w.role} /></div>
                    {w.headline && <div className="truncate text-muted">{w.headline}</div>}
                    <div className="text-xs text-muted">{[w.city, w.country].filter(Boolean).join(", ")}{w.city || w.country ? " · " : ""}waiting since {new Date(w.waitlisted_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {days} of 7 working days{days >= 5 && <span className="font-semibold text-danger"> · {days >= 7 ? "past the promise" : "due soon"}</span>}</div>
                    {w.email && <a href={`mailto:${w.email}`} className="block truncate text-xs underline">{w.email}</a>}
                  </div>
                  <button className="btn-ghost !px-3 !py-1.5 text-xs" disabled={busy} onClick={() => letIn([w.id])}>Let in</button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
