"use client";
import { EmptyState, TilesLoading } from "@/components/Skeleton";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { openChat } from "@/lib/connections";
import { MODE_LABEL, RESEARCH_KINDS, RESEARCH_TOPICS, type ResearchKind } from "@/lib/grow";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Badge } from "@/components/Badge";
import { GrowNav } from "@/components/GrowNav";
import { Icon } from "@/components/Icon";
import { ReportDialog } from "@/components/ReportDialog";
import { displayName, timeAgo, type Profile } from "@/lib/types";
import { friendlyError, toast } from "@/lib/toast";

type RPost = { id: string; author: string; kind: ResearchKind; title: string; body: string; topic: string; mode: string; location: string | null; deadline: string | null; link: string | null; open: boolean; created_at: string; a: Profile };
type Conn = { id: string; requester: string; addressee: string; status: string };
const BLANK = { kind: "participants" as ResearchKind, title: "", body: "", topic: "Clinical", mode: "online", location: "", deadline: "", link: "" };

export default function Research() {
  const { me } = useAuth();
  const router = useRouter();
  const [posts, setPosts] = useState<RPost[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [conns, setConns] = useState<Conn[]>([]);
  const [kind, setKind] = useState<ResearchKind | "">("");
  const [topic, setTopic] = useState("");
  const [mineOnly, setMineOnly] = useState(false);
  const [composing, setComposing] = useState(false);
  const [form, setForm] = useState(BLANK);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [report, setReport] = useState<{ user: string; text: string } | null>(null);

  const load = useCallback(async () => {
    const [{ data: p }, { data: c }] = await Promise.all([
      sb().from("research_posts").select("*, a:profiles!research_posts_author_fkey(*)").order("created_at", { ascending: false }).limit(100),
      sb().from("connections").select("id,requester,addressee,status").or(`requester.eq.${me!.id},addressee.eq.${me!.id}`),
    ]);
    setPosts((p || []) as RPost[]);
    setLoaded(true);
    setConns((c || []) as Conn[]);
  }, [me]);
  useEffect(() => { load(); }, [load]);
  useLive(load);

  const set = (k: keyof typeof BLANK) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const connWith = (id: string) => conns.find((c) => (c.requester === me!.id && c.addressee === id) || (c.addressee === me!.id && c.requester === id));
  const today = new Date().toISOString().slice(0, 10);
  const shown = posts
    .filter((p) => (mineOnly ? p.author === me!.id : p.open || p.author === me!.id))
    .filter((p) => !kind || p.kind === kind)
    .filter((p) => !topic || p.topic === topic);

  const reply = (p: RPost) => {
    const c = connWith(p.author);
    if (c?.status === "accepted") return <button className="btn-primary flex-1" onClick={async () => { try { router.push(`/messages/${await openChat(p.author)}`); } catch { toast.error("Messaging isn't available with this member."); } }}><Icon name="chat" size={18} /> Message</button>;
    if (c?.status === "pending" && c.requester === me!.id) return <span className="flex-1 rounded-full bg-soft px-4 py-2.5 text-center text-sm font-bold text-ink2">Connection request sent</span>;
    if (c?.status === "pending") return <Link href="/network?tab=requests" className="btn-primary flex-1">They asked to connect. Respond</Link>;
    return <button className="btn-primary flex-1" onClick={async () => {
      if (c) await sb().from("connections").delete().eq("id", c.id); // clear an old declined request
      const { error } = await sb().from("connections").insert({ requester: me!.id, addressee: p.author, note: `About your research post: ${p.title}`.slice(0, 200) });
      if (error) toast.error(friendlyError(error, "send the request")); else { toast.ok("Connection request sent", "You can message once they accept."); load(); }
    }}><Icon name="users" size={18} /> Connect to reply</button>;
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <GrowNav at="research" />
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="h1">Research board</h1>
          <p className="muted mt-1">Calls for participants, co-authors, supervisors and collaborators. To reply, message the poster if you&apos;re connected, or send a connection request.</p>
        </div>
      </div>
      {!composing && <button data-haptic="tick" className="btn-dark w-full" onClick={() => { setComposing(true); setErr(""); }}><Icon name="plus" size={20} /> New research post</button>}

      {composing && (
        <form className="card rise space-y-3" onSubmit={async (e) => {
          e.preventDefault(); setErr("");
          const row = { author: me!.id, kind: form.kind, title: form.title.trim(), body: form.body.trim(), topic: form.topic, mode: form.mode,
            location: form.location.trim() || null, deadline: form.deadline || null, link: form.link.trim() || null };
          if (row.title.length < 5) return setErr("Give it a title of at least 5 characters.");
          if (row.body.length < 20) return setErr("Describe it in a little more detail (at least 20 characters).");
          if (row.link && !/^https?:\/\//i.test(row.link)) return setErr("Links must start with https://");
          setBusy(true);
          const { error } = await sb().from("research_posts").insert(row);
          setBusy(false);
          if (error) { const m = friendlyError(error, "post this"); setErr(m); toast.error(m); return; }
          setForm(BLANK); setComposing(false); toast.ok("Posted to the research board", "Members can now see it and connect with you about it."); load();
        }}>
          <h2 className="sec">New research post</h2>
          <div><label className="label">What are you looking for?</label>
            <div className="flex flex-wrap gap-2">{(Object.keys(RESEARCH_KINDS) as ResearchKind[]).map((k) => (
              <button type="button" key={k} data-haptic="tick" onClick={() => setForm({ ...form, kind: k })} className={`${form.kind === k ? "chip-on" : "chip-off"} !min-h-10 !px-3 !text-sm`}>{RESEARCH_KINDS[k].label}</button>
            ))}</div></div>
          <div><label className="label">Title</label><input className="input" maxLength={140} placeholder={form.kind === "participants" ? "e.g. Survey on sleep and exam stress (18-25)" : "e.g. Co-author for a scoping review on screen time"} value={form.title} onChange={set("title")} /></div>
          <div><label className="label">Details</label><textarea className="input min-h-28" maxLength={3000} placeholder={form.kind === "participants" ? "Who can take part, what it involves, how long it takes, and your ethics approval if you have one." : "What the project is, what you need, and the time it may take."} value={form.body} onChange={set("body")} /></div>
          <div className="grid grid-cols-2 gap-2">
            <div><label className="label">Area</label><select className="input" value={form.topic} onChange={set("topic")}>{RESEARCH_TOPICS.map((t) => <option key={t}>{t}</option>)}</select></div>
            <div><label className="label">Mode</label><select className="input" value={form.mode} onChange={set("mode")}>{Object.entries(MODE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
            <div><label className="label">City or region (optional)</label><input className="input" maxLength={80} value={form.location} onChange={set("location")} /></div>
            <div><label className="label">Closes on (optional)</label><input type="date" className="input" min={today} value={form.deadline} onChange={set("deadline")} /></div>
          </div>
          <div><label className="label">Link (optional, e.g. form or study page)</label><input className="input" type="url" maxLength={300} placeholder="https://" value={form.link} onChange={set("link")} /></div>
          <p className="text-[0.8125rem] text-muted">Never include client or participant names or anything that could identify them.</p>
          {err && <p role="alert" className="rounded-2xl bg-danger/10 px-3 py-2 text-sm font-semibold text-danger">{err}</p>}
          <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={() => { setComposing(false); setErr(""); }}>Cancel</button><button data-haptic="send" className="btn-primary flex-1" disabled={busy}>{busy ? "Posting…" : "Post"}</button></div>
        </form>
      )}

      <div className="space-y-2">
        <div className="no-bar -mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:-mx-5 sm:px-5">
          <button data-haptic="tick" onClick={() => setKind("")} className={`${kind === "" ? "chip-on" : "chip-off"} !min-h-10 shrink-0 !px-3 !text-sm`}>All</button>
          {(Object.keys(RESEARCH_KINDS) as ResearchKind[]).map((k) => (
            <button key={k} data-haptic="tick" onClick={() => setKind(k)} className={`${kind === k ? "chip-on" : "chip-off"} !min-h-10 shrink-0 !px-3 !text-sm`}>{RESEARCH_KINDS[k].short}</button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <select aria-label="Area" className="input !min-h-10 flex-1 !py-1.5" value={topic} onChange={(e) => setTopic(e.target.value)}><option value="">All areas</option>{RESEARCH_TOPICS.map((t) => <option key={t}>{t}</option>)}</select>
          <label className="flex shrink-0 items-center gap-2 text-sm font-semibold"><input type="checkbox" className="h-5 w-5 accent-[rgb(var(--brand))]" checked={mineOnly} onChange={(e) => setMineOnly(e.target.checked)} /> My posts</label>
        </div>
      </div>

      {!loaded && <TilesLoading label="Loading research posts" />}
      {loaded && shown.length === 0 && (posts.length
        ? <EmptyState icon="search" tone="soft" title="Nothing matches those filters" text="Try another type or area." action={{ label: "Clear filters", onClick: () => { setKind(""); setTopic(""); setMineOnly(false); } }} />
        : <EmptyState icon="bulb" title="No research posts yet" text="Looking for participants, a co-author or a supervisor? Post a call and the community can reply."
            action={{ label: "Post a research call", icon: "plus", onClick: () => { setComposing(true); setErr(""); window.scrollTo({ top: 0, behavior: "smooth" }); } }} />)}
      {shown.map((p, i) => {
        const own = p.author === me!.id;
        const k = RESEARCH_KINDS[p.kind];
        const past = p.deadline && p.deadline < today;
        const long = p.body.length > 280 && !expanded[p.id];
        return (
          <article key={p.id} className={`card rise space-y-2.5 ${p.open ? "" : "opacity-70"}`} style={{ "--i": i } as React.CSSProperties}>
            <div className="flex items-start gap-2">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${k.tone}`}>{k.label}</span>
                <span className="tag !py-0.5 !text-xs">{p.topic}</span>
                {!p.open && <span className="rounded-full bg-soft px-2.5 py-1 text-xs font-bold text-ink2">Closed</span>}
              </div>
              <div className="relative">
                <button className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-soft hover:text-ink" aria-label="More options" onClick={() => setMenu(menu === p.id ? "" : p.id)}><Icon name="more" size={20} /></button>
                {menu === p.id && (
                  <div className="menu w-44">
                    {own ? (
                      <>
                        <button onClick={async () => { setMenu(""); const { error } = await sb().from("research_posts").update({ open: !p.open }).eq("id", p.id); if (error) toast.error(friendlyError(error, "update the post")); else toast.ok(p.open ? "Post closed" : "Post reopened"); load(); }}>{p.open ? "Close post" : "Reopen post"}</button>
                        <button className="text-danger" onClick={async () => { setMenu(""); if (confirm("Delete this research post?")) { const { error } = await sb().from("research_posts").delete().eq("id", p.id); if (error) toast.error(friendlyError(error, "delete the post")); else toast.ok("Post deleted"); load(); } }}>Delete</button>
                      </>
                    ) : (
                      <>
                        {me!.is_admin && <button className="text-danger" onClick={async () => { setMenu(""); if (confirm("Remove this post as admin?")) { await sb().from("research_posts").delete().eq("id", p.id); load(); } }}>Remove (admin)</button>}
                        <button className="text-danger" onClick={() => { setMenu(""); setReport({ user: p.author, text: `Research post "${p.title}": ` }); }}>Report</button>
                      </>
                    )}
                  </div>
                )}
              </div>
            </div>
            <h2 className="text-lg font-extrabold leading-snug">{p.title}</h2>
            <Link href={`/u/${p.a.username}`} className="flex items-center gap-2.5">
              <Avatar p={p.a} size={34} />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{displayName(p.a)}</div>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted"><Badge role={p.a.role} team={p.a.team_title} /> {timeAgo(p.created_at)}</div>
              </div>
            </Link>
            <p className="whitespace-pre-wrap text-ink2">{long ? p.body.slice(0, 260).trimEnd() + "… " : p.body}{long && <button className="font-semibold text-brandink" onClick={() => setExpanded({ ...expanded, [p.id]: true })}>more</button>}</p>
            <p className="text-sm text-muted">
              {[MODE_LABEL[p.mode], p.location, p.deadline && (past ? "Closing date passed" : `Closes ${new Date(p.deadline + "T00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}`)].filter(Boolean).join(" · ")}
            </p>
            {p.link && <a href={p.link} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex max-w-full items-center gap-1.5 text-sm font-semibold text-brandink underline underline-offset-2"><Icon name="link" size={16} /><span className="truncate">{p.link.replace(/^https?:\/\//, "")}</span></a>}
            {!own && p.open && <div className="flex pt-1">{reply(p)}</div>}
          </article>
        );
      })}

      {report && <ReportDialog userId={report.user} initialText={report.text} onClose={() => setReport(null)} />}
    </div>
  );
}
