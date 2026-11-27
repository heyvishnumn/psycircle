import Link from "next/link";
import { redirect } from "next/navigation";

export default async function Landing({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  // Email confirmation links land here with ?code=...; finish sign-in on the callback page.
  const { code } = await searchParams;
  if (code) redirect(`/auth/callback?code=${encodeURIComponent(code)}`);
  return (
    <div className="min-h-screen bg-ink text-cream">
      <div className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
        <div className="font-serif text-3xl font-semibold">Psy<span className="text-coral">Circle</span></div>
        <h1 className="mt-10 font-serif text-4xl font-semibold leading-tight md:text-5xl">A trusted circle for people who work in psychology.</h1>
        <p className="mt-5 max-w-xl text-lg text-cream/75">Connect with registered psychologists, professionals, researchers and students. Talk, share, refer clients safely and join live voice rooms. Free for every member.</p>
        <div className="mt-10 flex flex-wrap gap-3">
          <Link href="/signup" className="btn-coral px-6 py-3 text-base">Join PsyCircle</Link>
          <Link href="/login" className="btn border border-cream/30 px-6 py-3 text-base hover:bg-white/10">Sign in</Link>
        </div>
        <p className="mt-16 text-xs text-cream/50">Pilot version for testing. <Link className="underline" href="/privacy">Privacy &amp; data</Link></p>
      </div>
    </div>
  );
}
