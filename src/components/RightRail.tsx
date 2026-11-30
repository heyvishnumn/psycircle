"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { useAuth } from "./Auth";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { Icon } from "./Icon";
import { myConnections, other } from "@/lib/connections";
import { displayName, type Profile } from "@/lib/types";

type Room = { id: string; title: string; host: Profile; room_participants: { user_id: string; last_seen: string }[] };

/** Desktop-only right column: live rooms, people you may know, invite. */
export function RightRail() {
  const { me } = useAuth();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [people, setPeople] = useState<Profile[]>([]);

  useEffect(() => {
    if (!me || typeof window === "undefined" || window.innerWidth < 1280) return;
    sb().from("rooms").select("id,title,host:profiles!rooms_host_fkey(*),room_participants(user_id,last_seen)").eq("live", true).eq("is_private", false).order("created_at", { ascending: false }).limit(3)
      .then(({ data }: { data: Room[] | null }) => setRooms(data || []));
    (async () => {
      const mine = new Set((await myConnections(me.id)).map((c) => other(c, me.id).id));
      const { data } = await sb().from("profiles").select("*").neq("id", me.id).eq("status", "active").order("created_at", { ascending: false }).limit(20);
      const list = ((data || []) as Profile[]).filter((p) => !mine.has(p.id));
      const near = list.filter((p) => p.city && me.city && p.city.toLowerCase() === me.city.toLowerCase());
      setPeople([...near, ...list.filter((p) => !near.includes(p))].slice(0, 4));
    })();
  }, [me]);

  if (!me) return null;
  return (
    <aside className="sticky top-0 hidden h-screen space-y-4 overflow-y-auto px-4 py-5 xl:block">
      <Link href="/network?tab=find" className="flex items-center gap-2 rounded-full border border-mist bg-white px-4 py-2.5 text-sm text-ink/45 shadow-card hover:border-brand/40">
        <Icon name="search" size={18} /> Search people
      </Link>
      <div className="card">
        <div className="mb-3 flex items-center justify-between"><h3 className="font-bold">Live now</h3><Link href="/rooms" className="text-xs font-semibold text-brand">See all</Link></div>
        {rooms.length === 0 && <p className="muted">No live rooms right now. <Link href="/rooms" className="font-semibold text-brand">Start one</Link></p>}
        <div className="space-y-2">
          {rooms.map((r) => (
            <Link key={r.id} href={`/rooms/${r.id}`} className="flex items-center gap-3 rounded-2xl p-2 hover:bg-soft">
              <span className="rounded-full bg-gradient-to-br from-accent to-brand2 p-[2px]"><span className="block rounded-full bg-white p-[2px]"><Avatar p={r.host} size={36} /></span></span>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{r.title}</div>
                <div className="flex items-center gap-1.5 text-xs text-ink/50"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-accent" />{r.room_participants.filter((p) => Date.now() - new Date(p.last_seen).getTime() < 180000).length} listening</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
      {people.length > 0 && (
        <div className="card">
          <h3 className="mb-3 font-bold">People you may know</h3>
          <div className="space-y-3">
            {people.map((p) => (
              <Link key={p.id} href={`/u/${p.username}`} className="flex items-center gap-3">
                <Avatar p={p} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{displayName(p)}</div>
                  <Badge role={p.role} />
                </div>
                <span className="rounded-full bg-soft px-3 py-1 text-xs font-bold text-brand">View</span>
              </Link>
            ))}
          </div>
        </div>
      )}
      <Link href="/network?tab=invite" className="block overflow-hidden rounded-3xl bg-gradient-to-br from-brand to-brand2 p-4 text-white shadow-card">
        <div className="font-bold">Invite your Psy friends</div>
        <p className="mt-1 text-sm text-white/80">Know someone who studies, practises or researches psychology? Share your personal link and bring them in.</p>
        <span className="mt-3 inline-block rounded-full bg-white px-3 py-1.5 text-xs font-bold text-brand">Get my link</span>
      </Link>
      <p className="px-2 text-xs text-ink/40"><Link href="/privacy" className="hover:underline">Privacy</Link> · <Link href="/terms" className="hover:underline">Terms</Link> · PsyHuddle pilot</p>
    </aside>
  );
}
