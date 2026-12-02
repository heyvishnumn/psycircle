"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { sb } from "@/lib/supabase";
import { friendlyError, toast } from "@/lib/toast";
import { useLive } from "@/lib/useLive";
import { useAuth } from "./Auth";
import { Avatar } from "./Avatar";
import { Icon } from "./Icon";
import { myConnections, other } from "@/lib/connections";
import { pushSoon } from "@/lib/push";
import { displayName, type Profile } from "@/lib/types";
import { dateBadge, loadUpcoming, planState, toLocalInput, tzName, untilLabel, whenLabel, type Planned } from "@/lib/scheduled";

/** Keeps the list of upcoming planned rooms fresh (on open, every 30s, and when anything changes). */
export function useUpcoming(limit = 30) {
  const [list, setList] = useState<Planned[] | null>(null);
  const load = useCallback(() => loadUpcoming(limit).then(setList), [limit]);
  useEffect(() => {
    load();
    const ch = sb().channel("plans-" + limit + "-" + Math.random().toString(36).slice(2, 7))
      .on("postgres_changes", { event: "*", schema: "public", table: "scheduled_rooms" }, load)
      .on("postgres_changes", { event: "*", schema: "public", table: "scheduled_room_rsvps" }, load)
      .subscribe();
    return () => { sb().removeChannel(ch); };
  }, [load, limit]);
  useLive(load, 30000);
  return { list, reload: load };
}

/** "Going" / "Remind me" buttons. Going also gets reminders; tapping the chosen one again removes it. */
export function RsvpButtons({ plan, onChange, small = false }: { plan: Planned; onChange?: () => void; small?: boolean }) {
  const { me } = useAuth();
  const mine = plan.scheduled_room_rsvps.find((r) => r.user_id === me?.id);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!me || plan.host === me.id) return null;
  const set = async (going: boolean | null) => {
    setBusy(true); setErr("");
    const q = going === null
      ? sb().from("scheduled_room_rsvps").delete().eq("sroom_id", plan.id).eq("user_id", me.id)
      : mine
        ? sb().from("scheduled_room_rsvps").update({ going }).eq("sroom_id", plan.id).eq("user_id", me.id)
        : sb().from("scheduled_room_rsvps").insert({ sroom_id: plan.id, user_id: me.id, going });
    const { error } = await q;
    setBusy(false);
    if (error) { setErr(friendlyError(error, "save your reply")); return; }
    if (going === null) toast("Removed. You won't get reminders for this room");
    else toast.ok(going ? "You're going" : "Reminder on", "We'll remind you before it starts.");
    onChange?.();
  };
  const sz = small ? "!min-h-10 !px-3.5 !py-1.5 text-sm" : "";
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button disabled={busy} data-haptic="tick" aria-pressed={mine?.going === true} onClick={() => set(mine?.going ? null : true)}
        className={`${mine?.going ? "btn-primary" : "btn-ghost"} ${sz}`}>{mine?.going ? <><Icon name="check" size={16} />Going</> : "Going"}</button>
      <button disabled={busy} data-haptic="tick" aria-pressed={mine?.going === false} onClick={() => set(mine && !mine.going ? null : false)}
        className={`${mine && !mine.going ? "btn-coral" : "btn-ghost"} ${sz}`}><Icon name="bell" size={16} />{mine && !mine.going ? "Reminder on" : "Remind me"}</button>
      {err && <span className="text-sm text-danger">{err}</span>}
    </div>
  );
}

const goingCount = (p: Planned) => p.scheduled_room_rsvps.filter((r) => r.going).length;

/** One planned room as a card: date tile, title, host, time in the viewer's zone, RSVP. */
export function PlanCard({ plan, i = 0, onChange }: { plan: Planned; i?: number; onChange?: () => void }) {
  const st = planState(plan);
  const b = dateBadge(plan.starts_at);
  const n = goingCount(plan);
  return (
    <div style={{ "--i": i } as React.CSSProperties} className="rise relative flex gap-3.5 overflow-hidden rounded-[26px] bg-surface p-4 shadow-card transition hover:brightness-[0.98]">
      <span className={`grid h-16 w-14 shrink-0 place-content-center rounded-2xl text-center ${st === "live" ? "bg-accent text-onaccent" : "bg-brand text-onbrand"}`}>
        <span className="text-[0.75rem] font-extrabold uppercase tracking-wide">{b.mon}</span>
        <span className="font-display text-[1.5rem] font-extrabold leading-none">{b.day}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-1.5 text-[0.8125rem] font-bold">
          {st === "live" ? <span className="inline-flex items-center gap-1.5 rounded-full bg-accent px-2.5 py-0.5 text-onaccent"><span className="eq !h-2.5" aria-hidden><i /><i /><i /></span>Live now</span>
            : <span className="text-brandink">{whenLabel(plan.starts_at)} · {untilLabel(plan.starts_at)}</span>}
          {plan.is_private && <span className="tag !py-0 !text-[0.75rem]">{plan.circle_id ? "Circle" : "Private"}</span>}
        </span>
        <Link href={st === "live" ? `/rooms/${plan.room_id}` : `/rooms/upcoming/${plan.id}`} data-haptic={st === "live" ? "join" : "tick"}
          className="mt-1 line-clamp-2 block font-display text-[1.125rem] font-extrabold leading-snug tracking-tight after:absolute after:inset-0 after:content-['']">{plan.title}</Link>
        <span className="mt-1.5 flex items-center gap-2 text-[0.8125rem] text-muted">
          <Avatar p={plan.hostp} size={22} /><span className="truncate">{displayName(plan.hostp)}</span>
          {n > 0 && <span className="shrink-0">· {n} going</span>}
        </span>
        {st !== "live" && <span className="relative z-[1] mt-2.5 block"><RsvpButtons plan={plan} onChange={onChange} small /></span>}
      </span>
    </div>
  );
}

/** Home feed strip: the next few planned rooms. Hidden when there are none. */
export function UpcomingStrip({ max = 3 }: { max?: number }) {
  const { list, reload } = useUpcoming(6);
  const items = (list || []).filter((p) => planState(p) !== "live").slice(0, max);
  if (!items.length) return null;
  return (
    <section className="rise" style={{ "--i": 1 } as React.CSSProperties}>
      <h2 className="sec mb-2">Coming up <Link href="/rooms/upcoming" className="text-sm font-bold text-brandink">See all</Link></h2>
      <div className="space-y-2.5">{items.map((p, i) => <PlanCard key={p.id} plan={p} i={i} onChange={reload} />)}</div>
    </section>
  );
}

/** Create or edit a planned room. */
export function PlanForm({ plan, onDone }: { plan?: Planned; onDone: (id: string) => void }) {
  const { me } = useAuth();
  const start = plan ? new Date(plan.starts_at) : (() => { const d = new Date(Date.now() + 86400_000); d.setMinutes(0, 0, 0); d.setHours(18); return d; })();
  const [title, setTitle] = useState(plan?.title || "");
  const [about, setAbout] = useState(plan?.about || "");
  const [when, setWhen] = useState(toLocalInput(start));
  const [mins, setMins] = useState(plan?.duration_min || 60);
  const [priv, setPriv] = useState(plan?.is_private || false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const invited = useRef<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!me) return;
    myConnections(me.id).then((cs) => setFriends(cs.filter((c) => c.status === "accepted").map((c) => other(c, me.id))));
    if (plan) sb().from("scheduled_room_invites").select("user_id").eq("sroom_id", plan.id).then(({ data }: { data: { user_id: string }[] | null }) => {
      const s = new Set((data || []).map((r) => r.user_id)); invited.current = new Set(s); setPicked(s);
    });
  }, [me, plan]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr("");
    const at = new Date(when);
    if (isNaN(at.getTime())) return setErr("Pick a date and time");
    if (at.getTime() < Date.now() - 60_000) return setErr("Pick a time in the future");
    setBusy(true);
    const row = { title: title.trim(), about: about.trim() || null, starts_at: at.toISOString(), duration_min: mins, is_private: priv };
    const res = plan
      ? await sb().from("scheduled_rooms").update(row).eq("id", plan.id).select("id").single()
      : await sb().from("scheduled_rooms").insert({ ...row, host: me!.id }).select("id").single();
    if (res.error) { setBusy(false); const m = friendlyError(res.error, "save the room"); toast.error(m); return setErr(m); }
    const id = res.data.id as string;
    if (priv) {
      const add = [...picked].filter((u) => !invited.current.has(u));
      const drop = [...invited.current].filter((u) => !picked.has(u));
      if (add.length) { const r = await sb().from("scheduled_room_invites").insert(add.map((u) => ({ sroom_id: id, user_id: u }))); if (r.error) { setBusy(false); const m = "The room is saved, but the invites didn't go out. Try saving again."; toast.error(m); return setErr(m); } }
      if (drop.length) await sb().from("scheduled_room_invites").delete().eq("sroom_id", id).in("user_id", drop);
    }
    pushSoon();
    setBusy(false);
    if (plan) toast.ok("Room plan updated", "People who said they're going see the new details.");
    else toast.ok("Your room is scheduled", priv ? "Your invitees can see it and will get a reminder before it starts." : "It's listed under Upcoming. People who RSVP get a reminder before it starts.");
    onDone(id);
  };

  return (
    <form className="card slidein space-y-3.5" onSubmit={save}>
      <div><label className="label" htmlFor="pt">Title</label>
        <input id="pt" className="input" required maxLength={120} placeholder="e.g. Journal club: CBT for insomnia" value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div><label className="label" htmlFor="pa">What it&apos;s about (optional)</label>
        <textarea id="pa" className="input min-h-[88px]" maxLength={600} placeholder="Paper link, agenda, who it's for" value={about} onChange={(e) => setAbout(e.target.value)} /></div>
      <div className="grid gap-3 sm:grid-cols-[1fr_150px]">
        <div><label className="label" htmlFor="pw">Date and time</label>
          <input id="pw" type="datetime-local" className="input" required min={toLocalInput(new Date())} value={when} onChange={(e) => setWhen(e.target.value)} />
          <p className="mt-1 text-[0.8125rem] text-muted">Your time ({tzName()}). Everyone sees it in their own time.</p></div>
        <div><label className="label" htmlFor="pd">Length</label>
          <select id="pd" className="input" value={mins} onChange={(e) => setMins(+e.target.value)}>
            {[30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m < 60 ? `${m} min` : `${m / 60} h`.replace(".5", "½")}</option>)}
          </select></div>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={() => setPriv(false)} className={`flex-1 rounded-2xl border p-3 text-left text-sm transition ${!priv ? "border-ink bg-brand text-onbrand" : "border-mist text-muted"}`}><b>Public</b><br />Anyone can RSVP and listen</button>
        <button type="button" onClick={() => setPriv(true)} className={`flex-1 rounded-2xl border p-3 text-left text-sm transition ${priv ? "border-ink bg-brand text-onbrand" : "border-mist text-muted"}`}><b>Private</b><br />Only people you invite</button>
      </div>
      {priv && (
        <div>
          <div className="label">Invite connections ({picked.size})</div>
          {friends.length === 0 && <p className="muted">Connect with colleagues first, then you can invite them.</p>}
          <div className="max-h-64 space-y-1 overflow-y-auto">
            {friends.map((f) => (
              <label key={f.id} className="flex cursor-pointer items-center gap-3 rounded-2xl px-2 py-1.5 hover:bg-soft">
                <input type="checkbox" className="h-5 w-5 accent-[rgb(var(--brandink))]" checked={picked.has(f.id)} onChange={(e) => { const s = new Set(picked); if (e.target.checked) s.add(f.id); else s.delete(f.id); setPicked(s); }} />
                <Avatar p={f} size={32} /><span className="truncate text-sm font-semibold">{displayName(f)}</span>
              </label>
            ))}
          </div>
        </div>
      )}
      <button className="btn-primary w-full" disabled={busy}>{busy ? "Saving…" : plan ? "Save changes" : "Schedule room"}</button>
      {err && <p className="rounded-2xl bg-danger/10 px-3 py-2 text-sm text-danger">{err}</p>}
    </form>
  );
}
