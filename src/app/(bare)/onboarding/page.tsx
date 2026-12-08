"use client";
import { Logo } from "@/components/Icon";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/Auth";
import { ErrorText } from "@/components/AuthCard";
import { checkProfile, cleanProfile, ProfileFields, savePhone, uploadAvatar, useDraft } from "@/components/ProfileForm";
import { Avatar } from "@/components/Avatar";
import { sb } from "@/lib/supabase";
import { redeemInvite } from "@/lib/invite";
import { guidelinesError } from "@/lib/guidelines";
import { GuidelinesSummary } from "@/components/Guidelines";

export default function Onboarding() {
  const { me, reload } = useAuth();
  const router = useRouter();
  const [v, set] = useDraft({ ...me!, role: me!.role });
  const [consent, setConsent] = useState(false);
  const [rules, setRules] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [pw, setPw] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const fromLinkedIn = me!.signup_method === "linkedin_oidc";

  return (
    <form
      className="space-y-5"
      onSubmit={async (e) => {
        e.preventDefault(); setErr("");
        const bad = checkProfile(v); if (bad) return setErr(bad);
        if (!consent) return setErr("Please accept the terms and privacy notice to continue.");
        if (!rules) return setErr("Please agree to follow the Community guidelines to continue.");
        if (fromLinkedIn && pw.length < 8) return setErr("Choose a password of at least 8 characters, so you can also sign in with email.");
        setBusy(true);
        if (fromLinkedIn) {
          const { error } = await sb().auth.updateUser({ password: pw });
          if (error) { setBusy(false); return setErr(error.message); }
        }
        const perr = await savePhone(me!.id, v); if (perr) { setBusy(false); return setErr("Couldn't save phone: " + perr.message); }
        const now = new Date().toISOString();
        // guidelines_accepted_at only exists once SQL fix 030 has run.
        const agreed = "guidelines_accepted_at" in me! ? { guidelines_accepted_at: now } : {};
        const { error } = await sb().from("profiles").update({ ...cleanProfile(v), consent_at: now, consent_marketing: marketing, ...agreed }).eq("id", me!.id);
        if (error) { setBusy(false); return setErr(guidelinesError(error) || error.message); }
        // If the member cap is reached, the database has just put this person on the waiting list.
        const { data: st } = await sb().from("profiles").select("status").eq("id", me!.id).single();
        if (st?.status === "waitlisted") { await reload(); router.replace("/waitlist"); return; }
        await redeemInvite(me!.id);
        await reload();
        router.replace("/feed");
      }}
    >
      <div>
        <Logo />
        <h1 className="h1 mt-4">Set up your profile</h1>
        <p className="muted">This is how other members will see you. You can change it any time.</p>
      </div>
      <div className="card space-y-4">
        <div className="flex items-center gap-3">
          <Avatar p={{ full_name: v.full_name || "", avatar_url: v.avatar_url || null }} size={64} />
          <label className="btn-ghost cursor-pointer">Add photo
            <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
              const file = e.target.files?.[0]; e.target.value = ""; if (!file) return;
              setErr("");
              try { set({ ...v, avatar_url: await uploadAvatar(me!.id, file) }); } catch (x) { setErr((x as Error).message); }
            }} />
          </label>
        </div>
        <ProfileFields v={v} set={set} />
        {fromLinkedIn && (
          <div><label className="label">Password for email sign-in</label><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        )}
      </div>
      <div className="card space-y-4">
        <div>
          <h2 className="text-lg font-bold">Community guidelines</h2>
          <p className="text-sm text-muted">How we look after each other here. <Link href="/guidelines" target="_blank" className="underline">Read the full guidelines</Link></p>
        </div>
        <GuidelinesSummary />
        <label className="flex items-start gap-2 border-t border-mist pt-3 text-sm"><input type="checkbox" className="mt-1" checked={rules} onChange={(e) => setRules(e.target.checked)} />
          <span>I&apos;ll follow the Community guidelines. I understand that abusive words are blocked or checked by an admin.</span></label>
      </div>
      <div className="card space-y-3 text-sm">
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I agree to the <Link href="/terms" target="_blank" className="underline">Terms</Link> and <Link href="/privacy" target="_blank" className="underline">Privacy notice</Link>, and consent to PsyHuddle processing my profile data to run the community. I will never share identifiable client information.</span></label>
        <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} />
          <span>Send me occasional emails about community events (optional).</span></label>
      </div>
      <button className="btn-coral w-full py-3 text-base" disabled={busy}>{busy ? "Saving…" : "Enter PsyHuddle"}</button>
      <ErrorText msg={err} />
    </form>
  );
}
