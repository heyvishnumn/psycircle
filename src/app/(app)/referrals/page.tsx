"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { PersonRow } from "@/components/PersonRow";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Ref = { id: string; sender: string; recipient: string; client_age_group: string | null; concern: string; urgency: string; mode: string; language: string | null; city: string | null; notes: string | null; status: string; response_note: string | null; created_at: string; s: Profile; r: Profile };
const URG: Record<string, string> = { routine: "bg-cream", soon: "bg-[#F6E7B8]", urgent: "bg-accent text-onaccent" };

function Referrals() {
  const { me } = useAuth();
  const preset = useSearchParams().get("to");
  const canSend = me!.role === "registered" || me!.role === "unregistered";
  const canReceive = me!.role === "registered";
  const [tab, setTab] = useState(preset ? "new" : canReceive ? "received" : "sent");
  const [refs, setRefs] = useState<Ref[]>([]);
  const [q, setQ] = useState("");
  const [found, setFound] = useState<Profile[]>([]);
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
  useEffect(() => {
    if (tab !== "new" || to) return;
    const t = setTimeout(async () => {
      let qq = sb().from("profiles").select("*").eq("role", "registered").eq("accepts_referrals", true).eq("status", "active").neq("id", me!.id).limit(20);
      const s = q.replace(/[%,()]/g, "");
      if (s) qq = qq.or(`full_name.ilike.%${s}%,city.ilike.%${s}%,headline.ilike.%${s}%`);
      const { data } = await qq; setFound((data || []) as Profile[]);
    }, 250);
    return () => clearTimeout(t);
  }, [q, tab, to, me]);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const respond = async (id: string, status: string) => {
    const note = status === "declined" ? prompt("Optional: a short note for the referrer") : null;
    await sb().from("referrals").update({ status, response_note: note, responded_at: new Date().toISOString() }).eq("id", id); load();
  };
  const list = refs.filter((r) => (tab === "received" ? r.recipient === me!.id : r.sender === me!.id));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="h1">Referrals</h1>
      <p className="muted">Refer a client to a registered psychologist. Never include the client&apos;s name, contact details or anything that identifies them. Share those directly once the referral is accepted.</p>
      <div className="flex gap-1">
        {canReceive && <button onClick={() => setTab("received")} className={`rounded-full px-3 py-1.5 text-sm ${tab === "received" ? "bg-brand text-white" : "bg-white"}`}>Received</button>}
        {canSend && <button onClick={() => setTab("sent")} className={`rounded-full px-3 py-1.5 text-sm ${tab === "sent" ? "bg-brand text-white" : "bg-white"}`}>Sent</button>}
        {canSend && <button onClick={() => { setTab("new"); setMsg(""); }} className={`rounded-full px-3 py-1.5 text-sm ${tab === "new" ? "bg-brand text-white" : "bg-white"}`}>+ New referral</button>}
      </div>

      {!canSend && <div className="card muted">Referrals are for practising professionals. As a {me!.role}, you can&apos;t send or receive them.</div>}

      {tab === "new" && canSend && (msg ? <div className="card">{msg} <button className="underline" onClick={() => { setTab("sent"); }}>See sent referrals</button></div> : (
        <form className="card space-y-3" onSubmit={async (e) => {
          e.preventDefault(); if (!to) return;
          const { error } = await sb().from("referrals").insert({ ...form, sender: me!.id, recipient: to.id });
          if (error) setMsg(error.message); else { setMsg(`Referral sent to ${displayName(to)}.`); setTo(null); load(); }
        }}>
          <div>
            <label className="label">Refer to</label>
            {to ? <PersonRow p={to} right={<button type="button" className="text-sm underline" onClick={() => setTo(null)}>Change</button>} /> : (
              <>
                <input className="input" placeholder="Search registered psychologists by name, city or speciality" value={q} onChange={(e) => setQ(e.target.value)} />
                <div className="mt-1 max-h-60 divide-y divide-mist overflow-y-auto">{found.map((p) => <PersonRow key={p.id} p={p} right={<button type="button" className="btn-ghost" onClick={() => setTo(p)}>Choose</button>} />)}</div>
              </>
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
          <button className="btn-primary w-full" disabled={!to}>Send referral</button>
        </form>
      ))}

      {(tab === "received" || tab === "sent") && (
        <div className="space-y-3">
          {list.length === 0 && <div className="card muted">No referrals here yet.</div>}
          {list.map((r) => {
            const who = tab === "received" ? r.s : r.r;
            return (
              <div key={r.id} className="card space-y-2">
                <div className="flex items-center gap-2 text-sm">
                  <span className="font-semibold">{tab === "received" ? "From" : "To"} {displayName(who)}</span>
                  <span className="text-xs text-ink/40">{timeAgo(r.created_at)}</span>
                  <span className={`ml-auto rounded-full px-2 py-0.5 text-xs font-semibold ${URG[r.urgency]}`}>{r.urgency}</span>
                  <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-semibold capitalize text-brand">{r.status}</span>
                </div>
                <p className="font-medium">{r.concern}</p>
                <p className="text-sm text-ink/60">{[r.client_age_group, r.mode.replace("_", " "), r.language, r.city].filter(Boolean).join(" · ")}</p>
                {r.notes && <p className="rounded-lg bg-cream p-2 text-sm">{r.notes}</p>}
                {r.response_note && <p className="text-sm italic">Reply: {r.response_note}</p>}
                {tab === "received" && r.status === "sent" && (
                  <div className="flex gap-2"><button className="btn-primary" onClick={() => respond(r.id, "accepted")}>Accept</button><button className="btn-ghost" onClick={() => respond(r.id, "declined")}>Decline</button></div>
                )}
                {tab === "received" && r.status === "accepted" && <button className="btn-ghost" onClick={() => respond(r.id, "completed")}>Mark completed</button>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
export default function Page() { return <Suspense><Referrals /></Suspense>; }
