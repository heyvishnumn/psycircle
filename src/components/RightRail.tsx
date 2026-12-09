"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { sb } from "@/lib/supabase";
import { useAuth } from "./Auth";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { SearchBox } from "./SearchBox";
import { RailDoodle } from "./Doodles";
import { myConnections, other } from "@/lib/connections";
import { displayName, type Profile } from "@/lib/types";

type Room = { id: string; title: string; host: Profile; room_participants: { user_id: string; last_seen: string }[] };

/** Desktop-only right column: live rooms, people you may know, invite. */
export function RightRail() {
  const { me } = useAuth();
  const path = usePathname();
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
    <aside className="sticky top-0 hidden h-screen space-y-4 overflow-y-auto px-4 py-5 xl:flex xl:flex-col">
      {/* The search page has its own box, so this one steps aside there. */}
      {!path.startsWith("/search") && <SearchBox meId={me.id} />}
      <div className="card">
        <h3 className="sec mb-3">Live now <Link href="/rooms">See all</Link></h3>
        {rooms.length === 0 && <p className="muted">No live rooms right now. <Link href="/rooms" className="font-semibold text-brandink">Start one</Link></p>}
        <div className="space-y-2">
          {rooms.map((r) => (
            <Link key={r.id} href={`/rooms/${r.id}`} className="relative flex items-center gap-3 overflow-hidden rounded-2xl bg-gradient-to-br from-c1 to-soft p-3 transition hover:brightness-110">
              <Avatar p={r.host} size={36} />
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold">{r.title}</div>
                <div className="flex items-center gap-1.5 text-xs text-brandink"><span className="eq scale-75" aria-hidden><i /><i /><i /><i /></span>{r.room_participants.filter((p) => Date.now() - new Date(p.last_seen).getTime() < 180000).length} listening</div>
              </div>
            </Link>
          ))}
        </div>
      </div>
      {people.length > 0 && (
        <div className="card">
          <h3 className="sec mb-3">People you may know</h3>
          <div className="space-y-3">
            {people.map((p) => (
              <Link key={p.id} href={`/u/${p.username}`} className="flex items-center gap-3">
                <Avatar p={p} size={40} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold">{displayName(p)}</div>
                  <Badge role={p.role} team={p.team_title} />
                </div>
                <span className="rounded-xl bg-soft px-3 py-1.5 text-xs font-bold">View</span>
              </Link>
            ))}
          </div>
        </div>
      )}
      <Link href="/network?tab=invite" className="relative block overflow-hidden rounded-3xl bg-gradient-to-br from-c2 to-surface p-4">
        <span className="aura peach" aria-hidden /><div className="relative font-bold">Invite your Psy circle</div>
        <p className="relative mt-1 text-sm text-ink2">Know someone who studies, practises or researches psychology? Share your personal link and bring them in.</p>
        <span className="relative mt-3 inline-block rounded-xl bg-accent px-3 py-1.5 text-xs font-bold text-onaccent">Get my link</span>
      </Link>
      <p className="px-2 text-xs text-muted"><Link href="/privacy" className="hover:underline">Privacy</Link> · <Link href="/terms" className="hover:underline">Terms</Link> · <Link href="/guidelines" className="hover:underline">Guidelines</Link> · <Link href="/child-safety" className="hover:underline">Child safety</Link> · PsyHuddle</p>
      {/* Doodle in the leftover space at the bottom; hidden when the column is already full. */}
      <div className="doodle-slot flex min-h-0 flex-1 items-end justify-center"><RailDoodle /></div>
    </aside>
  );
}
