"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { enablePush, disablePush, pushStatus } from "@/lib/push";
import { useAuth } from "@/components/Auth";
import { PersonRow } from "@/components/PersonRow";
import type { Profile } from "@/lib/types";

export default function Settings() {
  const { me, reload } = useAuth();
  const [blocked, setBlocked] = useState<Profile[]>([]);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const loadBlocks = () => sb().from("blocks").select("p:profiles!blocks_blocked_fkey(*)").eq("blocker", me!.id).then(({ data }: { data: { p: Profile }[] | null }) => setBlocked((data || []).map((b) => b.p)));
  useEffect(() => { loadBlocks(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [alerts, setAlerts] = useState("");
  useEffect(() => { pushStatus().then((st) => setAlerts(st === "on" ? "On" : "")); }, []);
  const toggle = async (k: "email_notifications" | "consent_marketing" | "show_last_seen", val: boolean) => { await sb().from("profiles").update({ [k]: val }).eq("id", me!.id); reload(); };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="h1">Settings</h1>
      <div className="card space-y-3">
        <div className="label">Notifications</div>
        <label className="flex items-center justify-between text-sm"><span>Email me about connection requests, referrals and invites <span className="text-xs text-ink/40">(coming soon, in-app notifications work now)</span></span><input type="checkbox" checked={me!.email_notifications} onChange={(e) => toggle("email_notifications", e.target.checked)} /></label>
        <label className="flex items-center justify-between text-sm"><span>Show when I&apos;m online and last seen <span className="block text-xs text-ink/40">Only your connections see it. If you turn it off, you won&apos;t see theirs either.</span></span><input type="checkbox" checked={me!.show_last_seen ?? true} onChange={(e) => toggle("show_last_seen", e.target.checked)} /></label>
        <div className="flex items-center justify-between gap-3 text-sm"><span>Push notifications on this device <span className="block text-xs text-ink/40">New messages, connection requests, referrals, room invites and comments, even when the app is closed.</span></span>
          {alerts === "On"
            ? <button type="button" className="btn-ghost shrink-0 !py-1.5 text-xs" onClick={async () => { await disablePush(); setAlerts(""); }}>On · turn off</button>
            : <button type="button" className="btn-primary shrink-0 !py-1.5 text-xs" onClick={async () => setAlerts(await enablePush(me!.id))}>Turn on</button>}</div>
        {alerts && alerts !== "On" && <p className="text-xs text-red-700">{alerts}</p>}
        <label className="flex items-center justify-between text-sm">Occasional community event emails<input type="checkbox" checked={me!.consent_marketing} onChange={(e) => toggle("consent_marketing", e.target.checked)} /></label>
      </div>
      <div className="card space-y-3">
        <div className="label">Password</div>
        <div className="flex gap-2"><input className="input" type="password" placeholder="New password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className="btn-primary" disabled={pw.length < 8} onClick={async () => { const { error } = await sb().auth.updateUser({ password: pw }); setMsg(error ? error.message : "Password updated."); setPw(""); }}>Update</button></div>
        {msg && <p className="text-sm">{msg}</p>}
      </div>
      <div className="card">
        <div className="label">Blocked members</div>
        {blocked.length === 0 && <p className="muted">You haven&apos;t blocked anyone.</p>}
        {blocked.map((p) => <PersonRow key={p.id} p={p} right={<button className="btn-ghost" onClick={async () => { await sb().from("blocks").delete().match({ blocker: me!.id, blocked: p.id }); loadBlocks(); }}>Unblock</button>} />)}
      </div>
      <div className="card space-y-3">
        <div className="label">Your data</div>
        <p className="text-sm">You agreed to our terms on {me!.consent_at ? new Date(me!.consent_at).toLocaleDateString("en-IN") : "—"}. Read the <Link href="/privacy" className="underline">privacy notice</Link>.</p>
        <button className="btn-ghost" onClick={async () => {
          const { data } = await sb().rpc("export_my_data");
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
          a.download = `psyhuddle-${me!.username}.json`; a.click();
        }}>Download my data</button>
        <button className="btn-ghost text-red-700" onClick={async () => {
          if (prompt('This permanently deletes your account, posts, messages and connections. Type DELETE to confirm.') !== "DELETE") return;
          const { error } = await sb().rpc("delete_my_account");
          if (error) return alert(error.message);
          await sb().auth.signOut(); location.href = "/";
        }}>Delete my account</button>
      </div>
      <button className="btn-ghost w-full" onClick={async () => { await sb().auth.signOut(); location.href = "/"; }}>Sign out</button>
    </div>
  );
}
