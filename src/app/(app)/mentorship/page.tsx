"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { openChat } from "@/lib/connections";
import { MENTOR_TOPICS } from "@/lib/grow";
import { useAuth } from "@/components/Auth";
import { Seg } from "@/components/Seg";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { GrowNav } from "@/components/GrowNav";
import { ReportDialog } from "@/components/ReportDialog";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Offer = { user_id: string; topics: string[]; note: string | null; open: boolean; created_at: string; p: Profile };
type Req = { id: string; mentee: string; mentor: string; topic: string; message: string; status: string; response_note: string | null; created_at: string; responded_at: string | null; me_p: Profile; mr_p: Profile };
const STATUS: Record<string, [string, string]> = {
  pending: ["Waiting", "bg-accent/15 text-accentink"], accepted: ["Mentoring", "bg-ok/15 text-ok"],
  declined: ["Declined", "bg-danger/15 text-danger"], withdrawn: ["Withdrawn", "bg-soft text-ink2"], ended: ["Ended", "bg-soft text-ink2"],
};
const RANK: Record<string, number> = { registered: 0, unregistered: 1, researcher: 2, student: 3 };
const expText = (p: Profile) => (p.experience_years ? `${p.experience_years}+ yr experience` : "");

function Mentorship() {
  const { me } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const canMentor = me!.role !== "student";
  const [tab, setTab] = useState(params.get("tab") || "find");
  const [offers, setOffers] = useState<Offer[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [topic, setTopic] = useState("");
  const [q, setQ] = useState("");
  const [asking, setAsking] = useState<string | null>(null);
  const [form, setForm] = useState({ topic: "", message: "" });
  const [err, setErr] = useState("");
  const [toast, setToast] = useState("");
  const [declining, setDeclining] = useState<string | null>(null);
  const [declineNote, setDeclineNote] = useState("");
  const [report, setReport] = useState<{ user: string; text: string } | null>(null);
  // My own offer (the "Offer to mentor" tab)
  const [mine, setMine] = useState<{ topics: string[]; note: string; open: boolean; saved: boolean }>({ topics: [], note: "", open: true, saved: false });
  const [offerMsg, setOfferMsg] = useState("");
  const seeded = useRef(false);

  const load = useCallback(async () => {
    const [{ data: o }, { data: r }] = await Promise.all([
      sb().from("mentor_offers").select("*, p:profiles!mentor_offers_user_id_fkey(*)").order("created_at", { ascending: false }),
      sb().from("mentor_requests").select("*, me_p:profiles!mentor_requests_mentee_fkey(*), mr_p:profiles!mentor_requests_mentor_fkey(*)").order("created_at", { ascending: false }),
    ]);
    const all = (o || []) as Offer[];
    setOffers(all);
    setReqs((r || []) as Req[]);
    // Fill the "My offer" form once, from the saved offer, without overwriting edits on later refreshes.
    const own = all.find((x) => x.user_id === me!.id);
    if (!seeded.current) { seeded.current = true; if (own) setMine({ topics: own.topics, note: own.note || "", open: own.open, saved: true }); }
  }, [me]);
  useEffect(() => { load(); }, [load]);
  useLive(load);

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(""), 2500); };
  const openWith = (mentor: string) => reqs.find((r) => r.mentee === me!.id && r.mentor === mentor && (r.status === "pending" || r.status === "accepted"));
  const s = q.trim().toLowerCase();
  const mentors = offers
    .filter((o) => o.open && o.user_id !== me!.id && o.p?.status === "active")
    .filter((o) => !topic || o.topics.includes(topic))
    .filter((o) => !s || [o.p.full_name, o.p.city, o.p.headline, o.p.organisation, ...(o.p.specialisations || [])].some((x) => x?.toLowerCase().includes(s)))
    .sort((a, b) => RANK[a.p.role] - RANK[b.p.role] || (b.p.experience_years || 0) - (a.p.experience_years || 0));
  const incoming = reqs.filter((r) => r.mentor === me!.id);
  const outgoing = reqs.filter((r) => r.mentee === me!.id);
  const waiting = incoming.filter((r) => r.status === "pending").length;

  const ask = async (mentor: Offer) => {
    setErr("");
    if (form.message.trim().length < 10) { setErr("Please write a little more (at least 10 characters)."); return; }
    const { error } = await sb().from("mentor_requests").insert({ mentee: me!.id, mentor: mentor.user_id, topic: form.topic || mentor.topics[0], message: form.message.trim() });
    if (error) { setErr(error.code === "23505" ? "You already have an open request with this mentor." : error.message); return; }
    setAsking(null); setForm({ topic: "", message: "" }); flash(`Request sent to ${displayName(mentor.p)}`); load();
  };
  const setStatus = async (r: Req, status: string, note?: string) => {
    const { error } = await sb().from("mentor_requests").update({ status, ...(note !== undefined ? { response_note: note || null } : {}) }).eq("id", r.id);
    if (error) flash(error.message); else { setDeclining(null); setDeclineNote(""); load(); }
  };
  const message = async (otherId: string) => {
    try { router.push(`/messages/${await openChat(otherId)}`); } catch { flash("You need to be connected to message. Check your Network."); }
  };

  const tabs: [string, React.ReactNode][] = [
    ["find", "Find a mentor"],
    ["requests", `Requests${waiting ? ` (${waiting})` : ""}`],
    ...(canMentor ? [["offer", mine.saved ? (mine.open ? "My offer" : "My offer (paused)") : "Offer to mentor"] as [string, React.ReactNode]] : []),
  ];

  const reqCard = (r: Req, asMentor: boolean, i: number) => {
    const who = asMentor ? r.me_p : r.mr_p;
    const [label, tone] = STATUS[r.status] || [r.status, "bg-soft text-ink2"];
    return (
      <div key={r.id} className="card rise space-y-2.5" style={{ "--i": i } as React.CSSProperties}>
        <div className="flex items-center gap-2.5">
          <Link href={`/u/${who.username}`}><Avatar p={who} size={42} /></Link>
          <div className="min-w-0 flex-1">
            <Link href={`/u/${who.username}`} className="block truncate font-semibold">{asMentor ? "From" : "To"} {displayName(who)}</Link>
            <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted"><Badge role={who.role} /> {timeAgo(r.created_at)}</div>
          </div>
          <span className={`pop whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold ${tone}`}>{asMentor && r.status === "pending" ? "New" : label}</span>
        </div>
        <div><span className="tag">{r.topic}</span></div>
        <p className="whitespace-pre-wrap text-ink2">{r.message}</p>
        {r.response_note && <p className="rounded-xl bg-cream p-2.5 text-sm text-ink2">Reply: {r.response_note}</p>}
        {asMentor && r.status === "pending" && (declining === r.id ? (
          <div className="space-y-2">
            <textarea className="input min-h-16" maxLength={500} placeholder="Optional: a kind note, e.g. who else might help" value={declineNote} onChange={(e) => setDeclineNote(e.target.value)} />
            <div className="flex gap-2"><button className="btn-ghost flex-1" onClick={() => setDeclining(null)}>Back</button><button className="btn-dark flex-1" onClick={() => setStatus(r, "declined", declineNote.trim())}>Send decline</button></div>
          </div>
        ) : (
          <>
            <p className="text-[13px] text-muted">Accepting connects you both, so you can message each other.</p>
            <div className="flex gap-2"><button className="btn-ghost flex-1" onClick={() => { setDeclining(r.id); setDeclineNote(""); }}>Decline</button><button data-haptic="send" className="btn-primary flex-1" onClick={() => setStatus(r, "accepted")}>Accept</button></div>
          </>
        ))}
        {!asMentor && r.status === "pending" && <button className="btn-ghost" onClick={() => setStatus(r, "withdrawn")}>Withdraw request</button>}
        {r.status === "accepted" && (
          <div className="flex flex-wrap gap-2">
            <button className="btn-primary flex-1" onClick={() => message(who.id)}>Message</button>
            <button className="btn-ghost" onClick={() => { if (confirm("End this mentorship? You'll stay connected.")) setStatus(r, "ended"); }}>End</button>
          </div>
        )}
        <button className="text-[13px] font-semibold text-muted underline-offset-2 hover:text-danger hover:underline" onClick={() => setReport({ user: who.id, text: `Mentorship request about "${r.topic}": ` })}>Report</button>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <GrowNav at="mentorship" />
      <div>
        <h1 className="h1">Ask a senior</h1>
        <p className="muted mt-1">Students and early researchers can ask experienced members for guidance on one topic at a time. Mentors choose their topics and can pause any time.</p>
      </div>
      <Seg items={tabs} value={tab} onChange={(k) => { setTab(k); setOfferMsg(""); }} />

      {tab === "find" && (
        <div className="space-y-3">
          <input className="input" placeholder="Search mentors by name, city or speciality" value={q} onChange={(e) => setQ(e.target.value)} />
          <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-5 sm:px-5">
            {["", ...MENTOR_TOPICS].map((t) => (
              <button key={t || "all"} data-haptic="tick" onClick={() => setTopic(t)} className={`${topic === t ? "chip-on" : "chip-off"} !min-h-9 shrink-0 !px-3 !text-sm`}>{t || "All topics"}</button>
            ))}
          </div>
          {mentors.length === 0 && (
            <div className="card muted">
              {offers.some((o) => o.open && o.user_id !== me!.id) ? "No mentors match that yet. Try another topic." : "No mentors have signed up yet."}
              {canMentor && !mine.saved && <> You could be the first: <button className="underline" onClick={() => setTab("offer")}>offer to mentor</button>.</>}
            </div>
          )}
          {mentors.map((o, i) => {
            const open = openWith(o.user_id);
            return (
              <div key={o.user_id} className="card rise space-y-3" style={{ "--i": i } as React.CSSProperties}>
                <Link href={`/u/${o.p.username}`} className="flex items-center gap-3">
                  <Avatar p={o.p} size={48} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{displayName(o.p)}</div>
                    <div className="flex flex-wrap items-center gap-1.5 text-[13px] text-muted"><Badge role={o.p.role} /><span className="truncate">{[o.p.headline, expText(o.p), o.p.city].filter(Boolean).join(" · ")}</span></div>
                  </div>
                </Link>
                <div className="flex flex-wrap gap-1.5">{o.topics.map((t) => <span key={t} className={`tag ${t === topic ? "!border-ink !text-ink" : ""}`}>{t}</span>)}</div>
                {o.note && <p className="whitespace-pre-wrap text-sm text-ink2">{o.note}</p>}
                {open ? (
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full px-3 py-1.5 text-sm font-bold ${STATUS[open.status][1]}`}>{open.status === "pending" ? "Request sent" : "Your mentor"}</span>
                    {open.status === "accepted" ? <button className="btn-primary ml-auto" onClick={() => message(o.user_id)}>Message</button> : <button className="btn-ghost ml-auto" onClick={() => setTab("requests")}>See request</button>}
                  </div>
                ) : asking === o.user_id ? (
                  <form className="space-y-2.5 rounded-2xl bg-cream p-3" onSubmit={(e) => { e.preventDefault(); ask(o); }}>
                    <div><label className="label">Topic</label>
                      <select className="input" value={form.topic || o.topics[0]} onChange={(e) => setForm({ ...form, topic: e.target.value })}>{o.topics.map((t) => <option key={t}>{t}</option>)}</select></div>
                    <div><label className="label">What would you like help with?</label>
                      <textarea required className="input min-h-24" maxLength={1000} placeholder="A line about you, and what you'd like guidance on. No client details." value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} /></div>
                    {err && <p className="text-sm text-danger">{err}</p>}
                    <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={() => { setAsking(null); setErr(""); }}>Cancel</button><button data-haptic="send" className="btn-primary flex-1">Send request</button></div>
                  </form>
                ) : (
                  <button className="btn-primary w-full" onClick={() => { setAsking(o.user_id); setForm({ topic: topic && o.topics.includes(topic) ? topic : o.topics[0], message: "" }); setErr(""); }}>Ask for mentoring</button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === "requests" && (
        <div className="space-y-4">
          {canMentor && (
            <section className="space-y-3">
              <h2 className="sec">Asked of me</h2>
              {incoming.length === 0 && <div className="card muted">{mine.saved ? "No requests yet." : <>Nobody can ask you yet. <button className="underline" onClick={() => setTab("offer")}>Offer to mentor</button> to appear in the list.</>}</div>}
              {incoming.map((r, i) => reqCard(r, true, i))}
            </section>
          )}
          <section className="space-y-3">
            <h2 className="sec">My requests</h2>
            {outgoing.length === 0 && <div className="card muted">You haven&apos;t asked anyone yet. <button className="underline" onClick={() => setTab("find")}>Find a mentor</button>.</div>}
            {outgoing.map((r, i) => reqCard(r, false, i))}
          </section>
        </div>
      )}

      {tab === "offer" && canMentor && (
        <form className="card space-y-4" onSubmit={async (e) => {
          e.preventDefault(); setOfferMsg("");
          if (!mine.topics.length) { setOfferMsg("Pick at least one topic."); return; }
          const { error } = await sb().from("mentor_offers").upsert({ user_id: me!.id, topics: mine.topics, note: mine.note.trim() || null, open: mine.open });
          if (error) setOfferMsg(error.message); else { setMine({ ...mine, saved: true }); setOfferMsg(mine.open ? "Saved. You're listed as a mentor." : "Saved. Your offer is paused and hidden."); load(); }
        }}>
          <div>
            <label className="label">Topics you can help with</label>
            <div className="flex flex-wrap gap-2">
              {MENTOR_TOPICS.map((t) => {
                const on = mine.topics.includes(t);
                return <button type="button" key={t} data-haptic="tick" onClick={() => setMine({ ...mine, topics: on ? mine.topics.filter((x) => x !== t) : [...mine.topics, t] })} className={`${on ? "chip-on" : "chip-off"} !min-h-9 !px-3 !text-sm`}>{t}</button>;
              })}
            </div>
          </div>
          <div>
            <label className="label">A note for mentees (optional)</label>
            <textarea className="input min-h-20" maxLength={600} placeholder="e.g. Happy to do a 30 minute call once a month. Best for students in Bengaluru or online." value={mine.note} onChange={(e) => setMine({ ...mine, note: e.target.value })} />
          </div>
          <label className="flex items-center gap-2.5 text-[15px] font-semibold"><input type="checkbox" className="h-5 w-5 accent-[rgb(var(--brand))]" checked={mine.open} onChange={(e) => setMine({ ...mine, open: e.target.checked })} /> Taking new requests</label>
          {offerMsg && <p className="text-sm font-semibold text-ink">{offerMsg}</p>}
          <div className="flex gap-2">
            {mine.saved && <button type="button" className="btn-ghost" onClick={async () => { if (!confirm("Stop offering mentoring? Existing mentorships stay as they are.")) return; await sb().from("mentor_offers").delete().eq("user_id", me!.id); setMine({ topics: [], note: "", open: true, saved: false }); setOfferMsg("You're no longer listed."); load(); }}>Stop offering</button>}
            <button data-haptic="send" className="btn-primary flex-1">{mine.saved ? "Save changes" : "Offer to mentor"}</button>
          </div>
        </form>
      )}
      {!canMentor && tab === "find" && <p className="muted text-center text-[13px]">Mentoring is offered by professionals and researchers. Students can ask.</p>}

      {toast && <div className="slidein fixed inset-x-4 bottom-28 z-40 mx-auto max-w-sm rounded-full bg-ink px-4 py-2.5 text-center text-sm font-semibold text-cream shadow-pop md:bottom-8">{toast}</div>}
      {report && <ReportDialog userId={report.user} initialText={report.text} onClose={() => setReport(null)} />}
    </div>
  );
}
export default function Page() { return <Suspense><Mentorship /></Suspense>; }
