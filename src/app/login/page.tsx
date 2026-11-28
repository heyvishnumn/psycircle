"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb } from "@/lib/supabase";
import { AuthCard, Divider, ErrorText, LinkedInButton } from "@/components/AuthCard";

function LoginForm() {
  const router = useRouter();
  const raw = useSearchParams().get("next") || "/feed";
  const next = raw.startsWith("/") && !raw.startsWith("//") ? raw : "/feed";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <AuthCard title="Welcome back" sub="Sign in to your PsyHuddle account.">
      {process.env.NEXT_PUBLIC_LINKEDIN_ENABLED === "true" && <><LinkedInButton />
      <Divider /></>}
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setErr("");
          const id = email.trim();
          const byPhone = !id.includes("@");
          let loginEmail = id;
          if (byPhone) {
            // Phone sign-in: the database checks the password and only then tells us which account it is.
            const { data, error } = await sb().rpc("phone_login_email", { p_phone: id, p_password: password });
            if (error || !data) {
              setBusy(false);
              setErr(error ? error.message : "That phone number and password don't match. Add your number to your profile first, or sign in with your email.");
              return;
            }
            loginEmail = data as string;
          }
          const { error } = await sb().auth.signInWithPassword({ email: loginEmail, password });
          setBusy(false);
          if (error) setErr(error.message === "Invalid login credentials" ? `That ${byPhone ? "phone number" : "email"} and password don't match.` : error.message);
          else router.replace(next);
        }}
      >
        <div><label className="label">Email or phone number</label><input className="input" type="text" inputMode="email" autoComplete="username" placeholder="you@example.com or +91 98765 43210" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div><label className="label">Password</label><input className="input" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        <button className="btn-primary w-full py-2.5" disabled={busy}>{busy ? "Signing in…" : "Sign in"}</button>
        <ErrorText msg={err} />
      </form>
      <div className="mt-4 flex justify-between text-sm">
        <Link href="/forgot" className="underline">Forgot password?</Link>
        <Link href="/signup" className="font-semibold underline">Create account</Link>
      </div>
    </AuthCard>
  );
}
export default function Login() { return <Suspense><LoginForm /></Suspense>; }
