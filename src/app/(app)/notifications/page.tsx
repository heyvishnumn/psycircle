"use client";
import { EmptyState, RowsLoading } from "@/components/Skeleton";
import Link from "next/link";
import { useEffect, useState, useCallback } from "react";
import { sb } from "@/lib/supabase";
import { useLive } from "@/lib/useLive";
import { useAuth } from "@/components/Auth";
import { timeAgo } from "@/lib/types";
import { Icon } from "@/components/Icon";

type N = { id: string; kind: string; body: string; link: string | null; read: boolean; created_at: string };
const ICON: Record<string, [string, string]> = { connection: ["users", "bg-ok text-onbrand"], referral: ["send", "bg-accent text-onaccent"], comment: ["comment", "bg-brand text-onbrand"], room: ["mic", "bg-brand text-onbrand"], room_plan: ["bell", "bg-c2 text-ink"], hold: ["shield", "bg-danger text-onbrand"], admin: ["shield", "bg-soft text-ink"], mentorship: ["cap", "bg-accent text-onaccent"], event: ["calendar", "bg-accent text-onaccent"], job: ["briefcase", "bg-brand text-onbrand"], like: ["heart", "bg-accent text-onaccent"], helpful: ["bulb", "bg-brand text-onbrand"], circle: ["circle", "bg-c2 text-ink"] };

export default function Notifications() {
  const { me } = useAuth();
  const [list, setList] = useState<N[] | null>(null);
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
      <div className="-mx-4 sm:-mx-5 md:mx-0">
        {list === null && <div className="mx-4 sm:mx-5 md:mx-0"><RowsLoading n={5} button={false} label="Loading notifications" /></div>}
        {list?.length === 0 && <EmptyState className="mx-4 sm:mx-5 md:mx-0" icon="bell" tone="soft" title="You're all caught up"
          text="Likes, comments, connection requests and room invites will show up here." action={{ label: "See what's new on Home", href: "/feed" }} />}
        {(list || []).map((n, i) => {
          const [ic, tone] = ICON[n.kind] || ["bell", "bg-soft text-ink"];
          return (
            <Link key={n.id} href={n.link || "#"} style={{ "--i": i } as React.CSSProperties} className={`rise flex items-start gap-3 px-4 py-3 transition hover:bg-surface sm:px-5 md:rounded-2xl ${n.read ? "" : "bg-brand/[0.07]"}`}>
              <span className={`grid h-11 w-11 shrink-0 place-items-center rounded-full ${tone}`}><Icon name={ic} size={20} /></span>
              <span className="min-w-0 flex-1 text-sm leading-snug text-ink2"><span className={n.read ? "" : "font-semibold text-ink"}>{n.body}</span><small className="mt-0.5 block text-xs text-muted">{timeAgo(n.created_at)}</small></span>
              <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand transition ${n.read ? "scale-0 opacity-0" : ""}`} />
            </Link>
          );
        })}
      </div>
      <p className="muted">Email notification settings are in <Link href="/settings" className="underline">Settings</Link>.</p>
    </div>
  );
}
