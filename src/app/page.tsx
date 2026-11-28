import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon, Logo } from "@/components/Icon";

const FEATURES = [
  { icon: "users", title: "Your professional circle", text: "Connect with psychologists, researchers and students. Every member shows their role." },
  { icon: "chat", title: "Private messages and groups", text: "Chat one to one or in groups, only with people you're connected to." },
  { icon: "mic", title: "Live voice rooms", text: "Drop into audio rooms for peer support, Q&As and talks. Never recorded." },
  { icon: "send", title: "Safe client referrals", text: "Refer clients to registered psychologists with a structured, anonymous form." },
];

export default async function Landing({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  // Email confirmation links land here with ?code=...; finish sign-in on the callback page.
  const { code } = await searchParams;
  if (code) redirect(`/auth/callback?code=${encodeURIComponent(code)}`);
  return (
    <div className="min-h-screen overflow-hidden bg-cream">
      <div className="relative bg-gradient-to-br from-brand via-brand2 to-accent text-white">
        <svg className="absolute inset-0 h-full w-full opacity-15" aria-hidden><defs><pattern id="d" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1.6" fill="white" /></pattern></defs><rect width="100%" height="100%" fill="url(#d)" /></svg>
        <div className="relative mx-auto max-w-5xl px-6 pb-24 pt-6">
          <div className="flex items-center justify-between">
            <span className="rounded-2xl bg-white/95 px-3 py-1.5 text-ink shadow-lg"><Logo small /></span>
            <Link href="/login" className="rounded-full bg-white/15 px-4 py-2 text-sm font-semibold backdrop-blur hover:bg-white/25">Sign in</Link>
          </div>
          <div className="mt-16 max-w-2xl md:mt-24">
            <span className="rounded-full bg-white/20 px-3 py-1 text-xs font-bold uppercase tracking-wider backdrop-blur">Free for every member</span>
            <h1 className="mt-5 text-4xl font-extrabold leading-[1.1] tracking-tight md:text-6xl">A trusted circle for people who work in psychology.</h1>
            <p className="mt-5 max-w-xl text-lg text-white/85">Talk with colleagues, share what you&apos;re learning, refer clients safely and join live voice rooms, all in one place.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup" className="btn bg-white px-7 py-3.5 text-base text-brand shadow-xl hover:brightness-95">Join PsyCircle</Link>
              <Link href="/login" className="btn border border-white/50 px-7 py-3.5 text-base text-white hover:bg-white/10">I have an account</Link>
            </div>
          </div>
        </div>
      </div>
      <div className="relative mx-auto -mt-12 grid max-w-5xl gap-4 px-6 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f) => (
          <div key={f.title} className="card">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-soft text-brand"><Icon name={f.icon} /></div>
            <div className="mt-3 font-bold">{f.title}</div>
            <p className="mt-1 text-sm text-ink/60">{f.text}</p>
          </div>
        ))}
      </div>
      <p className="mx-auto max-w-5xl px-6 py-10 text-xs text-ink/45">Pilot version for testing. <Link className="underline" href="/privacy">Privacy &amp; data</Link> · <Link className="underline" href="/terms">Terms</Link></p>
    </div>
  );
}
