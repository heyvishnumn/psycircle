"use client";
import { AuthGate } from "@/components/Auth";
export default function Bare({ children }: { children: React.ReactNode }) {
  return <AuthGate><div className="mx-auto max-w-xl px-4 py-8">{children}</div></AuthGate>;
}
