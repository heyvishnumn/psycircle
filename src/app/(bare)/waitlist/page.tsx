"use client";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Icon, Logo } from "@/components/Icon";
import { useAuth } from "@/components/Auth";
import { sb } from "@/lib/supabase";
import { enablePush, pushStatus } from "@/lib/push";
import { redeemInvite } from "@/lib/invite";

/** Shown to people who signed up after the pilot filled. An admin lets them in from the Admin tab. */
export default function Waitlist() {
  const { me } = useAuth();
  const router = useRouter();
  const [alerts, setAlerts] = useState<"on" | "off" | "blocked" | "unsupported" | null>(null);
  const [note, setNote] = useState("");
  const [checking, setChecking] = useState(false);

  // Once an admin lets them in, take them straight to the feed.
  const check = useCallback(async (manual = false) => {
    if (manual) setChecking(true);
    const { data } = await sb().from("profiles").select("status").eq("id", me!.id).single();
    if (data?.status === "active") {
      await redeemInvite(me!.id);
      window.location.replace("/feed");
      return;
    }
    if (data && data.status !== "waitlisted") { router.replace("/hold"); return; }
    if (manual) { setChecking(false); setNote("You're still on the waiting list. We'll let you know as soon as you're in."); }
  }, [me, router]);

  useEffect(() => {
    pushStatus().then(setAlerts).catch(() => setAlerts("unsupported"));
    const t = setInterval(() => check(), 60000);
    const onVis = () => { if (document.visibilityState === "visible") check(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [check]);

  if (me!.status === "active") return <div className="card">You&apos;re in. <a href="/feed" className="underline">Go to your feed</a></div>;
  const first = (me!.full_name || "").split(" ")[0];

  return (
    <div className="space-y-4">
      <Logo />
      <div className="card space-y-3 text-center">
        <div className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-brand text-onbrand"><Icon name="ticket" size={30} /></div>
        <h1 className="h1">You&apos;re on the waiting list</h1>
        <p>Thanks for joining PsyHuddle{first ? `, ${first}` : ""}. Our pilot is full right now, so we&apos;re letting people in a few at a time.</p>
        <p className="rounded-2xl bg-soft px-4 py-3 font-semibold">We&apos;ll onboard you to the live app within 7 working days.</p>
      </div>

      <div className="card space-y-3">
        <div className="label">What happens next</div>
        <ol className="space-y-2.5 text-sm">
          <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-soft text-xs font-bold">1</span><span>Your profile is saved. You don&apos;t need to sign up again.</span></li>
          <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-soft text-xs font-bold">2</span><span>Our team lets people in, in the order they joined.</span></li>
          <li className="flex gap-3"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-soft text-xs font-bold">3</span><span>When you&apos;re in, open PsyHuddle and you&apos;ll go straight to your feed.</span></li>
        </ol>
        {alerts === "off" && (
          <button className="btn-primary w-full" onClick={async () => { const s = await enablePush(me!.id); if (s === "On") setAlerts("on"); else setNote(s); }}>
            <Icon name="bell" size={20} /> Alert me when I&apos;m in
          </button>
        )}
        {alerts === "on" && <p className="muted flex items-center gap-2"><Icon name="check" size={18} /> We&apos;ll send an alert to this phone when you&apos;re in.</p>}
        <button className="btn-ghost w-full" disabled={checking} onClick={() => check(true)}>{checking ? "Checking…" : "Check again"}</button>
        {note && <p className="muted text-center">{note}</p>}
      </div>

      <div className="flex justify-between text-sm">
        <a href="/settings" className="underline">Settings and my data</a>
        <button className="underline" onClick={async () => { await sb().auth.signOut(); location.href = "/"; }}>Sign out</button>
      </div>
    </div>
  );
}
