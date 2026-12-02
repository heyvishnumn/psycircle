"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { Logo } from "@/components/Icon";
import { REASONS, STEPS, stepButton, stepLink, type SignupStep } from "@/lib/signupSteps";

// Linked from the "finish your sign-up" help email (fix 036). Works without signing in: the link carries the
// person's private code. Tapping a "Where did you get stuck?" answer in the email saves it here. Stopping the
// emails and deleting the details only happen after a button press, so email link checkers can't do either.
type Info = { name: string | null; step: SignupStep | null; done: boolean; email: string; opted_out: boolean; reason: string | null; note: string | null };
const db = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, { auth: { persistSession: false } });

function Help() {
  const q = useSearchParams();
  const t = q.get("t") || "";
  const [info, setInfo] = useState<Info | null | "bad">(null);
  const [mode, setMode] = useState<"help" | "stop" | "stopped" | "delete" | "deleted">(q.get("do") === "stop" ? "stop" : q.get("do") === "delete" ? "delete" : "help");
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState<"" | "reason" | "note">("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!t) { setInfo("bad"); return; }
    (async () => {
      const r = q.get("r");
      if (r && q.get("do") === null) {
        const { data } = await db().rpc("signup_help_answer", { t, why: r, extra: null });
        if (data) setSaved("reason");
      }
      const { data, error } = await db().rpc("signup_help_info", { t });
      if (error || !data) { setInfo("bad"); return; }
      const i = data as Info;
      setInfo(i); setReason(i.reason); setNote(i.note || "");
    })();
  }, [t, q]);

  const answer = async (why: string | null, extra: string | null) => {
    setBusy(true);
    const { data } = await db().rpc("signup_help_answer", { t, why, extra });
    setBusy(false);
    if (data) { if (why) setReason(why); setSaved(extra ? "note" : "reason"); }
  };

  if (info === null) return <Shell><p className="muted">One moment…</p></Shell>;
  if (info === "bad") return (
    <Shell>
      <h1 className="h1">This link doesn&apos;t work</h1>
      <p>It may be incomplete, or the details were already deleted. You can start again any time.</p>
      <Link href="/signup" className="btn-primary block w-full text-center">Go to sign-up</Link>
    </Shell>
  );

  if (mode === "deleted") return (
    <Shell>
      <h1 className="h1">Your details are deleted</h1>
      <p>We&apos;ve removed this unfinished sign-up and the email address with it. You won&apos;t hear from us again. If you change your mind, you&apos;re always welcome to sign up afresh.</p>
    </Shell>
  );
  if (mode === "delete") return (
    <Shell>
      <h1 className="h1">Delete these details?</h1>
      <p>This removes the unfinished PsyHuddle sign-up for <b>{info.email}</b>, and everything saved with it. It can&apos;t be undone.</p>
      <button className="btn-coral w-full" disabled={busy || info.done} onClick={async () => {
        setBusy(true);
        const { data } = await db().rpc("signup_help_delete", { t });
        setBusy(false);
        if (data) setMode("deleted"); else setInfo("bad");
      }}>{busy ? "Deleting…" : "Delete my details"}</button>
      {info.done && <p className="text-sm text-muted">This account has finished signing up. Delete it from Settings after signing in instead.</p>}
      <button className="w-full text-sm underline" onClick={() => setMode("help")}>No, show me how to finish</button>
    </Shell>
  );
  if (mode === "stop" || mode === "stopped") return (
    <Shell>
      {mode === "stop" && !info.opted_out ? (<>
        <h1 className="h1">Stop these emails?</h1>
        <p>We won&apos;t send any more reminders about finishing your sign-up. Your unfinished sign-up stays as it is, so you can still come back to it.</p>
        <button className="btn-primary w-full" disabled={busy} onClick={async () => {
          setBusy(true); const { data } = await db().rpc("signup_help_optout", { t, stop: true }); setBusy(false);
          if (data) { setInfo({ ...info, opted_out: true }); setMode("stopped"); }
        }}>{busy ? "One moment…" : "Stop these emails"}</button>
      </>) : (<>
        <h1 className="h1">No more reminders</h1>
        <p>{info.name ? `Done, ${info.name}. ` : ""}We won&apos;t email you about this sign-up again.</p>
        <button className="btn-ghost w-full" disabled={busy} onClick={async () => {
          setBusy(true); const { data } = await db().rpc("signup_help_optout", { t, stop: false }); setBusy(false);
          if (data) { setInfo({ ...info, opted_out: false }); setMode("help"); }
        }}>Oops, I&apos;d like the help emails</button>
      </>)}
      <button className="w-full text-sm underline" onClick={() => setMode("delete")}>Delete my details instead</button>
    </Shell>
  );

  if (info.done || !info.step) return (
    <Shell>
      <h1 className="h1">You&apos;re all set{info.name ? `, ${info.name}` : ""}</h1>
      <p>This sign-up is finished. Sign in to open PsyHuddle.</p>
      <Link href="/login" className="btn-primary block w-full text-center">Sign in</Link>
    </Shell>
  );

  const cur = STEPS.findIndex((s) => s.key === info.step);
  return (
    <Shell wide>
      <div>
        <h1 className="h1">{saved === "reason" ? "Thank you for telling us" : `Let's finish your sign-up${info.name ? `, ${info.name}` : ""}`}</h1>
        <p className="muted mt-1">{saved === "reason" ? "Here's a short guide for the step you stopped at. It takes about 3 minutes." : `You stopped at step ${cur + 1} of 3. Here's how to get through it.`}</p>
      </div>

      <ol className="space-y-3">
        {STEPS.map((s, i) => {
          const done = i < cur, here = i === cur;
          return (
            <li key={s.key} className={`flex gap-3 rounded-[18px] p-3 ${here ? "bg-soft" : ""}`}>
              <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full text-sm font-bold ${done ? "bg-brandink text-white" : here ? "bg-accent text-onaccent" : "bg-soft text-muted"}`}>{done ? "✓" : i + 1}</span>
              <div className="min-w-0 flex-1">
                <div className="font-bold">{s.title}{done && <span className="font-normal text-muted"> · done</span>}{here && <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-accent/20 px-2 py-0.5 text-xs font-bold text-accentink">You stopped here</span>}</div>
                {here ? <ul className="mt-2 list-disc space-y-1.5 pl-5 text-[0.9375rem]">{s.tips.map((x) => <li key={x}>{x}</li>)}</ul>
                  : !done && <p className="text-sm text-muted">{s.short}</p>}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="space-y-1">
        <Link href={stepLink(info.step)} className="btn-primary block w-full py-3 text-center">{stepButton(info.step)}</Link>
        <p className="text-center text-sm text-muted">Use this email address: <b className="text-ink">{info.email}</b></p>
      </div>

      <div className="space-y-3 border-t border-mist pt-4">
        <div>
          <h2 className="text-lg font-bold">Where did you get stuck?</h2>
          <p className="text-sm text-muted">Your answer goes to the PsyHuddle team, so we can fix it for everyone.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => <button key={r.key} type="button" disabled={busy} className={reason === r.key ? "chip-on" : "chip-off"} onClick={() => answer(r.key, null)}>{r.label}</button>)}
        </div>
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (note.trim()) answer(null, note); }}>
          <label className="label" htmlFor="note">Anything else we should know? (optional)</label>
          <textarea id="note" className="input min-h-24" maxLength={1000} value={note} onChange={(e) => { setNote(e.target.value); if (saved === "note") setSaved(""); }} placeholder="For example: the code email never came, I use Outlook" />
          <button className="btn-ghost w-full" disabled={busy || !note.trim()}>{saved === "note" ? "Sent. Thank you!" : "Send to the team"}</button>
        </form>
        <p className="text-sm text-muted">You can also reply to our email. A real person reads every reply.</p>
      </div>

      <p className="border-t border-mist pt-3 text-xs text-muted">
        {info.opted_out ? "You've turned off these reminders. " : ""}
        {!info.opted_out && <button className="underline" onClick={() => setMode("stop")}>Stop these emails</button>}{!info.opted_out && " · "}
        <button className="underline" onClick={() => setMode("delete")}>Delete my details</button> · <Link href="/privacy" className="underline">Privacy</Link>
      </p>
    </Shell>
  );
}

function Shell({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`mx-auto px-4 py-8 ${wide ? "max-w-xl" : "max-w-md"}`}>
      <Link href="/"><Logo /></Link>
      <div className="card mt-6 space-y-4">{children}</div>
    </div>
  );
}

export default function Page() {
  return <Suspense><Help /></Suspense>;
}
