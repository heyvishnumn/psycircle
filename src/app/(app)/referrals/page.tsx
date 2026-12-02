"use client";
import { EmptyState, TilesLoading } from "@/components/Skeleton";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Seg } from "@/components/Seg";
import { PersonRow } from "@/components/PersonRow";
import { Avatar } from "@/components/Avatar";
import { ReferralDirectory, NO_FILTERS, type DirFilters } from "@/components/ReferralDirectory";
import { ReferralSheet, declineReason, type SheetMode } from "@/components/ReferralSheet";
import { openChat } from "@/lib/connections";
import { friendlyError, toast } from "@/lib/toast";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Ref = { id: string; sender: string; recipient: string; client_age_group: string | null; concern: string; urgency: string; mode: string; language: string | null; city: string | null; notes: string | null; status: string; response_note: string | null; decline_reason: string | null; thanks_note: string | null; thanked_at: string | null; created_at: string; s: Profile; r: Profile };
const URG: Record<string, string> = { routine: "bg-soft text-ink2", soon: "bg-accent/15 text-accentink", urgent: "bg-danger/15 text-danger" };
const STATUS: Record<string, string> = { sent: "bg-accent/15 text-accentink", accepted: "bg-ok/15 text-ok", completed: "bg-soft text-ink2", declined: "bg-danger/15 text-danger", withdrawn: "bg-soft text-muted" };
const STEPS = ["sent", "accepted", "completed"];

function Referrals() {
  const { me } = useAuth();
  const params = useSearchParams();
  const preset = params.get("to");
  const router = useRouter();
  const canSend = me!.role === "registered" || me!.role === "unregistered";
  const canReceive = me!.role === "registered";
  const [tab, setTab] = useState(preset ? "new" : params.get("tab") === "sent" && canSend ? "sent" : canReceive ? "received" : "sent");
  const [sheet, setSheet] = useState<{ id: string; mode: SheetMode; other: Profile } | null>(null);
  const [confirmWithdraw, setConfirmWithdraw] = useState<string | null>(null);
  const [refs, setRefs] = useState<Ref[] | null>(null);
  const [dir, setDir] = useState<DirFilters>(NO_FILTERS);
  const [to, setTo] = useState<Profile | null>(null);
  const [form, setForm] = useState({ client_age_group: "Adult (18-64)", concern: "", urgency: "routine", mode: "either", language: "", city: "", notes: "" });
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const { data } = await sb().from("referrals").select("*, s:profiles!referrals_sender_fkey(*), r:profiles!referrals_recipient_fkey(*)").order("created_at", { ascending: false });
    setRefs((data || []) as Ref[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  useLive(load);
  useEffect(() => { if (preset) sb().from("profiles").select("*").eq("id", preset).single().then(({ data }: { data: Profile | null }) => setTo(data)); }, [preset]);
  // Filters fill in the matching referral fields (still editable), so the referral says what was searched for.
  const filter = (d: DirFilters) => {
    setForm((fm) => ({ ...fm,
      mode: d.mode !== dir.mode ? (d.mode || "either") : fm.mode,
      language: d.language !== dir.language ? d.language : fm.language,
      city: d.city !== dir.city ? d.city : fm.city }));
    setDir(d);
  };
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const withdraw = async (r: Ref) => {
    if (confirmWithdraw !== r.id) { setConfirmWithdraw(r.id); return; }
    setConfirmWithdraw(null);
    const { error } = await sb().rpc("withdraw_referral", { ref_id: r.id });
    if (error) toast.error(error.code === "P0001" ? error.message : friendlyError(error, "withdraw the referral"));
    else { toast.ok("Referral withdrawn", `${displayName(r.r)} has been told.`); load(); }
  };
  const message = async (p: Profile) => {
    try { router.push(`/messages/${await openChat(p.id)}`); }
    catch { toast.error(`Connect with ${displayName(p)} to message them.`); router.push(`/u/${p.username}`); }
  };
  const list = (refs || []).filter((r) => (tab === "received" ? r.recipient === me!.id : r.sender === me!.id));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="h1">Referrals</h1>
      <p className="muted">Refer a client to a registered psychologist. Never include the client&apos;s name, contact details or anything that identifies them. Share those directly once the referral is accepted.</p>
      {(canSend || canReceive) && <Seg value={tab} onChange={(k) => { setTab(k); if (k === "new") setMsg(""); }} items={[
        ...(canReceive ? [["received", "Received"] as [string, string]] : []),
        ...(canSend ? [["sent", "Sent"] as [string, string], ["new", "+ New referral"] as [string, string]] : []),
      ]} />}

      {!canSend && <div className="card muted">Referrals are for practising professionals. As a {me!.role}, you can&apos;t send or receive them.</div>}

      {tab === "new" && canSend && (msg ? <div className="card">{msg} <button className="underline" onClick={() => { setTab("sent"); }}>See sent referrals</button></div> : (
        <form className="card space-y-3" onSubmit={async (e) => {
          e.preventDefault(); if (!to) return;
          const { error } = await sb().from("referrals").insert({ ...form, sender: me!.id, recipient: to.id });
          if (error) setMsg(error.message); else { setMsg(`Referral sent to ${displayName(to)}.`); setTo(null); load(); }
        }}>
          <div>
            <label className="label">{to ? "Refer to" : "Find a registered psychologist"}</label>
            {to ? <PersonRow p={to} right={<button type="button" className="text-sm underline" onClick={() => setTo(null)}>Change</button>} /> : (
              <ReferralDirectory me={me!} f={dir} setF={filter} onChoose={setTo} />
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label">Client age group</label><select className="input" value={form.client_age_group} onChange={set("client_age_group")}>{["Child (0-12)", "Adolescent (13-17)", "Adult (18-64)", "Older adult (65+)", "Couple / family"].map((x) => <option key={x}>{x}</option>)}</select></div>
            <div><label className="label">Urgency</label><select className="input" value={form.urgency} onChange={set("urgency")}><option value="routine">Routine</option><option value="soon">Within 2 weeks</option><option value="urgent">Urgent</option></select></div>
            <div><label className="label">Session mode</label><select className="input" value={form.mode} onChange={set("mode")}><option value="either">Either</option><option value="in_person">In person</option><option value="online">Online</option></select></div>
            <div><label className="label">Language</label><input className="input" value={form.language} onChange={set("language")} /></div>
          </div>
          <div><label className="label">City (for in-person)</label><input className="input" value={form.city} onChange={set("city")} /></div>
          <div><label className="label">Presenting concern</label><textarea required className="input min-h-20" placeholder="e.g. Generalised anxiety, work stress, 6 months" value={form.concern} onChange={set("concern")} /></div>
          <div><label className="label">Notes for the psychologist (optional)</label><textarea className="input" value={form.notes} onChange={set("notes")} /></div>
          <button data-haptic="send" className="btn-primary w-full" disabled={!to}>Send referral</button>
        </form>
      ))}

      {(tab === "received" || tab === "sent") && (
        <div className="space-y-3">
          {refs === null && <TilesLoading n={2} label="Loading referrals" />}
          {refs && list.length === 0 && (tab === "received"
            ? <EmptyState icon="send" tone="coral" title="No referrals received yet" text={me!.accepts_referrals ? "Colleagues find you by your specialisations, languages and city. A full profile helps the right clients reach you." : "Turn on “Accept referrals” in your profile so other members can send clients your way."}
                action={{ label: me!.accepts_referrals ? "Improve my profile" : "Turn on referrals", href: "/profile/edit" }} />
            : <EmptyState icon="send" tone="coral" title="You haven't sent a referral yet" text="Know a client who'd be better served by someone else? Find a registered psychologist by speciality, language and city."
                action={canSend ? { label: "Make a referral", icon: "plus", onClick: () => setTab("new") } : undefined} />)}
          {list.map((r, i) => {
            const who = tab === "received" ? r.s : r.r;
            const step = STEPS.indexOf(r.status);
            return (
              <div key={r.id} className="card rise space-y-2" style={{ "--i": i } as React.CSSProperties}>
                <div className="flex items-center gap-2.5">
                  <Avatar p={who} size={42} />
                  <div className="min-w-0 flex-1"><div className="truncate font-semibold">{tab === "received" ? "From" : "To"} {displayName(who)}</div><div className="text-[0.8125rem] text-muted">{timeAgo(r.created_at)}</div></div>
                  <span key={r.status} className={`pop whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold capitalize ${STATUS[r.status] || "bg-soft text-ink2"}`}>{r.status === "sent" && tab === "received" ? "New" : r.status}</span>
                </div>
                <div><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ${URG[r.urgency]}`}>{r.urgency === "soon" ? "Within 2 weeks" : r.urgency}</span></div>
                <p className="font-medium text-ink">{r.concern}</p>
                <p className="text-sm text-muted">{[r.client_age_group, r.mode.replace("_", " "), r.language, r.city].filter(Boolean).join(" · ")}</p>
                {r.notes && <p className="rounded-xl bg-cream p-2.5 text-sm text-ink2">{r.notes}</p>}
                {step >= 0 && (
                  <div className="grid grid-cols-3 gap-1.5 pt-1 text-xs">
                    {["Sent", "Accepted", "Completed"].map((l, k) => (
                      <div key={l} className={k <= step ? "text-ink" : "text-muted"}><i className="relative mb-1.5 block h-1 overflow-hidden rounded bg-soft"><i className={`absolute inset-0 origin-left bg-brand transition-transform duration-500 ${k <= step ? "scale-x-100" : "scale-x-0"}`} /></i>{l}</div>
                    ))}
                  </div>
                )}
                {r.status === "declined" && r.decline_reason && <p className="text-sm"><span className="font-semibold">Reason:</span> {declineReason(r.decline_reason)}</p>}
                {r.status === "withdrawn" && <p className="text-sm text-muted">{tab === "sent" ? "You withdrew this referral." : `${displayName(r.s)} withdrew this referral.`}</p>}
                {r.response_note && <p className="rounded-xl border-l-4 border-brand bg-cream p-2.5 text-sm text-ink2"><span className="font-semibold text-ink">{tab === "sent" ? displayName(r.r) : "Your note"}:</span> {r.response_note}</p>}
                {r.thanks_note && (
                  <div className="pop rounded-xl bg-ok/10 p-2.5 text-sm text-ink2">
                    <div className="font-semibold text-ok">💚 {tab === "received" ? `Thank-you from ${displayName(r.s)}` : "Your thank-you"}</div>
                    <p className="mt-0.5">{r.thanks_note}</p>
                  </div>
                )}
                {tab === "received" && r.status === "sent" && (
                  <div className="flex gap-2 pt-1"><button className="btn-ghost flex-1" onClick={() => setSheet({ id: r.id, mode: "declined", other: r.s })}>Decline</button><button className="btn-primary flex-1" onClick={() => setSheet({ id: r.id, mode: "accepted", other: r.s })}>Accept</button></div>
                )}
                {(r.status === "accepted" || r.status === "completed") && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {tab === "sent" && !r.thanks_note && <button data-haptic="send" className="btn-primary flex-1" onClick={() => setSheet({ id: r.id, mode: "thanks", other: r.r })}>Say thanks</button>}
                    {tab === "received" && r.status === "accepted" && <button className="btn-ghost flex-1" onClick={() => setSheet({ id: r.id, mode: "completed", other: r.s })}>Mark completed</button>}
                    <button className="btn-ghost flex-1" onClick={() => message(who)}>Message</button>
                  </div>
                )}
                {tab === "sent" && r.status === "sent" && (
                  <button className={`text-sm font-semibold underline ${confirmWithdraw === r.id ? "text-danger" : "text-muted"}`} onClick={() => withdraw(r)} onBlur={() => setConfirmWithdraw(null)}>
                    {confirmWithdraw === r.id ? "Tap again to withdraw" : "Withdraw referral"}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {sheet && <ReferralSheet {...sheet} onClose={() => setSheet(null)} onDone={load} />}
    </div>
  );
}
export default function Page() { return <Suspense><Referrals /></Suspense>; }
