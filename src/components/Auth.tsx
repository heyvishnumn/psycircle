"use client";
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import type { Session } from "@supabase/supabase-js";
import { sb } from "@/lib/supabase";
import type { Profile } from "@/lib/types";
import { needsGuidelines } from "@/lib/guidelines";

type Ctx = { session: Session | null; me: Profile | null; reload: () => Promise<void> };
const AuthCtx = createContext<Ctx>({ session: null, me: null, reload: async () => {} });
export const useAuth = () => useContext(AuthCtx);

/** Wraps signed-in pages: sends visitors to login, new members to onboarding, members who haven't agreed to the Community guidelines to /agree, held accounts to /hold, and people waiting for a pilot place to /waitlist. */
export function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [session, setSession] = useState<Session | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [ready, setReady] = useState(false);

  const load = useCallback(async () => {
    const { data } = await sb().auth.getSession();
    setSession(data.session);
    if (!data.session) {
      router.replace(`/login?next=${encodeURIComponent(path)}`);
      return;
    }
    const { data: p } = await sb().from("profiles").select("*").eq("id", data.session.user.id).single();
    setMe(p as Profile);
    if (p && !p.consent_at && path !== "/onboarding") router.replace("/onboarding");
    else if (needsGuidelines(p)) { if (path !== "/agree") router.replace("/agree"); }
    else if (p && p.status === "waitlisted" && !["/waitlist", "/settings"].includes(path)) router.replace("/waitlist");
    else if (p && p.status !== "active" && p.status !== "waitlisted" && !["/hold", "/settings"].includes(path)) router.replace("/hold");
    setReady(true);
  }, [path, router]);

  useEffect(() => {
    load();
    const { data: sub } = sb().auth.onAuthStateChange((e: string) => {
      if (e === "SIGNED_OUT") router.replace("/login");
    });
    return () => sub.subscription.unsubscribe();
  }, [load, router]);

  if (!ready || !me) {
    return <div className="grid h-screen place-items-center muted">Loading PsyHuddle…</div>;
  }
  return <AuthCtx.Provider value={{ session, me, reload: load }}>{children}</AuthCtx.Provider>;
}
