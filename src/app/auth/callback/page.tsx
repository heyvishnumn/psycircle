"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";

export default function Callback() {
  const router = useRouter();
  const [msg, setMsg] = useState("Signing you in…");
  useEffect(() => {
    (async () => {
      const code = new URLSearchParams(location.search).get("code");
      if (code) {
        const { error } = await sb().auth.exchangeCodeForSession(code);
        if (error) { setMsg("Sign-in didn't complete. Please try again."); return; }
      }
      const { data } = await sb().auth.getSession();
      if (!data.session) { router.replace("/login"); return; }
      const { data: p } = await sb().from("profiles").select("consent_at").eq("id", data.session.user.id).single();
      router.replace(p?.consent_at ? "/feed" : "/onboarding");
    })();
  }, [router]);
  return <div className="grid h-screen place-items-center muted">{msg}</div>;
}
