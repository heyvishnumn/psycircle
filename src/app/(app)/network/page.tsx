"use client";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { PersonRow } from "@/components/PersonRow";
import { usePresence } from "@/lib/presence";
import { myConnections, openChat, other, type Conn } from "@/lib/connections";
import type { Profile, Role } from "@/lib/types";
import { ROLE_LABEL } from "@/lib/types";

function Network() {
  const { me } = useAuth();
  const router = useRouter();
  const [tab, setTab] = useState(useSearchParams().get("tab") || "connections");
  const [conns, setConns] = useState<Conn[]>([]);
  const [people, setPeople] = useState<Profile[]>([]);
  const [q, setQ] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [invite, setInvite] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => setConns(await myConnections(me!.id)), [me]);
  useEffect(() => { load(); }, [load]);
  useLive(load);

  useEffect(() => {
    if (tab !== "find") return;
    const t = setTimeout(async () => {
      let query = sb().from("profiles").select("*").neq("id", me!.id).not("consent_at", "is", null).limit(40);
      if (q) query = query.or(`full_name.ilike.%${q.replace(/[%,()]/g, "")}%,username.ilike.%${q.replace(/[%,()]/g, "")}%,city.ilike.%${q.replace(/[%,()]/g, "")}%,headline.ilike.%${q.replace(/[%,()]/g, "")}%`);
      else if (me!.city) query = query.order("city", { ascending: true });
      if (role) query = query.eq("role", role);
      const { data } = await query;
      const list = (data || []) as Profile[];
      if (!q && me!.city) list.sort((a, b) => Number(b.city === me!.city) - Number(a.city === me!.city));
      setPeople(list);
    }, 250);
    return () => clearTimeout(t);
  }, [tab, q, role, me]);

  useEffect(() => {
    if (tab !== "invite" || invite) return;
    (async () => {
      const { data } = await sb().from("invites").select("code").eq("inviter", me!.id).limit(1);
      let code = data?.[0]?.code;
      if (!code) { const r = await sb().from("invites").insert({ inviter: me!.id }).select("code").single(); code = r.data?.code; }
      setInvite(`${location.origin}/invite/${code}`);
    })();
  }, [tab, invite, me]);

  const accepted = conns.filter((c) => c.status === "accepted");
  const seen = usePresence(accepted.map((c) => other(c, me!.id).id));
  const incoming = conns.filter((c) => c.status === "pending" && c.addressee === me!.id);
  const outgoing = conns.filter((c) => c.status === "pending" && c.requester === me!.id);
  const statusWith = (id: string) => conns.find((c) => c.requester === id || c.addressee === id);

  const connectBtn = (p: Profile) => {
    const c = statusWith(p.id);
    if (c?.status === "accepted") return <button className="btn-ghost" onClick={async () => router.push(`/messages/${await openChat(p.id)}`)}>Message</button>;
    const withdraw = <button className="btn-ghost !py-1.5 text-xs" onClick={async () => { await sb().from("connections").delete().eq("id", c!.id); load(); }}>Withdraw</button>;
    if (c?.status === "pending" && c.requester !== me!.id) return <button className="btn-primary !py-1.5 text-xs" onClick={() => setTab("requests")}>Respond</button>;
    if (c && (c.status === "pending" || c.status === "declined") && c.requester === me!.id) return withdraw;
    return <button className="btn-primary" onClick={async () => {
      if (c) await sb().from("connections").delete().eq("id", c.id); // clear an old declined request
      await sb().from("connections").insert({ requester: me!.id, addressee: p.id }); load();
    }}>Connect</button>;
  };

  // Suggestions leave out people you're already connected with (a search still finds everyone).
  const connectedIds = new Set(accepted.map((c) => other(c, me!.id).id));
  const shown = q ? people : people.filter((p) => !connectedIds.has(p.id));
  const TABS = [["connections", `Connections (${accepted.length})`], ["requests", `Requests${incoming.length ? ` (${incoming.length})` : ""}`], ["find", "Find people"], ["invite", "Invite"]];
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="h1">Network</h1>
      <div className="flex gap-1 overflow-x-auto rounded-full bg-white p-1 shadow-card [scrollbar-width:none]">
        {TABS.map(([k, l]) => <button key={k} onClick={() => setTab(k)} className={`flex-auto whitespace-nowrap rounded-full px-1.5 py-2 text-[13px] font-semibold min-[400px]:px-2.5 min-[400px]:text-sm transition ${tab === k ? "bg-gradient-to-r from-brand to-brand2 text-white shadow" : "text-ink/60 hover:text-ink"}`}>{l}</button>)}
      </div>

      {tab === "connections" && (
        <div className="card divide-y divide-mist/70">
          {accepted.length === 0 && <p className="muted">No connections yet. Try <button className="underline" onClick={() => setTab("find")}>Find people</button>.</p>}
          {accepted.map((c) => { const p = other(c, me!.id); return <PersonRow key={c.id} p={p} last={seen[p.id]} right={connectBtn(p)} />; })}
        </div>
      )}

      {tab === "requests" && (
        <div className="space-y-4">
          <div className="card divide-y divide-mist/70">
            <div className="label">Received</div>
            {incoming.length === 0 && <p className="muted">No pending requests.</p>}
            {incoming.map((c) => (
              <div key={c.id}>
                <PersonRow p={c.req} right={
                  <div className="flex gap-2">
                    <button className="btn-primary" onClick={async () => { await sb().from("connections").update({ status: "accepted", responded_at: new Date().toISOString() }).eq("id", c.id); load(); }}>Accept</button>
                    <button className="btn-ghost" onClick={async () => { await sb().from("connections").update({ status: "declined", responded_at: new Date().toISOString() }).eq("id", c.id); load(); }}>Ignore</button>
                  </div>} />
                {c.note && <p className="pb-2 pl-14 text-sm italic text-ink/60">“{c.note}”</p>}
              </div>
            ))}
          </div>
          {outgoing.length > 0 && (
            <div className="card divide-y divide-mist/70">
              <div className="label">Sent</div>
              {outgoing.map((c) => <PersonRow key={c.id} p={c.addr} right={<button className="btn-ghost" onClick={async () => { await sb().from("connections").delete().eq("id", c.id); load(); }}>Withdraw</button>} />)}
            </div>
          )}
        </div>
      )}

      {tab === "find" && (
        <div className="space-y-3">
          <div className="flex gap-2">
            <input className="input" placeholder="Search by name, city or speciality" value={q} onChange={(e) => setQ(e.target.value)} />
            <select className="input w-44" value={role} onChange={(e) => setRole(e.target.value as Role | "")}><option value="">Everyone</option>{(Object.keys(ROLE_LABEL) as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
          </div>
          {!q && <div className="label">People you may know</div>}
          <div className="card divide-y divide-mist/70">
            {shown.length === 0 && <p className="muted">{q ? "Nobody matches that search." : "No new suggestions right now. Invite your Psy friends to grow the circle."}</p>}
            {shown.map((p) => <PersonRow key={p.id} p={p} right={connectBtn(p)} />)}
          </div>
        </div>
      )}

      {tab === "invite" && (
        <div className="card space-y-3">
          <p>Know someone who studies, practises or researches psychology? Share your personal link and bring them in. When they join, you&apos;ll get a connection request from them automatically.</p>
          <div className="flex gap-2">
            <input className="input" readOnly value={invite} />
            <button className="btn-primary" onClick={() => { navigator.clipboard.writeText(invite); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
          </div>
          <a className="btn-coral" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent("Join me on PsyHuddle, a community for people who study, practise or research psychology: " + invite)}`}>Share on WhatsApp</a>
        </div>
      )}
    </div>
  );
}
export default function Page() { return <Suspense><Network /></Suspense>; }
