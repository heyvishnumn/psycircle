"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { usePresence, OnlineDot } from "@/lib/presence";
import { myConnections, other } from "@/lib/connections";
import { displayName, timeAgo, type Profile } from "@/lib/types";

type Conv = { id: string; is_group: boolean; title: string | null; last_message_at: string; conversation_members: { user_id: string; last_read_at: string; profiles: Profile }[]; messages: { body: string; created_at: string; sender: string }[] };

export default function Messages() {
  const { me } = useAuth();
  const router = useRouter();
  const [convs, setConvs] = useState<Conv[]>([]);
  const [creating, setCreating] = useState(false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    const load = async () => {
      const { data } = await sb().from("conversations")
        .select("id,is_group,title,last_message_at,conversation_members(user_id,last_read_at,profiles(*)),messages(body,created_at,sender)")
        .order("last_message_at", { ascending: false })
        .order("created_at", { referencedTable: "messages", ascending: false })
        .limit(1, { referencedTable: "messages" });
      setConvs((data || []) as Conv[]);
    };
    load();
    const ch = sb().channel("inbox").on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, load).subscribe();
    return () => { sb().removeChannel(ch); };
  }, []);

  useEffect(() => {
    if (creating) myConnections(me!.id).then((c) => setFriends(c.filter((x) => x.status === "accepted").map((x) => other(x, me!.id))));
  }, [creating, me]);

  const name = (c: Conv) => c.is_group ? c.title || "Group" : displayName(c.conversation_members.find((m) => m.user_id !== me!.id)?.profiles || { salutation: null, full_name: "Member" });
  const pic = (c: Conv) => c.conversation_members.find((m) => m.user_id !== me!.id)?.profiles;
  const seen = usePresence(convs.filter((c) => !c.is_group).map((c) => c.conversation_members.find((m) => m.user_id !== me!.id)?.user_id).filter((x): x is string => !!x));

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center"><h1 className="h1">Messages</h1><button className="btn-ghost ml-auto" onClick={() => setCreating(!creating)}>{creating ? "Cancel" : "New group"}</button></div>
      <p className="muted">You can message people you&apos;re connected with. Open a connection&apos;s profile to start a chat.</p>
      {creating && (
        <div className="card space-y-3">
          <input className="input" placeholder="Group name" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="max-h-64 overflow-y-auto">
            {friends.length === 0 && <p className="muted">Connect with people first to add them to a group.</p>}
            {friends.map((f) => (
              <label key={f.id} className="flex items-center gap-3 py-1.5">
                <input type="checkbox" checked={picked.includes(f.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, f.id] : picked.filter((x) => x !== f.id))} />
                <Avatar p={f} size={30} />{displayName(f)}
              </label>
            ))}
          </div>
          <p className="text-xs text-ink/50">Groups have 3 to 50 people, including you. Selected: {picked.length + 1}</p>
          <button className="btn-primary w-full" disabled={!title || picked.length < 2} onClick={async () => {
            const { data, error } = await sb().rpc("create_group_chat", { group_title: title, members: picked });
            if (error) setErr(error.message); else router.push(`/messages/${data}`);
          }}>Create group</button>
          {err && <p className="text-sm text-red-700">{err}</p>}
        </div>
      )}
      <div className="card divide-y divide-mist/70 overflow-hidden p-0">
        {convs.length === 0 && <p className="muted p-4">No conversations yet.</p>}
        {convs.map((c) => {
          const last = c.messages[0];
          const mine = c.conversation_members.find((m) => m.user_id === me!.id);
          const unread = last && mine && last.sender !== me!.id && last.created_at > mine.last_read_at;
          const p = pic(c);
          return (
            <Link key={c.id} href={`/messages/${c.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-cream">
              {c.is_group ? <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-accent to-brand2 font-bold text-white">{(c.title || "G")[0]}</div> : p ? <span className="relative shrink-0"><Avatar p={p} /><OnlineDot last={seen[p.id]} /></span> : null}
              <div className="min-w-0 flex-1">
                <div className={`truncate ${unread ? "font-bold" : "font-semibold"}`}>{name(c)}{c.is_group && <span className="ml-2 text-xs font-normal text-ink/50">{c.conversation_members.length} people</span>}</div>
                <div className={`truncate text-sm ${unread ? "text-ink" : "text-ink/50"}`}>{last ? last.body : "No messages yet"}</div>
              </div>
              {last && <span className="text-xs text-ink/40">{timeAgo(last.created_at)}</span>}
              {unread && <span className="h-2.5 w-2.5 rounded-full bg-brand" />}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
