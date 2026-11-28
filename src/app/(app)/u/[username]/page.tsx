"use client";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { ReportDialog } from "@/components/ReportDialog";
import { uploadAvatar } from "@/components/ProfileForm";
import { usePresence, lastSeenText, isOnline } from "@/lib/presence";
import { openChat } from "@/lib/connections";
import { displayName, type Profile } from "@/lib/types";

type Job = { id: string; title: string; organisation: string | null; start_date: string | null; end_date: string | null };

export default function ProfilePage({ params }: { params: Promise<{ username: string }> }) {
  const { username } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const [p, setP] = useState<Profile | null | undefined>(undefined);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [conn, setConn] = useState<{ id: string; status: string; requester: string } | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [count, setCount] = useState(0);
  const [report, setReport] = useState(false);
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const [photo, setPhoto] = useState("");

  const load = useCallback(async () => {
    const { data } = await sb().from("profiles").select("*").eq("username", username.toLowerCase()).maybeSingle();
    setP(data);
    if (!data) return;
    const [{ data: j }, { data: c }, { data: b }, { count: n }] = await Promise.all([
      sb().from("work_history").select("*").eq("user_id", data.id).order("start_date", { ascending: false }),
      sb().from("connections").select("id,status,requester").or(`and(requester.eq.${me!.id},addressee.eq.${data.id}),and(requester.eq.${data.id},addressee.eq.${me!.id})`).maybeSingle(),
      sb().from("blocks").select("blocked").eq("blocker", me!.id).eq("blocked", data.id).maybeSingle(),
      sb().from("connections").select("id", { count: "exact", head: true }).eq("status", "accepted").or(`requester.eq.${data.id},addressee.eq.${data.id}`),
    ]);
    setJobs(j || []); setConn(c); setBlocked(!!b); setCount(n || 0);
  }, [username, me]);
  useEffect(() => { load(); }, [load]);

  const seen = usePresence(p && p.id !== me!.id ? [p.id] : []);
  if (p === undefined) return <p className="muted">Loading…</p>;
  if (p === null) return <div className="card">No member with that username.</div>;
  const self = p.id === me!.id;
  const exp = [p.experience_years ? `${p.experience_years} yr` : "", p.experience_months ? `${p.experience_months} mo` : ""].filter(Boolean).join(" ");

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="card">
        <div className="flex items-start gap-4">
          {self ? (
            <label className="relative shrink-0 cursor-pointer" title="Change photo">
              <Avatar p={p} size={84} />
              <span className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full border-2 border-white bg-coral text-sm text-ink" aria-hidden>📷</span>
              <input type="file" accept="image/*" className="hidden" aria-label="Change profile photo" onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
                setPhoto("Uploading photo…");
                try {
                  const url = await uploadAvatar(me!.id, f);
                  const { error } = await sb().from("profiles").update({ avatar_url: url }).eq("id", me!.id);
                  if (error) throw error;
                  setP({ ...p, avatar_url: url }); setPhoto("Photo updated.");
                } catch (x) { setPhoto((x as Error).message); }
              }} />
            </label>
          ) : <Avatar p={p} size={84} />}
          <div className="min-w-0 flex-1">
            <h1 className="font-serif text-2xl font-semibold">{displayName(p)}</h1>
            <div className="text-sm text-ink/50">@{p.username}</div>
            {seen[p.id] && <div className={`text-xs ${isOnline(seen[p.id]) ? "text-green-700" : "text-ink/50"}`}>{isOnline(seen[p.id]) ? "● " : ""}{lastSeenText(seen[p.id])}</div>}
            <div className="mt-1"><Badge role={p.role} /></div>
            {p.headline && <p className="mt-2">{p.headline}</p>}
            <p className="mt-1 text-sm text-ink/60">{[p.organisation && !p.hide_organisation ? p.organisation : null, [p.city, p.country].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p>
            <p className="mt-1 text-sm text-ink/60">{count} connections{exp && ` · ${exp} experience`}</p>
          </div>
        </div>
        {self && photo && <p className="mt-2 text-sm text-ink/70">{photo}</p>}
        {self && !p.avatar_url && !photo && <p className="mt-2 text-sm text-ink/60">Tap your picture to add a photo.</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          {self ? (
            <>
              <Link href="/profile/edit" className="btn-primary">Edit profile</Link>
              <Link href="/settings" className="btn-ghost">Settings</Link>
              {me!.is_admin && <Link href="/admin" className="btn-ghost">Admin</Link>}
            </>
          ) : blocked ? (
            <button className="btn-ghost" onClick={async () => { await sb().from("blocks").delete().match({ blocker: me!.id, blocked: p.id }); load(); }}>Unblock</button>
          ) : (
            <>
              {conn?.status === "accepted" ? (
                <button className="btn-primary" onClick={async () => router.push(`/messages/${await openChat(p.id)}`)}>Message</button>
              ) : conn?.status === "pending" || (conn?.status === "declined" && conn.requester === me!.id) ? (
                conn.status === "declined" ? <span className="btn-ghost">Request sent</span> :
                conn.requester === me!.id ? <span className="btn-ghost">Request sent</span>
                  : <button className="btn-primary" onClick={async () => { await sb().from("connections").update({ status: "accepted", responded_at: new Date().toISOString() }).eq("id", conn.id); load(); }}>Accept request</button>
              ) : asking ? (
                <div className="flex w-full gap-2">
                  <input className="input" placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
                  <button className="btn-primary" onClick={async () => {
                    if (conn) await sb().from("connections").delete().eq("id", conn.id); // clear an old declined request
                    await sb().from("connections").insert({ requester: me!.id, addressee: p.id, note: note || null }); setAsking(false); load();
                  }}>Send</button>
                </div>
              ) : <button className="btn-primary" onClick={() => setAsking(true)}>Connect</button>}
              {p.role === "registered" && p.accepts_referrals && (me!.role === "registered" || me!.role === "unregistered") && (
                <Link href={`/referrals?to=${p.id}`} className="btn-coral">Refer a client</Link>
              )}
              {conn?.status === "accepted" && <button className="btn-ghost" onClick={async () => { if (confirm("Remove this connection?")) { await sb().from("connections").delete().eq("id", conn.id); load(); } }}>Remove connection</button>}
              <button className="btn-ghost" onClick={async () => { if (confirm(`Block ${p.full_name}? They won't be able to message or see your posts.`)) { await sb().from("blocks").insert({ blocker: me!.id, blocked: p.id }); load(); } }}>Block</button>
              <button className="btn-ghost text-red-700" onClick={() => setReport(true)}>Report</button>
            </>
          )}
        </div>
      </div>
      {p.bio && <div className="card"><div className="label">About</div><p className="whitespace-pre-wrap">{p.bio}</p></div>}
      {(p.specialisations?.length > 0 || p.languages?.length > 0) && (
        <div className="card space-y-3">
          {p.specialisations?.length > 0 && <div><div className="label">Specialisations</div><div className="flex flex-wrap gap-2">{p.specialisations.map((s) => <span key={s} className="rounded-full bg-cream px-3 py-1 text-sm">{s}</span>)}</div></div>}
          {p.languages?.length > 0 && <div><div className="label">Languages</div><p>{p.languages.join(", ")}</p></div>}
        </div>
      )}
      {(p.role === "registered" || p.role === "unregistered") && (
        <div className="card"><div className="label">Registration</div><p>{p.not_registered ? "Not registered with any body" : p.licence_number ? `${p.licence_body || "Registered"} · ${p.licence_number}` : "Not provided"}</p>
          <p className="mt-1 text-xs text-ink/50">Self-reported. PsyCircle doesn&apos;t verify licences in this pilot.</p></div>
      )}
      {jobs.length > 0 && (
        <div className="card"><div className="label">Experience</div>
          {jobs.map((j) => <div key={j.id} className="py-1.5"><div className="font-semibold">{j.title}</div><div className="text-sm text-ink/60">{j.organisation} {j.start_date && `· ${j.start_date.slice(0, 7)} to ${j.end_date ? j.end_date.slice(0, 7) : "present"}`}</div></div>)}
        </div>
      )}
      {report && <ReportDialog userId={p.id} onClose={() => setReport(false)} />}
    </div>
  );
}
