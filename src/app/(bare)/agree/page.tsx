"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/Auth";
import { ErrorText } from "@/components/AuthCard";
import { GuidelinesSummary } from "@/components/Guidelines";
import { Logo } from "@/components/Icon";
import { sb } from "@/lib/supabase";

/** Shown once to members who joined before the Community guidelines existed (or after they change). */
export default function Agree() {
  const { me, reload } = useAuth();
  const router = useRouter();
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const returning = !!me?.guidelines_accepted_at;

  return (
    <div className="space-y-5">
      <div>
        <Logo />
        <h1 className="h1 mt-4">{returning ? "Our Community guidelines have changed" : "Our Community guidelines"}</h1>
        <p className="muted">Before you carry on, please read how we look after each other on PsyHuddle. It takes a minute.</p>
      </div>
      <div className="card space-y-4">
        <GuidelinesSummary />
        <Link href="/guidelines" target="_blank" className="inline-block text-sm font-semibold underline">Read the full guidelines</Link>
      </div>
      <label className="card flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-1" checked={ok} onChange={(e) => setOk(e.target.checked)} />
        <span>I&apos;ll follow the Community guidelines. I understand that abusive words are blocked or checked by an admin, and that breaking the guidelines can lead to my account being put on hold.</span>
      </label>
      <button className="btn-coral w-full py-3 text-base" disabled={!ok || busy} onClick={async () => {
        setBusy(true); setErr("");
        const { error } = await sb().from("profiles").update({ guidelines_accepted_at: new Date().toISOString() }).eq("id", me!.id);
        if (error) { setBusy(false); return setErr("Couldn't save that. Check your connection and try again."); }
        await reload();
        router.replace("/feed");
      }}>{busy ? "Saving…" : "I agree, take me in"}</button>
      <ErrorText msg={err} />
    </div>
  );
}
