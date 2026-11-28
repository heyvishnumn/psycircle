"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { usePresenceHeartbeat } from "@/lib/presence";
import { AuthGate, useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { sb } from "@/lib/supabase";

const NAV = [
  { href: "/feed", label: "Feed", icon: "M3 11l9-8 9 8v9a1 1 0 01-1 1h-5v-6H9v6H4a1 1 0 01-1-1z" },
  { href: "/network", label: "Network", icon: "M16 11a4 4 0 10-8 0 4 4 0 008 0zM3 21a9 9 0 0118 0" },
  { href: "/messages", label: "Messages", icon: "M4 5h16v11H8l-4 4z" },
  { href: "/rooms", label: "Rooms", icon: "M12 3a3 3 0 013 3v5a3 3 0 01-6 0V6a3 3 0 013-3zM5 11a7 7 0 0014 0M12 18v3" },
  { href: "/referrals", label: "Referrals", icon: "M4 12h12M12 6l6 6-6 6" },
];

function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { me } = useAuth();
  const [unread, setUnread] = useState(0);
  const [popup, setPopup] = useState<{ body: string; link: string } | null>(null);

  usePresenceHeartbeat(!!me);

  useEffect(() => {
    if (!me) return;
    const count = () =>
      sb().from("notifications").select("id", { count: "exact", head: true }).eq("user_id", me.id).eq("read", false)
        .then(({ count }: { count: number | null }) => setUnread(count || 0));
    count();
    const ch = sb().channel("notif-" + me.id)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${me.id}` }, (p: { eventType: string; new: { kind: string; body: string; link: string } }) => {
        count();
        if (p.eventType === "INSERT" && p.new.kind === "room") setPopup({ body: p.new.body, link: p.new.link });
      })
      .subscribe();
    const t = setInterval(count, 30000);
    return () => { sb().removeChannel(ch); clearInterval(t); };
  }, [me, path]);

  if (!me) return null;
  return (
    <div className="mx-auto min-h-screen max-w-5xl pb-20 md:pb-0">
      <header className="sticky top-0 z-20 flex items-center gap-3 border-b border-mist bg-cream/95 px-4 py-3 backdrop-blur">
        <Link href="/feed" className="font-serif text-xl font-semibold">Psy<span className="text-coral">Circle</span></Link>
        <nav className="ml-6 hidden gap-1 md:flex">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className={`rounded-full px-3 py-1.5 text-sm font-medium ${path.startsWith(n.href) ? "bg-ink text-cream" : "hover:bg-white"}`}>{n.label}</Link>
          ))}
          {me.is_admin && <Link href="/admin" className={`rounded-full px-3 py-1.5 text-sm font-medium ${path.startsWith("/admin") ? "bg-ink text-cream" : "hover:bg-white"}`}>Admin</Link>}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <Link href="/notifications" className="relative rounded-full p-2 hover:bg-white" aria-label="Notifications">
            <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" viewBox="0 0 24 24"><path d="M6 8a6 6 0 1112 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 004 0" /></svg>
            {unread > 0 && <span className="absolute right-0 top-0 grid h-5 min-w-5 place-items-center rounded-full bg-coral px-1 text-[10px] font-bold">{unread}</span>}
          </Link>
          <Link href={`/u/${me.username}`} aria-label="My profile"><Avatar p={me} size={34} /></Link>
          <Link href="/settings" className="hidden text-sm font-medium hover:underline md:block">Settings</Link>
        </div>
      </header>
      <main className="px-4 py-5">{children}</main>
      {popup && (
        <div className="fixed inset-x-4 top-20 z-50 mx-auto max-w-sm rounded-2xl bg-ink p-4 text-cream shadow-2xl">
          <div className="text-sm">🎙️ {popup.body}</div>
          <div className="mt-3 flex gap-2">
            <Link href={popup.link} onClick={() => setPopup(null)} className="btn-coral flex-1">Join now</Link>
            <button className="btn flex-1 border border-cream/30" onClick={() => setPopup(null)}>Not now</button>
          </div>
        </div>
      )}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-mist bg-white md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={`flex flex-col items-center gap-0.5 py-2 text-[11px] ${path.startsWith(n.href) ? "text-ink font-semibold" : "text-ink/50"}`}>
            <svg width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d={n.icon} /></svg>
            {n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate><Shell>{children}</Shell></AuthGate>;
}
