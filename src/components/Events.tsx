"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { friendlyError, toast } from "@/lib/toast";
import { useAuth } from "./Auth";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { Icon } from "./Icon";
import { SearchSelect } from "./SearchSelect";
import { COUNTRIES } from "@/lib/countries";
import { displayName } from "@/lib/types";
import {
  EVENT_REPORT_REASONS, FORMAT_LABEL, KIND_LABEL, REMIND_LABEL, SKIP_TOPICS, costText, dateBlock, endOf, hostTimeText, isLiveNow,
  isoToZoned, myZone, placeText, whenText, zoneLabel, zoneList, zonedToIso,
  type EventFormat, type EventKind, type PsyEvent, type Remind,
} from "@/lib/events";

export type Topic = { slug: string; name: string };
export const useEventTopics = () => {
  const [topics, setTopics] = useState<Topic[]>([]);
  useEffect(() => {
    sb().from("topics").select("*").order("name").then(({ data }: { data: Topic[] | null }) => setTopics((data || []).filter((t) => !SKIP_TOPICS.includes(t.slug))));
  }, []);
  return topics;
};

/** The tear-off calendar block shown on each event: month over day, in the viewer's own time zone. */
export function DateBlock({ iso, big = false }: { iso: string; big?: boolean }) {
  const b = dateBlock(iso);
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden rounded-2xl border-[1.5px] border-ink bg-surface text-center leading-none ${big ? "h-[76px] w-[68px]" : "h-[64px] w-[58px]"}`}>
      <span className="block w-full bg-accent py-1 text-[0.75rem] font-extrabold tracking-wider text-onaccent">{b.mon}</span>
      <span className={`block pb-1 font-display font-extrabold ${big ? "text-[1.875rem]" : "text-[1.625rem]"}`}>{b.day}</span>
    </span>
  );
}

export function EventCard({ e, going, onGoing, topics, i = 0 }: { e: PsyEvent; going?: Remind; onGoing: () => void; topics: Topic[]; i?: number }) {
  const live = isLiveNow(e);
  const tn = (s: string) => topics.find((t) => t.slug === s)?.name || s;
  return (
    <article style={{ "--i": i } as React.CSSProperties} className="rise card relative !rounded-[28px] !p-[18px]">
      <Link href={`/events/${e.id}`} className="absolute inset-0" aria-label={`${e.title}. Open event`} />
      <div className="pointer-events-none relative flex gap-3.5">
        <DateBlock iso={e.starts_at} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 text-[0.8125rem] font-bold">
            {live && <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-onaccent"><span className="eq !h-2.5" aria-hidden><i className="!h-2.5" /><i className="!h-2.5" /><i className="!h-2.5" /></span>Happening now</span>}
            <span className="rounded-full bg-soft px-2.5 py-0.5">{KIND_LABEL[e.kind]}</span>
            <span className={`rounded-full px-2.5 py-0.5 ${e.format === "in_person" ? "bg-c2 text-[#7A2A14]" : "bg-brand text-onbrand"}`}>{FORMAT_LABEL[e.format]}</span>
            <span className="rounded-full border-[1.5px] border-mist px-2.5 py-px text-muted">{costText(e)}</span>
            {e.hidden && <span className="rounded-full bg-danger/15 px-2.5 py-0.5 text-danger">Hidden after reports</span>}
          </div>
          <h2 className="mt-1.5 line-clamp-2 font-display text-[1.25rem] font-extrabold leading-tight tracking-tight">{e.title}</h2>
          <div className="mt-1 text-[0.875rem] font-semibold text-ink2">{whenText(e)}</div>
          {e.format !== "online" && <div className="mt-0.5 flex items-center gap-1 text-[0.8125rem] text-muted"><Icon name="pin" size={14} /><span className="truncate">{placeText(e)}</span></div>}
          {e.topics.length > 0 && <div className="mt-1.5 truncate text-[0.8125rem] font-semibold text-brandink">{e.topics.map((t) => "#" + tn(t)).join("  ")}</div>}
        </div>
      </div>
      <div className="relative mt-3 flex items-center gap-2">
        {e.host_profile && (
          <Link href={`/u/${e.host_profile.username}`} className="flex min-w-0 flex-1 items-center gap-2">
            <Avatar p={e.host_profile} size={28} />
            <span className="min-w-0 truncate text-[0.8125rem] text-muted"><span className="font-semibold text-ink2">{displayName(e.host_profile)}</span>{e.organiser ? ` · ${e.organiser}` : ""}</span>
          </Link>
        )}
        <span className="shrink-0 text-[0.8125rem] font-bold text-muted">{e.going_count > 0 ? `${e.going_count} going` : ""}</span>
        <GoingButton e={e} going={going} onDone={onGoing} compact />
      </div>
    </article>
  );
}

/** "I'm going" toggle. After saying yes, offers an optional reminder. */
export function GoingButton({ e, going, onDone, compact = false }: { e: PsyEvent; going?: Remind; onDone: () => void; compact?: boolean }) {
  const { me } = useAuth();
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const over = endOf(e) <= new Date();
  if (over) return compact ? null : <span className="tag">This event has ended</span>;
  const toggle = async () => {
    setBusy(true); setErr("");
    if (going) {
      const { error } = await sb().from("event_going").delete().match({ event_id: e.id, user_id: me!.id });
      if (error) setErr(error.message); setAsk(false);
    } else {
      const { error } = await sb().from("event_going").insert({ event_id: e.id, user_id: me!.id, remind: "none" });
      if (error) setErr(me!.status !== "active" ? "Your account is on hold, so you can't join events right now." : error.message); else setAsk(true);
    }
    setBusy(false); onDone();
  };
  const remind = async (r: Remind) => {
    await sb().from("event_going").update({ remind: r }).match({ event_id: e.id, user_id: me!.id });
    setAsk(false); onDone();
  };
  const btn = (
    <button data-haptic={going ? "soft" : "join"} disabled={busy} onClick={toggle} aria-pressed={!!going}
      className={`${going ? "btn-dark" : "btn-primary"} ${compact ? "!min-h-10 !px-4 !py-1.5 text-sm" : ""}`}>
      {going ? <><Icon name="check" size={18} />Going</> : "I'm going"}
    </button>
  );
  if (compact) {
    return (
      <span className="relative">
        {btn}
        {ask && (
          <span className="menu slidein bottom-full right-0 z-20 mb-2 w-56 !py-2">
            <span className="block px-4 pb-1 text-[0.8125rem] font-bold text-muted">Remind me?</span>
            {(["1h", "1d", "none"] as Remind[]).map((r) => <button key={r} onClick={() => remind(r)}>{REMIND_LABEL[r]}</button>)}
          </span>
        )}
        {err && <span className="absolute right-0 top-full z-20 mt-1 w-56 rounded-xl bg-danger/10 px-3 py-1.5 text-xs text-danger">{err}</span>}
      </span>
    );
  }
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {btn}
        {going && (
          <label className="flex items-center gap-2 text-sm font-semibold text-muted">
            <Icon name="bell" size={18} />
            <select className="rounded-full border-[1.5px] border-mist bg-surface px-3 py-2 text-sm font-bold text-ink" value={going} onChange={(ev) => remind(ev.target.value as Remind)} aria-label="Reminder">
              {(["none", "1h", "1d"] as Remind[]).map((r) => <option key={r} value={r}>{REMIND_LABEL[r]}</option>)}
            </select>
          </label>
        )}
      </div>
      {ask && going && going === "none" && <p className="slidein text-[0.8125rem] text-muted">Want a reminder? Pick one above. You&apos;ll get it as a notification (and on your phone if notifications are on).</p>}
      {err && <p role="alert" className="rounded-2xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">{err}</p>}
    </div>
  );
}

const blank = () => ({ title: "", description: "", kind: "webinar" as EventKind, date: "", time: "18:00", endDate: "", endTime: "", tz: myZone(), format: "online" as EventFormat, venue: "", city: "", country: "India", link: "", topics: [] as string[], is_free: true, cost_note: "", organiser: "" });

/** Post a new event, or edit one you posted. */
export function EventForm({ edit, onSaved, onCancel }: { edit?: PsyEvent; onSaved: (id: string) => void; onCancel: () => void }) {
  const { me } = useAuth();
  const topics = useEventTopics();
  const [f, setF] = useState(() => {
    if (!edit) return blank();
    const s = isoToZoned(edit.starts_at, edit.time_zone);
    const en = edit.ends_at ? isoToZoned(edit.ends_at, edit.time_zone) : { date: "", time: "" };
    return { title: edit.title, description: edit.description, kind: edit.kind, date: s.date, time: s.time, endDate: en.date, endTime: en.time, tz: edit.time_zone, format: edit.format, venue: edit.venue || "", city: edit.city || "", country: edit.country || "", link: edit.link || "", topics: edit.topics, is_free: edit.is_free, cost_note: edit.cost_note || "", organiser: edit.organiser || "" };
  });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }));
  const zones = zoneList();
  const online = f.format !== "in_person";
  const place = f.format !== "online";

  const save = async (ev: React.FormEvent) => {
    ev.preventDefault(); setErr("");
    if (!f.date || !f.time) return setErr("Please pick a date and start time.");
    const starts_at = zonedToIso(f.date, f.time, f.tz);
    let ends_at: string | null = null;
    if (f.endTime) {
      ends_at = zonedToIso(f.endDate || f.date, f.endTime, f.tz);
      if (ends_at < starts_at) return setErr("The end time is before the start. For an event that runs past midnight, set the end date too.");
    }
    if (!edit && new Date(ends_at || starts_at) < new Date()) return setErr("That time has already passed. Check the date and time zone.");
    if (online && !/^https?:\/\//i.test(f.link.trim())) return setErr("Add the joining or registration link (starting with https://).");
    if (place && !f.city.trim() && !f.venue.trim()) return setErr("Add the venue or city for an in-person event.");
    const row = {
      title: f.title.trim(), description: f.description.trim(), kind: f.kind, starts_at, ends_at, time_zone: f.tz, format: f.format,
      venue: place ? f.venue.trim() || null : null, city: place ? f.city.trim() || null : null, country: place ? f.country || null : null,
      link: f.link.trim() || null, topics: f.topics, is_free: f.is_free, cost_note: f.is_free ? null : f.cost_note.trim() || null, organiser: f.organiser.trim() || null,
    };
    setBusy(true);
    const res = edit
      ? await sb().from("events").update(row).eq("id", edit.id).select("id").single()
      : await sb().from("events").insert({ ...row, host: me!.id }).select("id").single();
    setBusy(false);
    if (res.error) { const m = me!.status !== "active" ? "Your account is on hold, so you can't post events right now." : friendlyError(res.error, "save the event"); setErr(m); toast.error(m); return; }
    if (edit) toast.ok("Event updated", "Members see the new details now.");
    else toast.ok("Your event is posted", "Members can now find it under Events and say they're going.");
    onSaved(res.data.id);
  };

  const chip = (on: boolean) => (on ? "chip-on !min-h-10 !px-3 !text-sm" : "chip-off !min-h-10 !px-3 !text-sm");
  return (
    <form className="card slidein space-y-4" onSubmit={save}>
      <h2 className="font-display text-xl font-extrabold">{edit ? "Edit event" : "Post an event"}</h2>
      <div><label className="label" htmlFor="ev-title">Title</label><input id="ev-title" className="input" required minLength={3} maxLength={140} value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="e.g. Trauma-informed care: a 2-hour workshop" /></div>
      <div>
        <span className="label">Type</span>
        <div className="flex flex-wrap gap-2">{(Object.keys(KIND_LABEL) as EventKind[]).map((k) => <button type="button" key={k} data-haptic="tick" className={chip(f.kind === k)} onClick={() => set("kind", k)}>{KIND_LABEL[k]}</button>)}</div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="ev-date">Date</label><input id="ev-date" type="date" className="input" required value={f.date} onChange={(e) => set("date", e.target.value)} /></div>
        <div><label className="label" htmlFor="ev-time">Starts at</label><input id="ev-time" type="time" className="input" required value={f.time} onChange={(e) => set("time", e.target.value)} /></div>
        <div><label className="label" htmlFor="ev-end">Ends at <span className="normal-case">(optional)</span></label><input id="ev-end" type="time" className="input" value={f.endTime} onChange={(e) => set("endTime", e.target.value)} /></div>
        <div><label className="label" htmlFor="ev-enddate">End date <span className="normal-case">(if a later day)</span></label><input id="ev-enddate" type="date" className="input" value={f.endDate} min={f.date} onChange={(e) => set("endDate", e.target.value)} /></div>
      </div>
      <div>
        <span className="label">Time zone of these times</span>
        <SearchSelect value={f.tz} options={zones} onChange={(v) => set("tz", v)} label={zoneLabel} ariaLabel="Time zone" />
        <p className="mt-1 text-[0.8125rem] text-muted">Members see the time converted to their own time zone.</p>
      </div>
      <div>
        <span className="label">Where</span>
        <div className="flex flex-wrap gap-2">{(Object.keys(FORMAT_LABEL) as EventFormat[]).map((k) => <button type="button" key={k} data-haptic="tick" className={chip(f.format === k)} onClick={() => set("format", k)}>{FORMAT_LABEL[k]}</button>)}</div>
      </div>
      {place && (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2"><label className="label" htmlFor="ev-venue">Venue</label><input id="ev-venue" className="input" maxLength={200} value={f.venue} onChange={(e) => set("venue", e.target.value)} placeholder="e.g. NIMHANS Convention Centre" /></div>
          <div><label className="label" htmlFor="ev-city">City</label><input id="ev-city" className="input" maxLength={80} value={f.city} onChange={(e) => set("city", e.target.value)} placeholder="e.g. Bengaluru" /></div>
          <div><span className="label">Country</span><SearchSelect value={f.country} options={COUNTRIES} onChange={(v) => set("country", v)} ariaLabel="Country" /></div>
        </div>
      )}
      <div><label className="label" htmlFor="ev-link">{online ? "Joining or registration link" : "Registration link (optional)"}</label><input id="ev-link" type="url" inputMode="url" className="input" value={f.link} onChange={(e) => set("link", e.target.value)} placeholder="https://" /></div>
      <div>
        <span className="label">Topics</span>
        <div className="flex flex-wrap gap-2">{topics.map((t) => <button type="button" key={t.slug} data-haptic="tick" className={chip(f.topics.includes(t.slug))} onClick={() => set("topics", f.topics.includes(t.slug) ? f.topics.filter((x) => x !== t.slug) : [...f.topics, t.slug])}>#{t.name}</button>)}</div>
      </div>
      <div>
        <span className="label">Cost</span>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(f.is_free)} onClick={() => set("is_free", true)}>Free</button>
          <button type="button" className={chip(!f.is_free)} onClick={() => set("is_free", false)}>Paid</button>
        </div>
        {!f.is_free && <input className="input mt-2" maxLength={140} value={f.cost_note} onChange={(e) => set("cost_note", e.target.value)} placeholder="e.g. ₹1,500 (students ₹500), CPD certificate" aria-label="Cost details" />}
      </div>
      <div><label className="label" htmlFor="ev-org">Organised by <span className="normal-case">(optional)</span></label><input id="ev-org" className="input" maxLength={120} value={f.organiser} onChange={(e) => set("organiser", e.target.value)} placeholder="e.g. Indian Association of Clinical Psychologists" /></div>
      <div><label className="label" htmlFor="ev-desc">About the event</label><textarea id="ev-desc" className="input min-h-28" maxLength={3000} value={f.description} onChange={(e) => set("description", e.target.value)} placeholder="Who it's for, speakers, what you'll learn" /></div>
      <p className="text-[0.8125rem] text-muted">Only post real events that are relevant to people in psychology. Members can report spam.</p>
      {err && <p className="rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
      <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={onCancel}>Cancel</button><button data-haptic="send" className="btn-primary flex-1" disabled={busy}>{busy ? "Saving…" : edit ? "Save changes" : "Post event"}</button></div>
    </form>
  );
}

/** Report an event as spam or misleading. Optionally also block whoever posted it. */
export function EventReportDialog({ e, onClose }: { e: PsyEvent; onClose: () => void }) {
  const { me } = useAuth();
  const [reason, setReason] = useState(EVENT_REPORT_REASONS[0]);
  const [note, setNote] = useState("");
  const [block, setBlock] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onClick={onClose}>
      <div className="card w-full max-w-md" onClick={(ev) => ev.stopPropagation()}>
        {msg ? (<><p>{msg}</p><button className="btn-primary mt-4 w-full" onClick={onClose}>Close</button></>) : (
          <form className="space-y-3" onSubmit={async (ev) => {
            ev.preventDefault();
            const { error } = await sb().from("event_reports").insert({ event_id: e.id, reporter: me!.id, reason, note: note.trim() || null });
            if (block) await sb().from("blocks").insert({ blocker: me!.id, blocked: e.host });
            setMsg(error ? (error.code === "23505" ? "You've already reported this event. Thanks, the team will look at it." : error.message) : "Thanks. The PsyHuddle team will review this event. The host won't see who reported it.");
          }}>
            <h2 className="font-display text-xl font-extrabold">Report event</h2>
            <div><label className="label">Reason</label><select className="input" value={reason} onChange={(ev) => setReason(ev.target.value)}>{EVENT_REPORT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
            <div><label className="label">Anything to add? <span className="normal-case">(optional)</span></label><textarea className="input min-h-20" maxLength={1000} value={note} onChange={(ev) => setNote(ev.target.value)} /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={block} onChange={(ev) => setBlock(ev.target.checked)} /> Also block the member who posted it</label>
            <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={onClose}>Cancel</button><button className="btn-primary flex-1">Send report</button></div>
          </form>
        )}
      </div>
    </div>
  );
}

export function HostRow({ e }: { e: PsyEvent }) {
  if (!e.host_profile) return null;
  const p = e.host_profile;
  return (
    <Link href={`/u/${p.username}`} className="flex min-w-0 items-center gap-3">
      <Avatar p={p} size={44} />
      <span className="min-w-0">
        <span className="block text-[0.8125rem] text-muted">Posted by</span>
        <span className="flex flex-wrap items-center gap-1.5"><span className="font-bold">{displayName(p)}</span><Badge role={p.role} team={p.team_title} /></span>
      </span>
    </Link>
  );
}

export { whenText, hostTimeText, placeText, costText };
