"use client";
import { Seg } from "@/components/Seg";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Badge } from "@/components/Badge";
import { Verified } from "@/components/Verified";
import { PushSetup } from "@/components/PushSetup";
import { FeedbackInbox } from "@/components/admin/FeedbackInbox";
import { UsageDashboard } from "@/components/admin/UsageDashboard";
import { WaitlistPanel, type Pilot } from "@/components/admin/Waitlist";
import { bodyLabel } from "@/lib/registrationBodies";
import { ModerationPanel } from "@/components/admin/Moderation";
import { StuckSignupsPanel } from "@/components/admin/StuckSignups";
import { ErrorsPanel } from "@/components/admin/ErrorsPanel";
import { displayName, ROLE_LABEL, timeAgo, type Profile, type Role } from "@/lib/types";

type Report = { id: string; reason: string; description: string; status: string; created_at: string; reporter: Profile; reported: Profile };
type Appeal = { id: string; message: string; status: string; created_at: string; user: Profile };

export default function Admin() {
  const { me } = useAuth();
  const [tab, setTab] = useState("reports");
  const [reports, setReports] = useState<Report[]>([]);
  const [appeals, setAppeals] = useState<Appeal[]>([]);
  const [members, setMembers] = useState<Profile[]>([]);
  const [q, setQ] = useState("");
  const [stats, setStats] = useState<Record<string, number>>({});
  const [newFeedback, setNewFeedback] = useState(0);
  const [openFlags, setOpenFlags] = useState(0);
  const [pilot, setPilot] = useState<Pilot | null>(null);
  const [stuck, setStuck] = useState(0);
  const [errors, setErrors] = useState(0);
  // Notifications can open a tab directly, e.g. /admin?tab=waitlist
  useEffect(() => { const t = new URLSearchParams(window.location.search).get("tab"); if (t) setTab(t); }, []);

  const load = useCallback(async () => {
    const [r, a, m] = await Promise.all([
      sb().from("reports").select("*, reporter:profiles!reports_reporter_fkey(*), reported:profiles!reports_reported_fkey(*)").order("created_at", { ascending: false }).limit(200),
      sb().from("appeals").select("*, user:profiles!appeals_user_id_fkey(*)").order("created_at", { ascending: false }),
      sb().from("profiles").select("*").order("created_at", { ascending: false }).limit(500),
    ]);
    setReports((r.data || []) as Report[]); setAppeals((a.data || []) as Appeal[]);
    const everyone = (m.data || []) as Profile[];
    const all = everyone.filter((x) => x.status !== "waitlisted"); setMembers(all);
    const counts: Record<string, number> = { total: all.length, on_hold: all.filter((x) => x.status !== "active").length };
    all.forEach((x) => (counts[x.role] = (counts[x.role] || 0) + 1));
    const [{ count: posts }, { count: refs }] = await Promise.all([
      sb().from("posts").select("id", { count: "exact", head: true }), sb().from("referrals").select("id", { count: "exact", head: true })]);
    setStats({ ...counts, posts: posts || 0, referrals: refs || 0 });
    const { count: fb, error: fbErr } = await sb().from("feedback").select("id", { count: "exact", head: true }).eq("status", "new");
    if (!fbErr) setNewFeedback(fb || 0);
    const { count: fl, error: flErr } = await sb().from("moderation_flags").select("id", { count: "exact", head: true }).eq("status", "open");
    if (!flErr) setOpenFlags(fl || 0);
    const { data: pl, error: plErr } = await sb().rpc("pilot_overview");
    if (!plErr) setPilot(pl as Pilot);
    const { data: st, error: stErr } = await sb().rpc("admin_stuck_signups");
    if (!stErr) setStuck((st || []).length);
    const { count: er, error: erErr } = await sb().from("error_groups").select("id", { count: "exact", head: true }).eq("status", "open");
    if (!erErr) setErrors(er || 0);
  }, []);
  useEffect(() => { if (me!.is_admin) load(); }, [me, load]);
  if (!me!.is_admin) return <div className="card">Admins only.</div>;

  const setStatus = async (id: string, status: string, reason: string | null) => { await sb().from("profiles").update({ status, hold_reason: reason }).eq("id", id); };
  const notify = (user_id: string, body: string) => sb().from("notifications").insert({ user_id, kind: "admin", body, link: "/hold" });

  const openReports = reports.filter((r) => r.status === "open");
  const shown = members.filter((m) => !q || `${m.full_name} ${m.username} ${m.city}`.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className="space-y-4">
      <h1 className="h1">Admin</h1>
      <PushSetup />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[["Members", pilot ? (pilot.cap ? `${pilot.members}/${pilot.cap}` : pilot.members) : stats.total], ["Registered", stats.registered], ["Posts", stats.posts], ["Referrals", stats.referrals], ["Open reports", openReports.length], ["On hold", stats.on_hold], ["Pending appeals", appeals.filter((a) => a.status === "pending").length], pilot ? ["Waiting list", pilot.waiting] : ["Students", stats.student]].map(([l, n]) => (
          <div key={l as string} className="rounded-[18px] bg-surface p-3"><div className={`text-[1.625rem] font-bold leading-tight ${(l === "Open reports" || l === "Waiting list") && Number(n) > 0 ? "text-accentink" : ""}`}>{n ?? 0}</div><div className="text-xs leading-snug text-muted">{l}</div></div>
        ))}
      </div>
      <Seg items={[["reports", "Reports"], ["flagged", openFlags ? `Flagged · ${openFlags}` : "Flagged"], ["appeals", "Appeals"], ["members", "Members"], ["waitlist", pilot?.waiting ? `Waiting list · ${pilot.waiting}` : "Waiting list"], ["signups", stuck ? `Sign-ups · ${stuck}` : "Sign-ups"], ["feedback", newFeedback ? `Feedback · ${newFeedback}` : "Feedback"], ["errors", errors ? `Errors · ${errors}` : "Errors"], ["usage", "Usage"]]} value={tab} onChange={setTab} />

      {tab === "feedback" && <FeedbackInbox onCount={setNewFeedback} />}
      {tab === "usage" && <UsageDashboard />}
      {tab === "flagged" && <ModerationPanel onCount={setOpenFlags} />}
      {tab === "waitlist" && <WaitlistPanel onChange={setPilot} />}
      {tab === "signups" && <StuckSignupsPanel onCount={setStuck} />}
      {tab === "errors" && <ErrorsPanel onCount={setErrors} />}

      {tab === "reports" && (
        <div className="space-y-2">
          {reports.length === 0 && <div className="card muted">No reports.</div>}
          {reports.map((r) => (
            <div key={r.id} className={`card space-y-1 ${r.status !== "open" ? "opacity-60" : ""}`}>
              <div className="text-sm"><Link className="font-semibold underline" href={`/u/${r.reported.username}`}>{displayName(r.reported)}</Link> reported by {displayName(r.reporter)} · {timeAgo(r.created_at)} · <b>{r.status}</b></div>
              <p className="text-sm"><b>{r.reason}:</b> {r.description}</p>
              {r.status === "open" && <div className="flex gap-2 pt-1">
                <button className="btn-ghost" onClick={async () => { await sb().from("reports").update({ status: "dismissed" }).eq("id", r.id); load(); }}>Dismiss</button>
                <button className="btn-primary" onClick={async () => { await sb().from("reports").update({ status: "upheld" }).eq("id", r.id); await setStatus(r.reported.id, "on_hold", `Report upheld: ${r.reason}`); await notify(r.reported.id, "Your account was put on hold after a report review."); load(); }}>Uphold and hold account</button>
              </div>}
            </div>
          ))}
        </div>
      )}

      {tab === "appeals" && (
        <div className="space-y-2">
          {appeals.length === 0 && <div className="card muted">No appeals.</div>}
          {appeals.map((a) => (
            <div key={a.id} className="card space-y-1">
              <div className="text-sm"><Link className="font-semibold underline" href={`/u/${a.user.username}`}>{displayName(a.user)}</Link> · {timeAgo(a.created_at)} · <b>{a.status}</b> {a.status === "pending" && Date.now() - new Date(a.created_at).getTime() > 36 * 3600e3 && <span className="text-danger">· due soon (48h)</span>}</div>
              <p className="text-sm">{a.message}</p>
              {a.status === "pending" && <div className="flex gap-2 pt-1">
                <button className="btn-primary" onClick={async () => {
                  await sb().from("appeals").update({ status: "accepted", decided_by: me!.id, decided_at: new Date().toISOString() }).eq("id", a.id);
                  await sb().from("reports").update({ status: "dismissed" }).eq("reported", a.user.id).eq("status", "open");
                  await setStatus(a.user.id, "active", null); await notify(a.user.id, "Your appeal was accepted. Your account is active again."); load();
                }}>Accept and restore</button>
                <button className="btn-ghost" onClick={async () => { await sb().from("appeals").update({ status: "rejected", decided_by: me!.id, decided_at: new Date().toISOString() }).eq("id", a.id); await setStatus(a.user.id, "suspended", "Appeal rejected"); await notify(a.user.id, "Your appeal was reviewed and rejected."); load(); }}>Reject</button>
              </div>}
            </div>
          ))}
        </div>
      )}

      {tab === "members" && (
        <div className="space-y-2">
          <input className="input" placeholder="Search members" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="card divide-y divide-mist p-0">
            {shown.map((m) => (
              <div key={m.id} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm">
                <Link href={`/u/${m.username}`} className="min-w-40 flex-1 font-semibold hover:underline">{displayName(m)} <Verified p={m} /> <span className="font-normal text-muted">@{m.username}</span></Link>
                <Badge role={m.role} team={m.team_title} />
                <button className={`rounded-full border px-2.5 py-1 text-xs font-bold ${m.verified_at ? "border-mist text-muted" : "border-brandink text-brandink"}`} onClick={async () => {
                  const on = !m.verified_at;
                  if (!on && !confirm(`Remove the verified tick from ${displayName(m)}?`)) return;
                  if (on && !confirm(`Verify ${displayName(m)}? Only do this after you've checked their identity${m.role === "registered" || m.role === "unregistered" ? " and registration details" : ""}.`)) return;
                  const { error } = await sb().rpc("set_verified", { uid: m.id, on_: on });
                  if (error) alert(error.message.includes("set_verified") ? "Run supabase/fixes/028-verified-tick.sql in Supabase first." : error.message);
                  load();
                }}>{m.verified_at ? "Remove tick" : "Verify"}</button>
                <button className={`rounded-full border px-2.5 py-1 text-xs font-bold ${m.team_title ? "border-ink text-ink" : "border-mist text-muted"}`} onClick={async () => {
                  const t = prompt(`Team title for ${displayName(m)}, for example "Co-Founder". It shows instead of their role badge, and makes their tick gold. Leave empty to remove it.`, m.team_title || "");
                  if (t === null) return;
                  const { error } = await sb().rpc("set_team_title", { uid: m.id, title: t.trim().slice(0, 40) });
                  if (error) alert(error.message.includes("set_team_title") ? "Run supabase/fixes/031-team-titles.sql in Supabase first." : error.message);
                  load();
                }}>{m.team_title ? "Edit team title" : "Team title"}</button>
                <select className="input w-auto py-1 text-xs" value={m.role} onChange={async (e) => { await sb().from("profiles").update({ role: e.target.value }).eq("id", m.id); load(); }}>
                  {(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
                </select>
                {(m.licence_number || m.not_registered) && <span className="text-xs text-muted">{m.not_registered ? "Not registered" : `${m.licence_body ? bodyLabel(m.licence_body) : ""} ${m.licence_number}`}</span>}
                <span className="text-xs text-muted">{m.signup_method === "linkedin_oidc" ? "LinkedIn" : "Email"} · joined {timeAgo(m.created_at)}</span>
                {m.status === "active"
                  ? m.id !== me!.id && <button className="text-xs text-danger underline" onClick={async () => { await setStatus(m.id, "on_hold", "Paused by admin"); await notify(m.id, "Your account was put on hold by an admin."); load(); }}>Put on hold</button>
                  : <button className="text-xs underline" onClick={async () => { await setStatus(m.id, "active", null); load(); }}>Restore ({m.status})</button>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
