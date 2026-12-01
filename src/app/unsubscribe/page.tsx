"use client";
import Link from "next/link";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { createClient } from "@supabase/supabase-js";
import { Logo } from "@/components/Icon";

// Works without signing in: the link in every digest email carries the member's private code.
// Nothing changes until the button is pressed, so email link checkers can't unsubscribe anyone.
function Unsubscribe() {
  const t = useSearchParams().get("t") || "";
  const [state, setState] = useState<"ask" | "off" | "on" | "bad" | "busy">(t ? "ask" : "bad");
  const [name, setName] = useState("");
  const set = async (sub: boolean) => {
    setState("busy");
    const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, { auth: { persistSession: false } });
    const { data, error } = await db.rpc("digest_set_by_token", { t, sub });
    if (error || !data) return setState("bad");
    setName(String(data)); setState(sub ? "on" : "off");
  };
  return (
    <div className="mx-auto max-w-md px-5 py-10">
      <Link href="/"><Logo /></Link>
      <div className="card mt-6 space-y-3">
        {state === "ask" || state === "busy" ? (<>
          <h1 className="h1">Stop the weekly digest?</h1>
          <p>You&apos;ll stop getting the Monday email with new posts in your topics, upcoming rooms, events and openings. Everything stays in the app as usual.</p>
          <button className="btn-primary w-full" disabled={state === "busy"} onClick={() => set(false)}>{state === "busy" ? "One moment…" : "Unsubscribe"}</button>
        </>) : state === "off" ? (<>
          <h1 className="h1">You&apos;re unsubscribed</h1>
          <p>{name ? `Done, ${name}. ` : ""}You won&apos;t get the weekly digest any more. You can turn it back on any time in Settings.</p>
          <button className="btn-ghost w-full" onClick={() => set(true)}>Oops, keep sending it</button>
        </>) : state === "on" ? (<>
          <h1 className="h1">Digest is back on</h1>
          <p>You&apos;ll get the next one on Monday morning.</p>
          <Link href="/feed" className="btn-primary block w-full text-center">Open PsyHuddle</Link>
        </>) : (<>
          <h1 className="h1">This link doesn&apos;t work</h1>
          <p>It may be incomplete. Sign in and turn the weekly digest off in Settings instead.</p>
          <Link href="/settings" className="btn-primary block w-full text-center">Go to Settings</Link>
        </>)}
      </div>
    </div>
  );
}

export default function Page() {
  return <Suspense><Unsubscribe /></Suspense>;
}
