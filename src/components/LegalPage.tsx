import Link from "next/link";
export function LegalPage({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/" className="font-serif text-2xl font-semibold">Psy<span className="text-coral">Circle</span></Link>
      <h1 className="h1 mt-6">{title}</h1>
      <p className="mt-1 text-xs text-ink/50">Pilot version, November 2026. Draft pending legal review.</p>
      <div className="mt-6 space-y-4 text-[15px] leading-relaxed [&_h2]:mt-6 [&_h2]:font-semibold">{children}</div>
    </div>
  );
}
