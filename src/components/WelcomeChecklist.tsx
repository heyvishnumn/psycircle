"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "./Auth";
import { Icon } from "./Icon";
import { toast } from "@/lib/toast";
import type { Profile } from "@/lib/types";
import { profileCompleteness } from "@/lib/completeness";

/** Profile columns added by fix 025. Undefined (not null) means 025 hasn't been run yet. */
type WelcomeCols = { first_room_at?: string | null; welcome_hidden_at?: string | null };
const HIDE_KEY = "psy_welcome_hidden";
const TOPICS_GOAL = 3;
const PEOPLE_GOAL = 3;

/**
 * "Get started" card at the top of Home: finish your profile, follow 3 topics, connect with 3 people,
 * join a room. Each step ticks itself off from real activity. Members can close it at any time, and it
 * says "You're all set" once every step is done.
 */
export function WelcomeChecklist({ follows, onPickTopics, onShown }: { follows: string[] | null; onPickTopics: () => void; onShown?: (shown: boolean) => void }) {
  const { me, reload } = useAuth();
  const p = me as Profile & WelcomeCols;
  const has025 = p.welcome_hidden_at !== undefined;
  const [localHidden, setLocalHidden] = useState(true); // start hidden so it never flashes for people who closed it
  const [people, setPeople] = useState<{ connected: number; waiting: number } | null>(null);
  const [workCount, setWorkCount] = useState<number | undefined>(undefined);
  const [roomDone, setRoomDone] = useState<boolean | null>(null);
  // Folded by default: just the next step, so Home stays about the feed. "See all" opens the full list.
  const [open, setOpen] = useState(false);

  useEffect(() => { try { setLocalHidden(localStorage.getItem(`${HIDE_KEY}:${p.id}`) === "1"); } catch { setLocalHidden(false); } }, [p.id]);

  const load = useCallback(async () => {
    const mine = `requester.eq.${p.id},addressee.eq.${p.id}`;
    const [acc, sent, work] = await Promise.all([
      sb().from("connections").select("id", { count: "exact", head: true }).eq("status", "accepted").or(mine),
      sb().from("connections").select("id", { count: "exact", head: true }).eq("status", "pending").eq("requester", p.id),
      sb().from("work_history").select("id", { count: "exact", head: true }).eq("user_id", p.id),
    ]);
    setWorkCount(work.error ? undefined : work.count || 0);
    setPeople({ connected: acc.count || 0, waiting: sent.count || 0 });
    if (p.first_room_at) { setRoomDone(true); return; }
    if (has025) { setRoomDone(false); return; }
    // Before fix 025: count rooms they hosted, or a room they're in right now.
    const [hosted, inRoom] = await Promise.all([
      sb().from("rooms").select("id", { count: "exact", head: true }).eq("host", p.id),
      sb().from("room_participants").select("room_id", { count: "exact", head: true }).eq("user_id", p.id),
    ]);
    setRoomDone((hosted.count || 0) + (inRoom.count || 0) > 0);
  }, [p.id, p.first_room_at, has025]);
  useEffect(() => { load(); }, [load]);
  useLive(load);

  const hidden = !!p.welcome_hidden_at || localHidden;
  const shown = !(hidden || people === null || roomDone === null || follows === null);
  useEffect(() => { onShown?.(shown); }, [shown, onShown]);
  if (hidden || people === null || roomDone === null || follows === null) return null;

  // Same rule as the profile meter, so the two always agree.
  const prof = profileCompleteness(p, { workCount });
  const topics = Math.min(follows.length, TOPICS_GOAL);
  const conns = Math.min(people.connected, PEOPLE_GOAL);
  const steps = [
    {
      key: "profile", done: prof.done, icon: "user" as const, title: "Finish your profile",
      sub: prof.done ? "People can see who you are." : `${prof.percent}% done. Next: ${prof.missing[0].label.toLowerCase()}.`,
      href: "/profile/edit", cta: "Edit",
    },
    {
      key: "topics", done: topics >= TOPICS_GOAL, icon: "bookmark" as const, title: `Follow ${TOPICS_GOAL} topics`,
      sub: topics >= TOPICS_GOAL ? "Your Following feed is set." : `${topics} of ${TOPICS_GOAL}. Their posts fill your Following feed.`,
      onClick: onPickTopics, cta: "Choose",
    },
    {
      key: "people", done: conns >= PEOPLE_GOAL, icon: "users" as const, title: `Connect with ${PEOPLE_GOAL} people`,
      sub: conns >= PEOPLE_GOAL ? "You can message your connections." : `${conns} of ${PEOPLE_GOAL}${people.waiting ? `, ${people.waiting} waiting to accept` : ""}. Connections can message you.`,
      href: "/network", cta: "Find",
    },
    {
      key: "room", done: roomDone, icon: "mic" as const, title: "Join a room",
      sub: roomDone ? "You've been in a live room." : "Drop into a live voice room, or start one.",
      href: "/rooms", cta: "Rooms",
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  const allDone = doneCount === steps.length;
  const next = steps.find((s) => !s.done)?.key;

  const hide = async () => {
    setLocalHidden(true);
    try { localStorage.setItem(`${HIDE_KEY}:${p.id}`, "1"); } catch { /* ignore */ }
    if (has025) {
      const { error } = await sb().from("profiles").update({ welcome_hidden_at: new Date().toISOString() }).eq("id", p.id);
      if (!error) reload();
    }
    if (!allDone) toast("Welcome steps hidden");
  };

  return (
    <section aria-labelledby="welcome-h" className="card rise space-y-3" style={{ "--i": 0 } as React.CSSProperties}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="welcome-h" className="font-display text-xl font-extrabold tracking-tight">{allDone ? "You're all set" : "Welcome to the huddle"}</h2>
          <p className="text-[0.8125rem] text-muted">{allDone ? "Thanks for settling in. The circle is better with you in it." : `Four quick steps to make PsyHuddle feel like yours.${open ? "" : " Here's the next one."}`}</p>
        </div>
        <button className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink" aria-label="Hide welcome steps" onClick={hide}><Icon name="x" size={18} /></button>
      </div>

      <div className="flex items-center gap-3" role="progressbar" aria-label="Welcome steps done" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount}>
        <div className="flex flex-1 gap-1.5" aria-hidden>
          {steps.map((s) => <span key={s.key} className={`h-2 flex-1 rounded-full transition-colors duration-500 ${s.done ? "bg-brand" : "bg-mist"}`} />)}
        </div>
        <span className="shrink-0 text-[0.8125rem] font-bold">{doneCount} of {steps.length}</span>
      </div>

      {allDone ? (
        <button data-haptic="soft" className="btn-primary w-full" onClick={hide}>Done</button>
      ) : (
        <ul className="space-y-1">
          {steps.filter((s) => open || s.key === next).map((s) => {
            const body = (
              <>
                <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${s.done ? "bg-brand text-onbrand" : "border-2 border-mist text-ink"}`}>
                  <Icon name={s.done ? "check" : s.icon} size={18} />
                </span>
                <span className="min-w-0 flex-1 text-left">
                  <span className={`block text-[0.9375rem] font-bold ${s.done ? "text-muted line-through decoration-2" : ""}`}>{s.title}</span>
                  <span className="block text-[0.8125rem] leading-snug text-muted">{s.sub}</span>
                </span>
                {!s.done && <span className={`shrink-0 ${s.key === next ? "btn-primary" : "btn-ghost"} !min-h-10 !px-3.5 !py-1 text-sm`}>{s.cta}</span>}
              </>
            );
            const cls = "tap flex w-full items-center gap-3 rounded-2xl px-1 py-2 hover:bg-cream/60";
            return (
              <li key={s.key}>
                {s.done ? <div className="flex w-full items-center gap-3 px-1 py-2">{body}</div>
                  : s.href ? <Link href={s.href} data-haptic="tick" className={cls}>{body}</Link>
                  : <button type="button" data-haptic="tick" className={cls} onClick={s.onClick}>{body}</button>}
              </li>
            );
          })}
        </ul>
      )}
      {!allDone && (
        <button type="button" data-haptic="tick" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-full text-sm font-bold text-brandink hover:bg-cream/60">
          {open ? "Show only the next step" : `See all ${steps.length} steps`}<Icon name="back" size={16} className={open ? "rotate-90" : "-rotate-90"} />
        </button>
      )}
    </section>
  );
}
