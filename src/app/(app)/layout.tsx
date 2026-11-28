"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { usePresenceHeartbeat } from "@/lib/presence";
import { AuthGate, useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon, Logo } from "@/components/Icon";
import { RightRail } from "@/components/RightRail";
import { sb } from "@/lib/supabase";

const NAV = [
  { href: "/feed", label: "Home", icon: "home" },
  { href: "/network", label: "Network", icon: "users" },
  { href: "/rooms", label: "Rooms", icon: "mic" },
  { href: "/messages", label: "Messages", icon: "chat" },
  { href: "/referrals", label: "Referrals", icon: "send" },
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
  const on = (h: string) => path.startsWith(h);
  const side = (href: string, label: string, icon: React.ReactNode, badge = 0) => (
    <Link key={href} href={href} className={`group flex items-center gap-3 rounded-2xl px-3 py-2.5 text-[15px] transition ${on(href) ? "bg-soft font-bold text-brand" : "font-medium text-ink/75 hover:bg-white hover:text-ink"}`}>
      <span className="relative">{icon}{badge > 0 && <span className="absolute -right-2 -top-1.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-onaccent">{badge > 99 ? "99+" : badge}</span>}</span>
      <span className="hidden lg:inline">{label}</span>
    </Link>
  );
  const full = path.startsWith("/rooms/") || path.startsWith("/messages/");

  return (
    <div className="mx-auto min-h-screen max-w-7xl md:grid md:grid-cols-[84px_1fr] lg:grid-cols-[250px_1fr] xl:grid-cols-[250px_1fr_320px]">
      {/* Desktop side menu */}
      <aside className="sticky top-0 hidden h-screen flex-col gap-1 border-r border-mist/70 px-3 py-5 md:flex">
        <Link href="/feed" className="mb-5 px-2"><span className="lg:hidden"><Logo small /></span><span className="hidden lg:inline"><Logo /></span></Link>
        {NAV.map((n) => side(n.href, n.label, <Icon name={n.icon} filled={false} />))}
        {side("/notifications", "Notifications", <Icon name="bell" />, unread)}
        {side(`/u/${me.username}`, "Profile", <Avatar p={me} size={24} />)}
        {side("/settings", "Settings", <Icon name="settings" />)}
        {me.is_admin && side("/admin", "Admin", <Icon name="shield" />)}
        <Link href="/feed#compose" className="btn-primary mt-4 py-3 text-[15px]"><Icon name="plus" size={20} /><span className="hidden lg:inline">New post</span></Link>
      </aside>

      <div className="min-w-0">
        {/* Phone top bar */}
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-mist/70 bg-cream/85 px-4 py-2.5 backdrop-blur-xl md:hidden">
          <Link href="/feed"><Logo small /></Link>
          <div className="ml-auto flex items-center gap-1">
            <Link href="/notifications" className="relative rounded-full p-2 text-ink/80 hover:bg-white" aria-label="Notifications">
              <Icon name="bell" />
              {unread > 0 && <span className="absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-onaccent">{unread > 99 ? "99+" : unread}</span>}
            </Link>
            <Link href={`/u/${me.username}`} aria-label="My profile" className="ml-1 rounded-full ring-2 ring-brand/30 ring-offset-2 ring-offset-cream"><Avatar p={me} size={30} /></Link>
          </div>
        </header>
        <main className={`mx-auto w-full px-3 py-4 pb-24 sm:px-5 md:pb-8 ${full ? "max-w-3xl" : "max-w-2xl"}`}>{children}</main>
      </div>

      <RightRail />

      {popup && (
        <div className="fixed inset-x-4 top-20 z-50 mx-auto max-w-sm rounded-3xl bg-gradient-to-br from-brand to-brand2 p-4 text-white shadow-pop">
          <div className="flex items-center gap-2 text-sm font-semibold"><Icon name="mic" size={18} /> {popup.body}</div>
          <div className="mt-3 flex gap-2">
            <Link href={popup.link} onClick={() => setPopup(null)} className="btn flex-1 bg-white text-brand">Join now</Link>
            <button className="btn flex-1 border border-white/40 text-white" onClick={() => setPopup(null)}>Not now</button>
          </div>
        </div>
      )}

      {/* Phone tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-mist/70 bg-white/90 backdrop-blur-xl md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={`flex flex-col items-center gap-0.5 pb-2 pt-1.5 text-[10.5px] ${on(n.href) ? "font-bold text-brand" : "font-medium text-ink/50"}`}>
            <span className={`grid h-8 w-12 place-items-center rounded-full transition ${on(n.href) ? "bg-soft" : ""}`}><Icon name={n.icon} size={21} /></span>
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
