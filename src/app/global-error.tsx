"use client";
import "./globals.css";
import { CrashScreen } from "@/components/CrashScreen";

/** Last resort when even the main layout crashes. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en" data-theme="citrus">
      <body className="font-sans antialiased"><CrashScreen error={error} reset={reset} full /></body>
    </html>
  );
}
