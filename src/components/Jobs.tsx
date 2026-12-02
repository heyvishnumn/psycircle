"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { friendlyError, toast } from "@/lib/toast";
import { openChat } from "@/lib/connections";
import { COUNTRIES } from "@/lib/countries";
import { displayName, timeAgo, type Role } from "@/lib/types";
import {
  JOB_REPORT_REASONS, OPEN_TO_LABEL, TYPE_LABEL, TYPE_TONE, WORKPLACE_LABEL, closingSoon, closingText, isClosed, placeText, today,
  type ApplyHow, type Job, type JobType, type Workplace,
} from "@/lib/jobs";
import { useAuth } from "./Auth";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { Icon } from "./Icon";
import { SearchSelect } from "./SearchSelect";

/** A square tile with the organisation's initials, so each card has something to anchor the eye. */
export function OrgTile({ name, big = false }: { name: string; big?: boolean }) {
  const ini = name.replace(/[^\p{L}\p{N} ]/gu, "").split(/\s+/).filter((w) => w && !/^(of|the|and|for|&)$/i.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase() || "?";
  return (
    <span aria-hidden className={`grid shrink-0 place-items-center rounded-2xl border-[1.5px] border-ink bg-surface font-display font-extrabold text-ink ${big ? "h-[68px] w-[68px] text-2xl" : "h-14 w-14 text-xl"}`}>
      <span className="relative">{ini}<span className="absolute -right-2 -top-1 h-2 w-2 rounded-full bg-accent" /></span>
    </span>
  );
}

export function JobTags({ j }: { j: Job }) {
  const closed = isClosed(j);
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[0.7812rem] font-bold">
      {closed && <span className="rounded-full bg-soft px-2.5 py-0.5 text-muted">Closed</span>}
      <span className={`rounded-full px-2.5 py-0.5 ${TYPE_TONE[j.job_type]}`}>{TYPE_LABEL[j.job_type]}</span>
      <span className="rounded-full border-[1.5px] border-mist px-2.5 py-0.5 text-ink2">{WORKPLACE_LABEL[j.workplace]}</span>
      {!closed && closingSoon(j) && <span className="rounded-full bg-accent px-2.5 py-0.5 text-onaccent">{closingText(j)}</span>}
    </div>
  );
}

export function JobCard({ j, i = 0 }: { j: Job; i?: number }) {
  const closed = isClosed(j);
  const close = closingText(j);
  return (
    <Link href={`/jobs/${j.id}`} data-haptic="tick" className={`card rise block space-y-3 transition hover:border-ink/40 ${closed ? "opacity-70" : ""}`} style={{ "--i": i } as React.CSSProperties}>
      <div className="flex gap-3">
        <OrgTile name={j.organisation} />
        <div className="min-w-0 flex-1">
          <h2 className="text-[1.0625rem] font-extrabold leading-snug">{j.title}</h2>
          <div className="truncate text-[0.9375rem] font-semibold text-ink2">{j.organisation}</div>
          <div className="mt-0.5 flex items-center gap-1 text-sm text-muted"><Icon name="pin" size={15} /><span className="truncate">{placeText(j)}</span></div>
        </div>
      </div>
      <JobTags j={j} />
      {(j.pay || j.experience) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
          {j.pay && <span><span className="text-muted">Pay </span><span className="font-semibold">{j.pay}</span></span>}
          {j.experience && <span><span className="text-muted">Experience </span><span className="font-semibold">{j.experience}</span></span>}
        </div>
      )}
      {j.open_to.length > 0 && <p className="text-sm text-muted">Suits {j.open_to.map((r) => OPEN_TO_LABEL[r].toLowerCase()).join(", ")}</p>}
      <div className="flex items-center gap-2 border-t border-mist pt-2.5 text-[0.8125rem] text-muted">
        {j.p && <><Avatar p={j.p} size={22} /><span className="truncate">Posted by <span className="font-semibold text-ink2">{displayName(j.p)}</span> · {timeAgo(j.created_at)}</span></>}
        {close && !closingSoon(j) && !closed && <span className="ml-auto shrink-0">{close}</span>}
        {j.hidden && <span className="ml-auto shrink-0 font-bold text-danger">Hidden after reports</span>}
      </div>
    </Link>
  );
}

export function PosterRow({ j }: { j: Job }) {
  if (!j.p) return null;
  return (
    <Link href={`/u/${j.p.username}`} className="flex min-w-0 items-center gap-3">
      <Avatar p={j.p} size={44} />
      <span className="min-w-0">
        <span className="block text-[0.8125rem] text-muted">Posted by · {timeAgo(j.created_at)}</span>
        <span className="flex flex-wrap items-center gap-1.5"><span className="font-bold">{displayName(j.p)}</span><Badge role={j.p.role} team={j.p.team_title} /></span>
      </span>
    </Link>
  );
}

type ConnRow = { id: string; requester: string; addressee: string; status: string };

/** How to apply: an outside link, an email, or a message to the poster (connect first if needed, since chats are between connections). */
export function ApplyBox({ j, conn, onChange }: { j: Job; conn: ConnRow | null; onChange: () => void }) {
  const { me } = useAuth();
  const router = useRouter();
  if (j.poster === me!.id) return null;
  if (isClosed(j)) return <p className="rounded-2xl bg-soft px-4 py-3 text-center text-sm font-semibold text-ink2">This opening is closed to new applications.</p>;
  const msg = async () => { try { router.push(`/messages/${await openChat(j.poster)}`); } catch { toast.error("Messaging isn't available with this member."); } };
  const ask = async () => {
    if (conn) await sb().from("connections").delete().eq("id", conn.id); // clear an old declined request
    const { error } = await sb().from("connections").insert({ requester: me!.id, addressee: j.poster, note: `About your opening: ${j.title} at ${j.organisation}`.slice(0, 200) });
    if (error) toast.error(friendlyError(error, "send the request")); else { toast.ok("Connection request sent", "You can message them about the role once they accept."); onChange(); }
  };
  let messageBtn: React.ReactNode;
  if (conn?.status === "accepted") messageBtn = <button data-haptic="send" className={j.apply_how === "message" ? "btn-primary w-full" : "btn-ghost w-full"} onClick={msg}><Icon name="chat" size={18} /> Message {j.p ? displayName(j.p).split(" ").slice(0, 2).join(" ") : "the poster"}</button>;
  else if (conn?.status === "pending" && conn.requester === me!.id) messageBtn = <span className="block rounded-full bg-soft px-4 py-2.5 text-center text-sm font-bold text-ink2">Connection request sent. You can message once they accept.</span>;
  else if (conn?.status === "pending") messageBtn = <Link href="/network?tab=requests" className="btn-primary w-full">They asked to connect. Respond</Link>;
  else messageBtn = <button data-haptic="send" className={j.apply_how === "message" ? "btn-primary w-full" : "btn-ghost w-full"} onClick={ask}><Icon name="users" size={18} /> {j.apply_how === "message" ? "Connect to apply" : "Connect to ask a question"}</button>;

  return (
    <div className="space-y-2">
      {j.apply_how === "link" && j.apply_link && <a href={j.apply_link} target="_blank" rel="noopener noreferrer nofollow" data-haptic="send" className="btn-primary w-full"><Icon name="link" size={18} /> Apply on their site</a>}
      {j.apply_how === "email" && j.apply_email && (
        <a href={`mailto:${j.apply_email}?subject=${encodeURIComponent(`Application: ${j.title} (via PsyHuddle)`)}`} data-haptic="send" className="btn-primary w-full"><Icon name="send" size={18} /> Email your application</a>
      )}
      {messageBtn}
      {j.apply_how === "email" && j.apply_email && <p className="text-center text-[0.8125rem] text-muted">Applications go to <span className="font-semibold text-ink2">{j.apply_email}</span></p>}
      {j.apply_how === "message" && conn?.status !== "accepted" && <p className="text-center text-[0.8125rem] text-muted">The poster asks applicants to message them here. Chats open once you&apos;re connected.</p>}
    </div>
  );
}

const BLANK = {
  title: "", organisation: "", job_type: "full_time" as JobType, workplace: "on_site" as Workplace, city: "", country: "India",
  open_to: [] as Role[], experience: "", qualifications: "", pay: "", description: "", apply_how: "message" as ApplyHow,
  apply_link: "", apply_email: "", closes_on: "",
};

export function JobForm({ edit, onSaved, onCancel }: { edit?: Job; onSaved: (id: string) => void; onCancel: () => void }) {
  const { me } = useAuth();
  const [f, setF] = useState(() => edit ? {
    title: edit.title, organisation: edit.organisation, job_type: edit.job_type, workplace: edit.workplace, city: edit.city || "", country: edit.country || "",
    open_to: edit.open_to, experience: edit.experience || "", qualifications: edit.qualifications || "", pay: edit.pay || "", description: edit.description,
    apply_how: edit.apply_how, apply_link: edit.apply_link || "", apply_email: edit.apply_email || "", closes_on: edit.closes_on || "",
  } : { ...BLANK, organisation: me?.hide_organisation ? "" : me?.organisation || "", city: me?.city || "", country: me?.country || "India" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }));
  const chip = (on: boolean) => (on ? "chip-on !min-h-10 !px-3 !text-sm" : "chip-off !min-h-10 !px-3 !text-sm");
  const remote = f.workplace === "remote";

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault(); setErr("");
    if (me!.status !== "active") return setErr(me!.status === "waitlisted" ? "You're on the pilot waiting list, so you can't post openings yet. You'll be able to once you're let in." : "Your account is on hold, so you can't post openings right now.");
    const row = {
      title: f.title.trim(), organisation: f.organisation.trim(), job_type: f.job_type, workplace: f.workplace,
      city: f.city.trim() || null, country: f.country || null, open_to: f.open_to, experience: f.experience.trim() || null,
      qualifications: f.qualifications.trim() || null, pay: f.pay.trim() || null, description: f.description.trim(), apply_how: f.apply_how,
      apply_link: f.apply_how === "link" ? f.apply_link.trim() : null, apply_email: f.apply_how === "email" ? f.apply_email.trim() : null,
      closes_on: f.closes_on || null,
    };
    if (row.title.length < 3) return setErr("Add the role, for example Counselling Psychologist.");
    if (row.organisation.length < 2) return setErr("Add the organisation, clinic or lab name.");
    if (!remote && !row.city && !row.country) return setErr("Add the city for an on-site or hybrid role.");
    if (row.description.length < 20) return setErr("Describe the role in a little more detail (at least 20 characters).");
    if (f.apply_how === "link" && !/^https?:\/\/\S+\.\S+/i.test(row.apply_link || "")) return setErr("Add the application link, starting with https://");
    if (f.apply_how === "email" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.apply_email || "")) return setErr("Add a valid email address for applications.");
    if (!edit && row.closes_on && row.closes_on < today()) return setErr("The closing date has already passed.");
    setBusy(true);
    const res = edit
      ? await sb().from("job_posts").update(row).eq("id", edit.id).select("id").single()
      : await sb().from("job_posts").insert({ ...row, poster: me!.id }).select("id").single();
    setBusy(false);
    if (res.error) { const m = friendlyError(res.error, "save the opening"); setErr(m); toast.error(m); return; }
    if (edit) toast.ok("Opening updated"); else toast.ok("Your opening is posted", "Members can now find it under Jobs.");
    onSaved(res.data.id);
  };

  return (
    <form className="card slidein space-y-4" onSubmit={save}>
      <h2 className="font-display text-xl font-extrabold">{edit ? "Edit opening" : "Post an opening"}</h2>
      <div><label className="label" htmlFor="jb-title">Role</label><input id="jb-title" className="input" required maxLength={120} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Child Psychologist, Research Assistant" /></div>
      <div><label className="label" htmlFor="jb-org">Organisation</label><input id="jb-org" className="input" required maxLength={120} value={f.organisation} onChange={(e) => set("organisation", e.target.value)} placeholder="Clinic, hospital, school, NGO, university or lab" /></div>
      <div>
        <span className="label">Type</span>
        <div className="flex flex-wrap gap-2">{(Object.keys(TYPE_LABEL) as JobType[]).map((k) => <button type="button" key={k} data-haptic="tick" className={chip(f.job_type === k)} onClick={() => set("job_type", k)}>{TYPE_LABEL[k]}</button>)}</div>
      </div>
      <div>
        <span className="label">Where</span>
        <div className="flex flex-wrap gap-2">{(Object.keys(WORKPLACE_LABEL) as Workplace[]).map((k) => <button type="button" key={k} data-haptic="tick" className={chip(f.workplace === k)} onClick={() => set("workplace", k)}>{WORKPLACE_LABEL[k]}</button>)}</div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="jb-city">City {remote && <span className="normal-case">(optional)</span>}</label><input id="jb-city" className="input" maxLength={80} value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="e.g. Chennai" /></div>
        <div><span className="label">Country {remote && <span className="normal-case">(optional)</span>}</span><SearchSelect value={f.country} options={COUNTRIES} onChange={(v) => set("country", v)} ariaLabel="Country" /></div>
      </div>
      <div>
        <span className="label">Who it suits <span className="normal-case">(leave blank for anyone)</span></span>
        <div className="flex flex-wrap gap-2">{(Object.keys(OPEN_TO_LABEL) as Role[]).map((r) => <button type="button" key={r} data-haptic="tick" className={chip(f.open_to.includes(r))} onClick={() => set("open_to", f.open_to.includes(r) ? f.open_to.filter((x) => x !== r) : [...f.open_to, r])}>{OPEN_TO_LABEL[r]}</button>)}</div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="jb-exp">Experience <span className="normal-case">(optional)</span></label><input id="jb-exp" className="input" maxLength={80} value={f.experience} onChange={(e) => set("experience", e.target.value)} placeholder="e.g. Freshers welcome, 2+ years" /></div>
        <div><label className="label" htmlFor="jb-pay">Pay <span className="normal-case">(optional)</span></label><input id="jb-pay" className="input" maxLength={80} value={f.pay} onChange={(e) => set("pay", e.target.value)} placeholder="e.g. ₹35,000 to 45,000 a month" /></div>
      </div>
      <div><label className="label" htmlFor="jb-qual">Qualifications <span className="normal-case">(optional)</span></label><input id="jb-qual" className="input" maxLength={300} value={f.qualifications} onChange={(e) => set("qualifications", e.target.value)} placeholder="e.g. M.Phil Clinical Psychology, RCI registered" /></div>
      <div><label className="label" htmlFor="jb-desc">About the role</label><textarea id="jb-desc" className="input min-h-32" required maxLength={4000} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="What the work involves, client groups, hours, supervision offered, and anything applicants should know" /></div>
      <div>
        <span className="label">How to apply</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" data-haptic="tick" className={chip(f.apply_how === "message")} onClick={() => set("apply_how", "message")}>Message me here</button>
          <button type="button" data-haptic="tick" className={chip(f.apply_how === "link")} onClick={() => set("apply_how", "link")}>Link to a form or page</button>
          <button type="button" data-haptic="tick" className={chip(f.apply_how === "email")} onClick={() => set("apply_how", "email")}>By email</button>
        </div>
        {f.apply_how === "link" && <input className="input mt-2" type="url" inputMode="url" maxLength={300} value={f.apply_link} onChange={(e) => set("apply_link", e.target.value)} placeholder="https://" aria-label="Application link" />}
        {f.apply_how === "email" && <input className="input mt-2" type="email" inputMode="email" maxLength={200} value={f.apply_email} onChange={(e) => set("apply_email", e.target.value)} placeholder="careers@example.org" aria-label="Application email" />}
        {f.apply_how === "message" && <p className="mt-1 text-[0.8125rem] text-muted">Members who aren&apos;t connected with you will send a connection request first.</p>}
      </div>
      <div className="sm:w-1/2"><label className="label" htmlFor="jb-close">Closing date <span className="normal-case">(optional)</span></label><input id="jb-close" type="date" className="input" min={edit ? undefined : today()} value={f.closes_on} onChange={(e) => set("closes_on", e.target.value)} /></div>
      <p className="text-[0.8125rem] text-muted">Only post real openings. Never ask applicants to pay a fee. Members can report openings that look fake.</p>
      {err && <p role="alert" className="rounded-2xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">{err}</p>}
      <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={onCancel}>Cancel</button><button data-haptic="send" className="btn-primary flex-1" disabled={busy}>{busy ? "Saving…" : edit ? "Save changes" : "Post opening"}</button></div>
    </form>
  );
}

/** Report an opening (fake, asks for money, ...). Optionally also block whoever posted it. */
export function JobReportDialog({ j, onClose }: { j: Job; onClose: () => void }) {
  const { me } = useAuth();
  const [reason, setReason] = useState(JOB_REPORT_REASONS[0]);
  const [note, setNote] = useState("");
  const [block, setBlock] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="card w-full max-w-md" onClick={(ev) => ev.stopPropagation()}>
        {msg ? (<><p>{msg}</p><button className="btn-primary mt-4 w-full" onClick={onClose}>Close</button></>) : (
          <form className="space-y-3" onSubmit={async (ev) => {
            ev.preventDefault();
            const { error } = await sb().from("job_reports").insert({ job_id: j.id, reporter: me!.id, reason, note: note.trim() || null });
            if (block) await sb().from("blocks").insert({ blocker: me!.id, blocked: j.poster });
            setMsg(error ? (error.code === "23505" ? "You've already reported this opening. Thanks, the team will look at it." : friendlyError(error, "send the report")) : "Thanks. The PsyHuddle team will review this opening. The poster won't see who reported it.");
          }}>
            <h2 className="font-display text-xl font-extrabold">Report opening</h2>
            <div><label className="label">Reason</label><select className="input" value={reason} onChange={(ev) => setReason(ev.target.value)}>{JOB_REPORT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
            <div><label className="label">Anything to add? <span className="normal-case">(optional)</span></label><textarea className="input min-h-20" maxLength={1000} value={note} onChange={(ev) => setNote(ev.target.value)} /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={block} onChange={(ev) => setBlock(ev.target.checked)} /> Also block the member who posted it</label>
            <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={onClose}>Cancel</button><button className="btn-primary flex-1">Send report</button></div>
          </form>
        )}
      </div>
    </div>
  );
}
