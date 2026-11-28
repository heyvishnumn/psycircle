"use client";
import Link from "next/link";
import { useEffect, useState, useCallback } from "react";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { timeAgo } from "@/lib/types";

type N = { id: string; kind: string; body: string; link: string | null; read: boolean; created_at: string };
const ICON: Record<string, string> = { connection: "🤝", referral: "📋", comment: "💬", room: "🎙️", hold: "⚠️", admin: "🛡️" };

export default function Notifications() {
  const { me } = useAuth();
  const [list, setList] = useState<N[]>([]);
  const load = useCallback(async () => {
    const { data } = await sb().from("notifications").select("*").eq("user_id", me!.id).order("created_at", { ascending: false }).limit(100);
    setList(data || []);
    if ((data || []).some((n: N) => !n.read)) await sb().from("notifications").update({ read: true }).eq("user_id", me!.id).eq("read", false);
  }, [me]);
  useEffect(() => { load(); }, [load]);
  useLive(load);
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <h1 className="h1">Notifications</h1>
      <div className="card divide-y divide-mist/70 overflow-hidden p-0">
        {list.length === 0 && <p className="muted p-4">You&apos;re all caught up.</p>}
        {list.map((n) => (
          <Link key={n.id} href={n.link || "#"} className={`flex items-center gap-3 px-4 py-3.5 hover:bg-cream ${n.read ? "" : "bg-soft/60"}`}>
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white text-xl shadow-sm">{ICON[n.kind] || "🔔"}</span>
            <span className={`flex-1 text-sm ${n.read ? "" : "font-semibold"}`}>{n.body}</span>
            {!n.read && <span className="h-2.5 w-2.5 rounded-full bg-brand" />}
            <span className="text-xs text-ink/40">{timeAgo(n.created_at)}</span>
          </Link>
        ))}
      </div>
      <p className="muted">Email notification settings are in <Link href="/settings" className="underline">Settings</Link>.</p>
    </div>
  );
}
