"use client";
import { useEffect } from "react";
import { reportError } from "@/lib/errorReport";

/** What a member sees if a page crashes: a calm message and a way back. The team is told automatically (fix 041). */
export function CrashScreen({ error, reset, full = false }: { error: Error & { digest?: string }; reset: () => void; full?: boolean }) {
  // Crashes on the server (they carry a "digest") were already recorded there.
  useEffect(() => { if (!error.digest) reportError(error, { where: "Page crashed" }); }, [error]);
  return (
    <div className={full ? "grid min-h-dvh place-items-center bg-cream p-4" : "py-6"}>
      <div className="card mx-auto max-w-md space-y-3 py-8 text-center">
        <div aria-hidden className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-soft text-2xl">🛠️</div>
        <h1 className="h1">Something went wrong</h1>
        <p className="muted">This part of PsyHuddle hit a problem. We&apos;ve been told automatically and will fix it. Nothing you posted has been lost.</p>
        <div className="flex flex-wrap justify-center gap-2 pt-1">
          <button className="btn-primary" onClick={() => reset()}>Try again</button>
          <a className="btn-ghost" href="/feed">Go to Home</a>
        </div>
      </div>
    </div>
  );
}
