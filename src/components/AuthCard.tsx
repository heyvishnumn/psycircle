import { Logo } from "./Icon";
import Link from "next/link";
export function AuthCard({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[radial-gradient(ellipse_at_top,rgb(var(--soft)),rgb(var(--bg))_60%)] px-4 py-10">
      <div className="w-full max-w-sm">
        <Link href="/" className="mb-6 flex justify-center"><Logo /></Link>
        <div className="card p-6 shadow-pop">
          <h1 className="h1">{title}</h1>
          {sub && <p className="muted mt-1">{sub}</p>}
          <div className="mt-5">{children}</div>
        </div>
      </div>
    </div>
  );
}
export function LinkedInButton({ label = "Continue with LinkedIn" }: { label?: string }) {
  return (
    <button
      type="button"
      className="btn w-full bg-[#0A66C2] py-2.5 text-white hover:brightness-110"
      onClick={async () => {
        const { sb } = await import("@/lib/supabase");
        await sb().auth.signInWithOAuth({
          provider: "linkedin_oidc",
          options: { redirectTo: `${location.origin}/auth/callback` },
        });
      }}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="M20.4 20.5h-3.6v-5.6c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9v5.7H9.3V9h3.4v1.6c.5-.9 1.6-1.8 3.4-1.8 3.6 0 4.3 2.4 4.3 5.5zM5.3 7.4a2.1 2.1 0 110-4.2 2.1 2.1 0 010 4.2zM7.1 20.5H3.5V9h3.6zM22.2 0H1.8C.8 0 0 .8 0 1.7v20.6c0 .9.8 1.7 1.8 1.7h20.4c1 0 1.8-.8 1.8-1.7V1.7C24 .8 23.2 0 22.2 0z"/></svg>
      {label}
    </button>
  );
}
export function Divider() {
  return <div className="my-4 flex items-center gap-3 text-xs text-ink/40"><div className="h-px flex-1 bg-mist" />or<div className="h-px flex-1 bg-mist" /></div>;
}
export function ErrorText({ msg }: { msg: string }) {
  return msg ? <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{msg}</p> : null;
}
