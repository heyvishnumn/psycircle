"use client";
import { DetailLoading, EmptyState } from "@/components/Skeleton";
import Link from "next/link";
import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { Verified } from "@/components/Verified";
import { ProfileMeter } from "@/components/ProfileMeter";
import { profileCompleteness } from "@/lib/completeness";
import { ReportDialog } from "@/components/ReportDialog";
import { uploadAvatar } from "@/components/ProfileForm";
import { usePresence, lastSeenText, isOnline } from "@/lib/presence";
import { Icon } from "@/components/Icon";
import { openChat } from "@/lib/connections";
import { displayName, type Profile } from "@/lib/types";
import { bodyLabel } from "@/lib/registrationBodies";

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
  const [more, setMore] = useState(false);
  const [phone, setPhone] = useState<string | null>(null);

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
    sb().rpc("member_phone", { uid: data.id }).then(({ data: ph }: { data: string | null }) => setPhone(ph || null));
    setJobs(j || []); setConn(c); setBlocked(!!b); setCount(n || 0);
  }, [username, me]);
  useEffect(() => { load(); }, [load]);
  useLive(load);

  const seen = usePresence(p && p.id !== me!.id ? [p.id] : []);
  if (p === undefined) return <DetailLoading label="Loading profile" />;
  if (p === null) return <EmptyState icon="user" tone="soft" title="No member with that username" text="They may have changed it, or left PsyHuddle." action={{ label: "Search for them", icon: "search", href: "/search" }} />;
  const self = p.id === me!.id;
  const exp = [p.experience_years ? `${p.experience_years} yr` : "", p.experience_months ? `${p.experience_months} mo` : ""].filter(Boolean).join(" ");

  return (
    <div className="space-y-4">
      <div className="-mx-4 -mt-3 sm:-mx-5 md:mx-0 md:mt-0 md:overflow-hidden md:rounded-3xl">
        <div className="relative h-[150px] overflow-hidden bg-brand">
          <span aria-hidden className="morph absolute -left-10 -top-12 h-48 w-48 bg-brand2" />
          <span aria-hidden className="morph absolute -bottom-20 -right-8 h-44 w-44 bg-accent" style={{ animationDelay: "-3s" }} />
          {!self && !blocked && (
            <div className="absolute right-3 top-3">
              <button className="grid h-11 w-11 place-items-center rounded-full bg-surface/85 text-ink backdrop-blur hover:bg-surface" aria-label="More options" onClick={() => setMore(!more)}><Icon name="more" size={20} /></button>
              {more && (
                <div className="menu w-48">
                  {conn?.status === "accepted" && <button onClick={async () => { setMore(false); if (confirm("Remove this connection?")) { await sb().from("connections").delete().eq("id", conn.id); load(); } }}>Remove connection</button>}
                  <button onClick={async () => { setMore(false); if (confirm(`Block ${p.full_name}? They won't be able to message or see your posts.`)) { await sb().from("blocks").insert({ blocker: me!.id, blocked: p.id }); load(); } }}>Block</button>
                  <button className="text-danger" onClick={() => { setMore(false); setReport(true); }}>Report</button>
                </div>
              )}
            </div>
          )}
        </div>
        <div className="relative -mt-[58px] px-4 pb-2 text-center sm:px-6">
          <div className="rise flex justify-center" style={{ "--i": 0 } as React.CSSProperties}>
            {self ? <label className="relative block cursor-pointer" title="Change photo">
                <span className="block rounded-full border-4 border-cream"><Avatar p={p} size={104} /></span>
                <span className="absolute bottom-1 right-1 grid h-9 w-9 place-items-center rounded-full border-[3px] border-cream bg-brand text-onbrand" aria-hidden><Icon name="camera" size={16} /></span>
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
              </label> : <span className="relative block rounded-full border-4 border-cream"><Avatar p={p} size={104} />{isOnline(seen[p.id]) && <span className="absolute bottom-2 right-2 h-5 w-5 rounded-full border-[3px] border-cream bg-ok" />}</span>}
          </div>
          <div className="rise" style={{ "--i": 1 } as React.CSSProperties}>
            <h1 className="mt-2.5 text-2xl font-bold tracking-tight">{displayName(p)} <Verified p={p} size={22} /></h1>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-sm text-muted"><Badge role={p.role} team={p.team_title} /><span>@{p.username}{seen[p.id] && <span className={isOnline(seen[p.id]) ? "font-semibold text-ok" : ""}> · {lastSeenText(seen[p.id])}</span>}</span></div>
            {p.headline && <p className="mt-2 text-[0.9375rem] text-ink2">{p.headline}</p>}
            <div className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-1 text-sm text-muted">
              {p.organisation && !p.hide_organisation && <span className="flex items-center gap-1"><Icon name="briefcase" size={15} />{p.organisation}</span>}
              {(p.city || p.country) && <span className="flex items-center gap-1"><Icon name="pin" size={15} />{[p.city, p.country].filter(Boolean).join(", ")}</span>}
              {phone && <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} className="flex items-center gap-1 hover:text-brandink"><Icon name="phone" size={15} />{phone}</a>}
            </div>
            {p.role === "registered" && (p.accepts_referrals
              ? <span className="mt-3 inline-flex items-center gap-2 rounded-full bg-accent/15 px-3 py-1.5 text-[0.8125rem] font-semibold text-accentink"><i className="blink h-2 w-2 rounded-full bg-accent" />Open to referrals</span>
              : <span className="mt-3 inline-block rounded-full bg-soft px-3 py-1.5 text-[0.8125rem] font-semibold text-muted">Not accepting referrals</span>)}
          </div>
          <div className={`rise mt-4 grid rounded-[18px] bg-surface px-1 py-3.5 ${exp ? "grid-cols-2" : "grid-cols-1"}`} style={{ "--i": 2 } as React.CSSProperties}>
            <div><b className="block text-[1.375rem] font-bold">{count}</b><small className="text-[0.8125rem] text-muted">Connections</small></div>
            {exp && <div><b className="block text-[1.375rem] font-bold">{exp}</b><small className="text-[0.8125rem] text-muted">Experience</small></div>}
          </div>
          {self && photo && <p className="mt-2 text-sm text-ink2">{photo}</p>}
          {self && !p.avatar_url && !photo && <p className="mt-2 text-sm text-muted">Tap your picture to add a photo.</p>}
          <div className="rise mt-4 flex flex-wrap gap-2.5" style={{ "--i": 3 } as React.CSSProperties}>
            {self ? (
              <>
                <Link href="/profile/edit" className="btn-primary min-h-12 flex-1">Edit profile</Link>
                <Link href="/saved" className="btn-ghost min-h-12 flex-1"><Icon name="bookmark" size={17} /> Saved</Link>
                <Link href="/settings" className="btn-ghost min-h-12 flex-1">Settings</Link>
                <Link href="/feedback?from=/profile" className="btn-ghost min-h-12 flex-1"><Icon name="flag" size={17} /> Report a problem</Link>
                {me!.is_admin && <Link href="/admin" className="btn-ghost min-h-12 flex-1">Admin</Link>}
              </>
            ) : blocked ? (
              <button className="btn-ghost" onClick={async () => { await sb().from("blocks").delete().match({ blocker: me!.id, blocked: p.id }); load(); }}>Unblock</button>
            ) : (
              <>
                {conn?.status === "accepted" ? (
                  <button className="btn-primary min-h-12 flex-1" onClick={async () => router.push(`/messages/${await openChat(p.id)}`)}><Icon name="chat" size={17} /> Message</button>
                ) : conn?.status === "pending" || (conn?.status === "declined" && conn.requester === me!.id) ? (
                  conn.status === "declined" || conn.requester === me!.id ? <button className="btn-ghost min-h-12 flex-1" onClick={async () => { if (confirm("Withdraw your connection request?")) { await sb().from("connections").delete().eq("id", conn.id); load(); } }}>Request sent · Withdraw</button>
                    : <button className="btn-primary min-h-12 flex-1" onClick={async () => { await sb().from("connections").update({ status: "accepted", responded_at: new Date().toISOString() }).eq("id", conn.id); load(); }}>Accept request</button>
                ) : asking ? (
                  <div className="flex w-full gap-2">
                    <input className="input" placeholder="Add a note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
                    <button className="btn-primary" onClick={async () => {
                      if (conn) await sb().from("connections").delete().eq("id", conn.id); // clear an old declined request
                      await sb().from("connections").insert({ requester: me!.id, addressee: p.id, note: note || null }); setAsking(false); load();
                    }}>Send</button>
                  </div>
                ) : <button className="btn-primary min-h-12 flex-1" onClick={() => setAsking(true)}><Icon name="plus" size={17} /> Connect</button>}
                {p.role === "registered" && p.accepts_referrals && (me!.role === "registered" || me!.role === "unregistered") && (
                  <Link href={`/referrals?to=${p.id}`} className="btn-ghost min-h-12 flex-1"><Icon name="send" size={16} /> Refer a client</Link>
                )}
              </>
            )}
          </div>
        </div>
      </div>
      {self && <ProfileMeter c={profileCompleteness(p, { workCount: jobs.length })} editLink />}
      {p.bio && <div className="card"><div className="label">About</div><p className="whitespace-pre-wrap leading-relaxed text-ink2">{p.bio}</p></div>}
      {(p.specialisations?.length > 0 || p.languages?.length > 0 || (p.session_modes?.length ?? 0) > 0) && (
        <div className="card space-y-3">
          {(p.session_modes?.length ?? 0) > 0 && <div><div className="label">Sessions</div><div className="flex flex-wrap gap-2">{(p.session_modes || []).map((m) => <span key={m} className="tag">{m}</span>)}</div></div>}
          {p.specialisations?.length > 0 && <div><div className="label">Specialisations</div><div className="flex flex-wrap gap-2">{p.specialisations.map((s) => <span key={s} className="tag text-brandink">{s}</span>)}</div></div>}
          {p.languages?.length > 0 && <div><div className="label">Languages</div><div className="flex flex-wrap gap-2">{p.languages.map((l) => <span key={l} className="tag">{l}</span>)}</div></div>}
        </div>
      )}
      {(p.role === "registered" || p.role === "unregistered") && (
        <div className="card"><div className="label">Registration</div><p>{p.not_registered ? "Not registered with any body" : p.licence_number ? `${p.licence_body ? bodyLabel(p.licence_body) : "Registered"} · ${p.licence_number}` : "Not provided"}</p>
          {p.verified_at
            ? <p className="mt-1 flex items-center gap-1.5 text-xs font-semibold text-brandink"><Verified p={p} size={14} />Checked by PsyHuddle on {new Date(p.verified_at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</p>
            : <p className="mt-1 text-xs text-muted">Self-reported. Not yet checked by PsyHuddle.</p>}</div>
      )}
      {jobs.length > 0 && (
        <div className="card"><div className="label">Experience</div>
          {jobs.map((j) => <div key={j.id} className="py-1.5"><div className="font-semibold">{j.title}</div><div className="text-sm text-muted">{j.organisation} {j.start_date && `· ${j.start_date.slice(0, 7)} to ${j.end_date ? j.end_date.slice(0, 7) : "present"}`}</div></div>)}
        </div>
      )}
      {report && <ReportDialog userId={p.id} onClose={() => setReport(false)} />}
    </div>
  );
}
