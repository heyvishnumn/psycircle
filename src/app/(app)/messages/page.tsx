"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { guidelinesError } from "@/lib/guidelines";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { usePresence, OnlineDot } from "@/lib/presence";
import { myConnections, other } from "@/lib/connections";
import { displayName, timeAgo, type Profile } from "@/lib/types";
import { Ticks, tickState, type Receipt } from "@/components/Ticks";

type Conv = { id: string; is_group: boolean; title: string | null; members_visible?: boolean; last_message_at: string; conversation_members: { user_id: string; last_read_at: string; profiles: Profile }[]; messages: { body: string; created_at: string; sender: string }[] };

export default function Messages() {
  const { me } = useAuth();
  const router = useRouter();
  const [convs, setConvs] = useState<Conv[]>([]);
  const [creating, setCreating] = useState(false);
  const [friends, setFriends] = useState<Profile[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [err, setErr] = useState("");
  const [receipts, setReceipts] = useState<Record<string, Receipt> | null>(null);

  useEffect(() => {
    const load = async () => {
      const { data } = await sb().from("conversations")
        .select("*,conversation_members(user_id,last_read_at,profiles(*)),messages(body,created_at,sender)")
        .order("last_message_at", { ascending: false })
        .order("created_at", { referencedTable: "messages", ascending: false })
        .limit(1, { referencedTable: "messages" });
      setConvs((data || []) as Conv[]);
      const { data: r, error } = await sb().rpc("my_chat_receipts");
      setReceipts(error ? null : Object.fromEntries(((r || []) as (Receipt & { conversation_id: string })[]).map((x) => [x.conversation_id, x])));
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
            if (error) setErr(guidelinesError(error) || error.message); else router.push(`/messages/${data}`);
          }}>Create group</button>
          {err && <p className="text-sm text-danger">{err}</p>}
        </div>
      )}
      <div className="-mx-4 sm:-mx-5 md:mx-0">
        {convs.length === 0 && <p className="muted p-4">No conversations yet.</p>}
        {convs.map((c, i) => {
          const last = c.messages[0];
          const mine = c.conversation_members.find((m) => m.user_id === me!.id);
          const unread = last && mine && last.sender !== me!.id && last.created_at > mine.last_read_at;
          const p = pic(c);
          return (
            <Link key={c.id} href={`/messages/${c.id}`} style={{ "--i": i } as React.CSSProperties} className="rise flex items-center gap-3 px-4 py-3 transition hover:bg-surface sm:px-5 md:rounded-2xl">
              {c.is_group ? <div className="grid h-[50px] w-[50px] shrink-0 place-items-center rounded-2xl bg-c2 text-lg font-bold text-ink">{(c.title || "G")[0]}</div> : p ? <span className="relative shrink-0"><Avatar p={p} size={50} /><OnlineDot last={seen[p.id]} size={13} /></span> : null}
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-2"><div className={`min-w-0 flex-1 truncate text-[15px] ${unread ? "font-bold" : "font-semibold"}`}>{name(c)}{c.is_group && (c.members_visible !== false || receipts?.[c.id]) && <span className="ml-2 text-xs font-normal text-ink/50">{receipts?.[c.id] ? receipts[c.id].others + 1 : c.conversation_members.length} people</span>}</div>{last && <span className="shrink-0 text-xs text-muted">{timeAgo(last.created_at)}</span>}</div>
                <div className="flex items-center gap-2">{last && last.sender === me!.id && <Ticks state={tickState(last.created_at, receipts ? receipts[c.id] || { delivered_upto: null, read_upto: null, others: 0 } : null)} group={c.is_group} tone="text-muted" />}<div className={`min-w-0 flex-1 truncate text-sm ${unread ? "text-ink" : "text-muted"}`}>{last ? last.body : "No messages yet"}</div>{unread && <span className="pop h-2.5 w-2.5 shrink-0 rounded-full bg-brand" aria-label="Unread" />}</div>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
