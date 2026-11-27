"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { ErrorText } from "./AuthCard";

/** Email -> 6-digit code -> set password. Used for sign-up and for password reset. */
export function OtpFlow({ mode }: { mode: "signup" | "reset" }) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code" | "password">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true); setErr("");
    const { error } = await sb().auth.signInWithOtp({ email, options: { shouldCreateUser: mode === "signup" } });
    setBusy(false);
    if (error) setErr(mode === "reset" && error.message.includes("Signups not allowed") ? "No account uses that email." : error.message);
    else setStep("code");
  };

  if (step === "email")
    return (
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <div><label className="label">Email</label><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></div>
        <button className="btn-primary w-full py-2.5" disabled={busy}>{busy ? "Sending…" : "Send me a code"}</button>
        <ErrorText msg={err} />
      </form>
    );

  if (step === "code")
    return (
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr("");
          const token = code.trim();
          // New accounts get a "signup" code, existing ones an "email" code; try both.
          let { error } = await sb().auth.verifyOtp({ email, token, type: "email" });
          if (error) ({ error } = await sb().auth.verifyOtp({ email, token, type: "signup" }));
          setBusy(false);
          if (error) setErr(/expired/i.test(error.message) ? "That code has expired. Tap \"Send a new code\" and use the newest email." : "That code didn't work. Use the code from the newest email, or send a new one.");
          else setStep("password");
        }}
      >
        <p className="muted">We sent a code to <b>{email}</b>. It may take a minute, and check spam too.</p>
        <input className="input text-center text-2xl tracking-[0.4em]" inputMode="numeric" maxLength={10} required value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
        <button className="btn-primary w-full py-2.5" disabled={busy || code.length < 6}>{busy ? "Checking…" : "Verify"}</button>
        <button type="button" className="w-full text-sm underline" onClick={send}>Send a new code</button>
        <ErrorText msg={err} />
      </form>
    );

  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault(); setErr("");
        if (pw.length < 8) return setErr("Use at least 8 characters.");
        if (pw !== pw2) return setErr("The two passwords don't match.");
        setBusy(true);
        const { error } = await sb().auth.updateUser({ password: pw });
        setBusy(false);
        if (error) setErr(error.message);
        else router.replace(mode === "signup" ? "/onboarding" : "/feed");
      }}
    >
      <p className="muted">Email verified. Now {mode === "signup" ? "choose" : "set a new"} password for signing in.</p>
      <div><label className="label">Password</label><input className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
      <div><label className="label">Confirm password</label><input className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
      <button className="btn-primary w-full py-2.5" disabled={busy}>{busy ? "Saving…" : "Continue"}</button>
      <ErrorText msg={err} />
    </form>
  );
}
