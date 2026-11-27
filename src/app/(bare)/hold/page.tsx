"use client";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";

export default function Hold() {
  const { me } = useAuth();
  const [reasons, setReasons] = useState<{ reason: string; description: string; created_at: string }[]>([]);
  const [appeal, setAppeal] = useState<{ status: string; message: string } | null | undefined>(undefined);
  const [text, setText] = useState("");
  useEffect(() => {
    sb().from("reports").select("reason,description,created_at").eq("reported", me!.id).eq("status", "open").then(({ data }: { data: typeof reasons | null }) => setReasons(data || []));
    sb().from("appeals").select("status,message").eq("user_id", me!.id).maybeSingle().then(({ data }: { data: { status: string; message: string } | null }) => setAppeal(data));
  }, [me]);
  if (me!.status === "active") return <div className="card">Your account is active. <a href="/feed" className="underline">Go to feed</a></div>;
  return (
    <div className="space-y-4">
      <div className="font-serif text-2xl font-semibold">Psy<span className="text-coral">Circle</span></div>
      <div className="card space-y-2">
        <h1 className="h1">Your account is on hold</h1>
        <p>{me!.hold_reason || "Your account was paused by the PsyCircle team."} While it&apos;s on hold you can&apos;t post, message or join rooms. An admin will review it within 48 hours.</p>
      </div>
      {reasons.length > 0 && (
        <div className="card"><div className="label">Reasons given (reporters are kept anonymous)</div>
          <ul className="mt-2 space-y-2">{reasons.map((r, i) => <li key={i} className="rounded-lg bg-cream p-2 text-sm"><b>{r.reason}:</b> {r.description}</li>)}</ul></div>
      )}
      <div className="card space-y-3">
        <div className="label">Appeal</div>
        {appeal === undefined ? null : appeal ? (
          <p className="text-sm">You appealed: “{appeal.message}”. Status: <b>{appeal.status}</b>.</p>
        ) : (
          <>
            <p className="text-sm">You can appeal once. Explain your side clearly.</p>
            <textarea className="input min-h-28" value={text} onChange={(e) => setText(e.target.value)} />
            <button className="btn-primary" disabled={text.length < 10} onClick={async () => { await sb().from("appeals").insert({ user_id: me!.id, message: text }); setAppeal({ status: "pending", message: text }); }}>Send appeal</button>
          </>
        )}
      </div>
      <button className="text-sm underline" onClick={async () => { await sb().auth.signOut(); location.href = "/"; }}>Sign out</button>
    </div>
  );
}
