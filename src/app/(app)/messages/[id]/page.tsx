"use client";
import Link from "next/link";
import { use, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { usePresence, lastSeenText, OnlineDot } from "@/lib/presence";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Msg = { id: string; body: string; sender: string; created_at: string };

export default function Chat({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useAuth();
  const router = useRouter();
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [members, setMembers] = useState<Profile[]>([]);
  const [conv, setConv] = useState<{ is_group: boolean; title: string | null } | null>(null);
  const [text, setText] = useState("");
  const [err, setErr] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    (async () => {
      const { data: c } = await sb().from("conversations").select("is_group,title,conversation_members(profiles(*))").eq("id", id).single();
      if (!c) { router.replace("/messages"); return; }
      setConv(c);
      setMembers(c.conversation_members.map((m: { profiles: Profile }) => m.profiles));
      const { data } = await sb().from("messages").select("*").eq("conversation_id", id).order("created_at").limit(500);
      setMsgs(data || []);
      await sb().from("conversation_members").update({ last_read_at: new Date().toISOString() }).match({ conversation_id: id, user_id: me!.id });
    })();
    const ch = sb().channel("conv-" + id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `conversation_id=eq.${id}` }, (p: { new: Msg }) => {
        setMsgs((m) => (m.some((x) => x.id === p.new.id) ? m : [...m, p.new]));
        sb().from("conversation_members").update({ last_read_at: new Date().toISOString() }).match({ conversation_id: id, user_id: me!.id });
      }).subscribe();
    return () => { sb().removeChannel(ch); };
  }, [id, me, router]);

  // Fallback: pick up new messages every 5s in case live updates are delayed.
  useEffect(() => {
    const t = setInterval(async () => {
      const { data } = await sb().from("messages").select("*").eq("conversation_id", id).order("created_at").limit(500);
      if (data) setMsgs((m) => (data.length !== m.length ? data : m));
    }, 5000);
    return () => clearInterval(t);
  }, [id]);

  useEffect(() => { end.current?.scrollIntoView({ behavior: "smooth" }); }, [msgs.length]);

  const byId = (uid: string) => members.find((m) => m.id === uid);
  const others = members.filter((m) => m.id !== me!.id);
  const seen = usePresence(conv && !conv.is_group ? others.map((o) => o.id) : []);
  const title = conv?.is_group ? conv.title : others[0] ? displayName(others[0]) : "Chat";

  return (
    <div className="mx-auto flex h-[calc(100vh-150px)] max-w-2xl flex-col md:h-[calc(100vh-110px)]">
      <div className="flex items-center gap-3 border-b border-mist pb-3">
        <Link href="/messages" className="text-xl">←</Link>
        {!conv?.is_group && others[0] && <span className="relative"><Avatar p={others[0]} size={34} /><OnlineDot last={seen[others[0].id]} size={11} /></span>}
        <div>
          {!conv?.is_group && others[0] ? <Link href={`/u/${others[0].username}`} className="font-semibold hover:underline">{title}</Link> : <div className="font-semibold">{title}</div>}
          {!conv?.is_group && others[0] && seen[others[0].id] && <div className={`text-xs ${lastSeenText(seen[others[0].id]) === "Online" ? "text-green-700" : "text-ink/50"}`}>{lastSeenText(seen[others[0].id])}</div>}
          {conv?.is_group && <div className="text-xs text-ink/50">{members.map((m) => m.full_name.split(" ")[0]).join(", ")}</div>}
        </div>
        {conv?.is_group && <button className="ml-auto text-xs text-ink/50 underline" onClick={async () => {
          if (!confirm("Leave this group?")) return;
          await sb().from("conversation_members").delete().match({ conversation_id: id, user_id: me!.id }); router.replace("/messages");
        }}>Leave group</button>}
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto py-4">
        {msgs.length === 0 && <p className="muted text-center">Say hello 👋</p>}
        {msgs.map((m) => {
          const mine = m.sender === me!.id; const who = byId(m.sender);
          return (
            <div key={m.id} className={`flex gap-2 ${mine ? "justify-end" : ""}`}>
              {!mine && conv?.is_group && who && <Avatar p={who} size={26} />}
              <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${mine ? "bg-ink text-cream" : "bg-white"}`}>
                {!mine && conv?.is_group && <div className="text-xs font-semibold text-coral">{who?.full_name}</div>}
                <p className="whitespace-pre-wrap">{m.body}</p>
                <div className={`mt-0.5 text-[10px] ${mine ? "text-cream/50" : "text-ink/40"}`}>{timeAgo(m.created_at)}</div>
              </div>
            </div>
          );
        })}
        <div ref={end} />
      </div>
      {err && <p className="mb-2 text-sm text-red-700">{err}</p>}
      <form className="flex gap-2" onSubmit={async (e) => {
        e.preventDefault(); const b = text.trim(); if (!b) return;
        setText(""); setErr("");
        const { data, error } = await sb().from("messages").insert({ conversation_id: id, sender: me!.id, body: b }).select().single();
        if (error) { setErr("Couldn't send. You can only message current connections."); setText(b); }
        else setMsgs((m) => (m.some((x) => x.id === data.id) ? m : [...m, data]));
      }}>
        <input className="input" placeholder="Write a message…" value={text} onChange={(e) => setText(e.target.value)} />
        <button className="btn-primary">Send</button>
      </form>
    </div>
  );
}
