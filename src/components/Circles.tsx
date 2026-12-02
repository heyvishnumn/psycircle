"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { sb } from "@/lib/supabase";
import { friendlyError, toast } from "@/lib/toast";
import { pushSoon } from "@/lib/push";
import { myConnections, other } from "@/lib/connections";
import { toLocalInput, tzName, untilLabel, whenLabel } from "@/lib/scheduled";
import { MAX_SEATS, PLEDGE, PLEDGE_SHORT, REPEAT, STYLE, repeatLabel, viewerTz, type Circle, type CircleCard, type CircleStyle } from "@/lib/circles";
import { displayName, ROLE_LABEL, type Profile } from "@/lib/types";
import { useAuth } from "./Auth";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";

/** The confidentiality agreement as a tick box. */
export function PledgeBox({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className={`flex cursor-pointer gap-3 rounded-2xl border-[1.5px] p-3.5 transition ${checked ? "border-brandink bg-brand/20" : "border-mist bg-surface"}`}>
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--brandink))]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span className="text-[0.9375rem] leading-snug"><b className="block">Keep clients anonymous</b>{PLEDGE}</span>
    </label>
  );
}

/** Shown at the top of a circle's voice room when it opens. Members can tuck it away. */
export function CircleRoomNote({ circleId }: { circleId: string }) {
  const [open, setOpen] = useState(true);
  if (!open) return (
    <button onClick={() => setOpen(true)} className="mx-auto mt-3 flex items-center gap-1.5 rounded-full bg-c2 px-3 py-1.5 text-[0.8125rem] font-bold text-ink">
      <Icon name="shield" size={15} />No client identifiers
    </button>
  );
  return (
    <div role="note" className="slidein mx-4 mt-4 rounded-3xl border-[1.5px] border-ink/10 bg-c2 p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-ink text-brand" aria-hidden><Icon name="shield" size={20} /></span>
        <div className="min-w-0 flex-1">
          <div className="font-bold">Supervision circle: keep clients anonymous</div>
          <p className="mt-0.5 text-sm leading-snug text-ink2">{PLEDGE_SHORT} This room isn&apos;t recorded.</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button data-haptic="tick" className="btn-dark !min-h-10 !py-2 text-sm" onClick={() => setOpen(false)}><Icon name="check" size={16} />Got it</button>
        <Link href={`/circles/${circleId}`} className="btn bg-surface !min-h-10 !py-2 text-sm text-ink">Circle page</Link>
      </div>
    </div>
  );
}

/** Connections to pick from, without people already in (or invited to) the circle. */
export function InvitePicker({ exclude, picked, setPicked, room }: { exclude: Set<string>; picked: Set<string>; setPicked: (s: Set<string>) => void; room: number }) {
  const { me } = useAuth();
  const [friends, setFriends] = useState<Profile[] | null>(null);
  const [q, setQ] = useState("");
  useEffect(() => {
    if (!me) return;
    myConnections(me.id).then((cs) => setFriends(cs.filter((c) => c.status === "accepted").map((c) => other(c, me.id))));
  }, [me]);
  const list = useMemo(() => (friends || []).filter((f) => !exclude.has(f.id))
    .filter((f) => !q.trim() || `${displayName(f)} ${f.username}`.toLowerCase().includes(q.trim().toLowerCase())), [friends, exclude, q]);
  if (friends === null) return <div className="sk h-24 rounded-2xl" />;
  if (friends.length === 0) return <p className="muted">You can invite your connections. Connect with people in <Link href="/network" className="font-bold text-brandink">Network</Link> first.</p>;
  return (
    <div className="space-y-2">
      <p className="text-[0.8125rem] text-muted">{room > 0 ? `${room - picked.size} of ${room} seats left. ` : "The circle is full. "}Only your connections are listed. They&apos;ll get an invite to accept.</p>
      {friends.length > 6 && <input className="input !py-2.5" placeholder="Search your connections" value={q} onChange={(e) => setQ(e.target.value)} />}
      <div className="max-h-72 space-y-0.5 overflow-y-auto">
        {list.map((f) => {
          const on = picked.has(f.id);
          const full = !on && picked.size >= room;
          return (
            <label key={f.id} className={`flex items-center gap-3 rounded-2xl px-2 py-1.5 ${full ? "opacity-50" : "cursor-pointer hover:bg-soft"}`}>
              <input type="checkbox" disabled={full} className="h-5 w-5 shrink-0 accent-[rgb(var(--brandink))]" checked={on}
                onChange={(e) => { const s = new Set(picked); if (e.target.checked) s.add(f.id); else s.delete(f.id); setPicked(s); }} />
              <Avatar p={f} size={34} />
              <span className="min-w-0"><span className="block truncate text-sm font-semibold">{displayName(f)}</span><span className="block truncate text-[0.75rem] text-muted">{ROLE_LABEL[f.role]}</span></span>
            </label>
          );
        })}
        {list.length === 0 && <p className="px-2 text-sm text-muted">{q ? "No one matches that search." : "All your connections are already in this circle."}</p>}
      </div>
    </div>
  );
}

/** Sends invites, and says plainly if some didn't go out. */
export async function sendCircleInvites(circleId: string, meId: string, ids: string[]) {
  if (!ids.length) return true;
  const { error } = await sb().from("circle_invites").insert(ids.map((u) => ({ circle_id: circleId, user_id: u, invited_by: meId })));
  if (error) { toast.error(friendlyError(error, "send the invites")); return false; }
  pushSoon();
  return true;
}

/** Create a circle, or (for the lead) change its name, style and meeting plan. */
export function CircleForm({ circle, nextAt, onDone }: { circle?: Circle; nextAt?: string | null; onDone: (id: string) => void }) {
  const { me } = useAuth();
  const startAt = nextAt ? new Date(nextAt) : (() => { const d = new Date(Date.now() + 3 * 86400_000); d.setHours(20, 0, 0, 0); return d; })();
  const [name, setName] = useState(circle?.name || "");
  const [about, setAbout] = useState(circle?.about || "");
  const [style, setStyle] = useState<CircleStyle>(circle?.style || "peer");
  const [every, setEvery] = useState<7 | 14 | 28>(circle?.every_days || 14);
  const [when, setWhen] = useState(toLocalInput(startAt));
  const [mins, setMins] = useState(circle?.duration_min || 60);
  const [agree, setAgree] = useState(!!circle);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const original = toLocalInput(startAt);

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const at = new Date(when);
    if (isNaN(at.getTime())) return setErr("Pick a date and time for the first meeting");
    const moved = !circle || when !== original;
    if (moved && at.getTime() < Date.now() - 60_000) return setErr("Pick a time in the future");
    if (!circle && !agree) return setErr("Please tick the box to agree to keep clients anonymous");
    if (name.trim().length < 3) return setErr("Give the circle a name of at least 3 letters");
    setBusy(true);
    if (!circle) {
      const { data, error } = await sb().rpc("create_circle", {
        p_name: name.trim(), p_about: about.trim() || null, p_style: style, p_every_days: every, p_first_at: at.toISOString(),
        p_duration_min: mins, p_tz: viewerTz(), p_agree: agree,
      });
      if (error) { setBusy(false); const m = error.message?.startsWith("You can lead") || error.message?.startsWith("Pick") ? error.message : friendlyError(error, "create the circle"); toast.error(m); return setErr(m); }
      const id = data as string;
      const ok = await sendCircleInvites(id, me!.id, [...picked]);
      setBusy(false);
      toast.ok("Your circle is ready", ok && picked.size ? `${picked.size} invite${picked.size > 1 ? "s" : ""} sent. The first meeting is in the plan.` : "Invite people from the circle page.");
      return onDone(id);
    }
    const { error } = await sb().rpc("update_circle", {
      cid: circle.id, p_name: name.trim(), p_about: about.trim() || null, p_style: style, p_every_days: every,
      p_first_at: moved ? at.toISOString() : circle.first_at, p_duration_min: mins, p_tz: moved ? viewerTz() : circle.tz,
    });
    setBusy(false);
    if (error) { const m = error.message?.startsWith("Pick") ? error.message : friendlyError(error, "save the circle"); toast.error(m); return setErr(m); }
    pushSoon();
    toast.ok("Circle updated", "Members were told about any change to the meeting plan.");
    onDone(circle.id);
  };

  return (
    <form className="card slidein space-y-4" onSubmit={save}>
      <div><label className="label" htmlFor="cn">Circle name</label>
        <input id="cn" className="input" required minLength={3} maxLength={80} placeholder="e.g. CBT practitioners, Bengaluru" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <div><label className="label" htmlFor="ca">Who it&apos;s for and how it runs (optional)</label>
        <textarea id="ca" className="input min-h-[88px]" maxLength={600} placeholder="e.g. Early-career therapists. Two members bring a case each meeting, the rest of us ask questions and share what has worked." value={about} onChange={(e) => setAbout(e.target.value)} /></div>
      <div>
        <div className="label">Kind of circle</div>
        <div className="grid gap-2 min-[400px]:grid-cols-2">
          {(Object.keys(STYLE) as CircleStyle[]).map((k) => (
            <button key={k} type="button" data-haptic="tick" onClick={() => setStyle(k)} aria-pressed={style === k}
              className={`rounded-2xl border p-3 text-left text-sm transition ${style === k ? "border-ink bg-brand text-onbrand" : "border-mist text-muted"}`}>
              <b className="block text-[0.9375rem]">{STYLE[k].label}</b>{STYLE[k].hint}
            </button>
          ))}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label className="label" htmlFor="cw">{circle ? "Next meeting" : "First meeting"}</label>
          <input id="cw" type="datetime-local" className="input" required min={circle ? undefined : toLocalInput(new Date())} value={when} onChange={(e) => setWhen(e.target.value)} />
          <p className="mt-1 text-[0.8125rem] text-muted">Your time ({tzName()}). Members see it in their own time.</p></div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-1">
          <div><label className="label" htmlFor="cr">Repeats</label>
            <select id="cr" className="input" value={every} onChange={(e) => setEvery(+e.target.value as 7 | 14 | 28)}>
              {REPEAT.map((r) => <option key={r.days} value={r.days}>{r.label}</option>)}
            </select></div>
          <div><label className="label" htmlFor="cd">Length</label>
            <select id="cd" className="input" value={mins} onChange={(e) => setMins(+e.target.value)}>
              {[45, 60, 90, 120].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`.replace(".5", "½")}</option>)}
            </select></div>
        </div>
      </div>
      {!circle && (
        <div>
          <div className="label">Invite people ({picked.size})</div>
          <p className="mb-2 text-[0.8125rem] text-muted">Circles work best with 4 to 8 people. You can also invite later.</p>
          <InvitePicker exclude={new Set()} picked={picked} setPicked={setPicked} room={MAX_SEATS - 1} />
        </div>
      )}
      {!circle && <PledgeBox checked={agree} onChange={setAgree} />}
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Saving…" : circle ? "Save changes" : "Create circle"}</button>
      {err && <p className="rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
    </form>
  );
}

/** A circle in the list: name, plan, next meeting, member faces. */
export function CircleTile({ c, i = 0 }: { c: CircleCard; i?: number }) {
  const at = c.live ? null : c.next?.starts_at;
  return (
    <Link href={`/circles/${c.id}`} data-haptic="tick" style={{ "--i": i } as React.CSSProperties}
      className="tap rise relative block overflow-hidden rounded-[26px] bg-surface p-4 shadow-card">
      <span className={`aura ${i % 2 ? "peach" : ""}`} aria-hidden />
      <span className="relative flex flex-wrap items-center gap-1.5 text-[0.8125rem] font-bold">
        {c.archived_at ? <span className="tag !py-0.5">Closed</span>
          : c.live ? <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-onaccent"><span className="eq !h-2.5" aria-hidden><i /><i /><i /></span>Meeting now</span>
          : at ? <span className="rounded-full bg-brand px-2.5 py-0.5 text-onbrand">Next: {whenLabel(at)}</span> : null}
        <span className="tag !py-0.5">{STYLE[c.style].label}</span>
      </span>
      <span className="relative mt-2 block font-display text-[1.25rem] font-extrabold leading-snug tracking-tight">{c.name}</span>
      {at && !c.archived_at && <span className="relative block text-[0.8125rem] text-muted">{repeatLabel(c, at)} · {untilLabel(at)}</span>}
      <span className="relative mt-3 flex items-center gap-2">
        <span className="flex -space-x-2">{c.circle_members.slice(0, 6).map((m) => <Avatar key={m.user_id} p={m.p} size={30} className="ring-2 ring-surface" />)}</span>
        <span className="text-[0.8125rem] font-semibold text-muted">{c.circle_members.length} of {MAX_SEATS}</span>
      </span>
    </Link>
  );
}

/** Rooms page entry: your circles at a glance, with any open invites. (The phone top bar has no room for another icon.) */
export function CirclesEntry() {
  const { me } = useAuth();
  const [info, setInfo] = useState<{ circles: number; invites: number } | null>(null);
  useEffect(() => {
    if (!me) return;
    Promise.all([
      sb().from("circle_members").select("circle_id", { count: "exact", head: true }).eq("user_id", me.id),
      sb().from("circle_invites").select("circle_id", { count: "exact", head: true }).eq("user_id", me.id),
    ]).then(([a, b]: { count: number | null }[]) => setInfo({ circles: a.count || 0, invites: b.count || 0 }), () => setInfo({ circles: 0, invites: 0 }));
  }, [me]);
  const sub = !info ? "Small private groups that meet regularly to talk through difficult cases"
    : info.invites ? `You have ${info.invites} invite${info.invites > 1 ? "s" : ""} waiting`
    : info.circles ? `You're in ${info.circles} circle${info.circles > 1 ? "s" : ""}. See the next meeting`
    : "Small private groups that meet regularly to talk through difficult cases";
  return (
    <Link href="/circles" data-haptic="tick" className="tap relative flex items-center gap-3.5 overflow-hidden rounded-[26px] bg-ink p-4 text-cream shadow-card">
      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand text-onbrand"><Icon name="circle" size={26} /></span>
      <span className="min-w-0 flex-1">
        <span className="block font-display text-[1.125rem] font-extrabold leading-tight tracking-tight text-brand">Supervision circles</span>
        <span className="block text-[0.8125rem] leading-snug opacity-85">{sub}</span>
      </span>
      {info?.invites ? <span className="grid h-7 min-w-7 place-items-center rounded-full bg-accent px-2 text-[0.8125rem] font-extrabold text-onaccent">{info.invites}</span> : <Icon name="back" size={20} className="rotate-180 opacity-80" />}
    </Link>
  );
}
