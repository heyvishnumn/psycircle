import Link from "next/link";
import { redirect } from "next/navigation";
import { Icon, Logo } from "@/components/Icon";
import { InstallButton } from "@/components/InstallPrompt";
import { CONTACT_EMAIL } from "@/lib/contact";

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
      <div className="relative overflow-hidden bg-gradient-to-b from-c1 to-cream" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <span className="aura !right-[-80px] !top-[-60px] !h-[380px] !w-[380px]" aria-hidden />
        <svg className="absolute inset-x-0 bottom-0 h-[120px] w-full" viewBox="0 0 400 90" preserveAspectRatio="none" aria-hidden><path d="M0 50 C80 20 160 80 240 50 S360 30 400 45 V90 H0Z" fill="rgb(var(--surface))" opacity=".7" /><path d="M0 65 C90 45 170 90 260 65 S370 55 400 62 V90 H0Z" fill="rgb(var(--bg))" /></svg>
        <div className="relative mx-auto max-w-5xl px-6 pb-28 pt-6">
          <div className="flex items-center justify-between">
            <Logo small />
            <Link href="/login" className="rounded-full bg-soft px-4 py-2 text-sm font-semibold hover:brightness-125">Sign in</Link>
          </div>
          <div className="rise mt-16 max-w-2xl md:mt-24">
            <span className="inline-flex items-center gap-2 rounded-full bg-accent/15 px-3 py-1 text-xs font-bold uppercase tracking-wider text-accentink"><i className="blink h-2 w-2 rounded-full bg-accent" />Free for every member</span>
            <h1 className="mt-5 text-4xl font-bold leading-[1.1] tracking-tight md:text-6xl">A trusted circle for people who work in psychology.</h1>
            <p className="mt-5 max-w-xl text-lg text-ink2">Whether you practise, research or study psychology, connect with peers, share what you&apos;re learning and join live voice rooms, all in one place.</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/signup" className="btn-primary px-7 py-3.5 text-base">Join PsyHuddle</Link>
              <Link href="/login" className="btn-ghost px-7 py-3.5 text-base">I have an account</Link>
            </div>
            <InstallButton className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-brandink underline-offset-4 hover:underline" />
          </div>
        </div>
      </div>
      <div className="relative mx-auto -mt-12 grid max-w-5xl gap-4 px-6 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f, i) => (
          <div key={f.title} className="card rise" style={{ "--i": i + 1 } as React.CSSProperties}>
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-brand/15 text-brandink"><Icon name={f.icon} /></div>
            <div className="mt-3 font-bold">{f.title}</div>
            <p className="mt-1 text-sm text-muted">{f.text}</p>
          </div>
        ))}
      </div>
      <p className="mx-auto max-w-5xl px-6 py-10 text-xs text-muted">Free for the psychology community. <Link className="underline" href="/privacy">Privacy &amp; data</Link> · <Link className="underline" href="/terms">Terms</Link> · <Link className="underline" href="/guidelines">Community guidelines</Link> · <Link className="underline" href="/child-safety">Child safety</Link> · <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a></p>
    </div>
  );
}
