"use client";
import { CrashScreen } from "@/components/CrashScreen";

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CrashScreen error={error} reset={reset} full />;
}
