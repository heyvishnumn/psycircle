"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { usePresenceHeartbeat } from "@/lib/presence";
import { announceChange } from "@/lib/useLive";
import { AuthGate, useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { Icon, Logo } from "@/components/Icon";
import { RightRail } from "@/components/RightRail";
import { RoomMiniBar, RoomSessionProvider } from "@/components/RoomSession";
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
  const [chats, setChats] = useState(0);
  const [toast, setToast] = useState<{ who: string; body: string; link: string; avatar: string | null } | null>(null);

  // Unread chats badge + a pop-up when a new message arrives.
  useEffect(() => {
    if (!me) return;
    const count = () => sb().rpc("unread_chats").then(({ data, error }: { data: number | null; error: unknown }) => { if (!error) setChats(data || 0); });
    count();
    const ch = sb().channel("dm-" + me.id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, async (p: { new: { sender: string; body: string; conversation_id: string } }) => {
        const m = p.new;
        if (m.sender === me.id) return;
        if (window.location.pathname === `/messages/${m.conversation_id}` && document.visibilityState === "visible") return;
        count();
        const { data: who } = await sb().from("profiles").select("full_name,salutation,avatar_url").eq("id", m.sender).single();
        const name = who ? [who.salutation, who.full_name].filter(Boolean).join(" ") : "Someone";
        const link = `/messages/${m.conversation_id}`;
        setToast({ who: name, body: m.body, link, avatar: who?.avatar_url || null });
        setTimeout(() => setToast((t) => (t && t.link === link ? null : t)), 7000);
        if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted") {
          navigator.serviceWorker?.getRegistration().then((reg) => reg?.showNotification(`New message from ${name}`, { body: m.body.slice(0, 120), icon: "/icons/icon-192.png", tag: link, data: { link } }));
        }
      })
      .subscribe();
    const t = setInterval(count, 30000);
    const onVis = () => { if (document.visibilityState === "visible") count(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { sb().removeChannel(ch); clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [me, path]);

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
        announceChange();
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
        {NAV.map((n) => side(n.href, n.label, <Icon name={n.icon} filled={false} />, n.href === "/messages" ? chats : 0))}
        {side("/notifications", "Notifications", <Icon name="bell" />, unread)}
        {side(`/u/${me.username}`, "Profile", <Avatar p={me} size={24} />)}
        {side("/settings", "Settings", <Icon name="settings" />)}
        {me.is_admin && side("/admin", "Admin", <Icon name="shield" />)}
        <Link href="/feed?compose=1" onClick={(e) => { if (path === "/feed") { e.preventDefault(); window.dispatchEvent(new Event("psy:compose")); } }} className="btn-primary mt-4 py-3 text-[15px]"><Icon name="plus" size={20} /><span className="hidden lg:inline">New post</span></Link>
      </aside>

      <div className="min-w-0">
        {/* Phone top bar */}
        <header className="sticky top-0 z-20 flex items-center gap-2 border-b border-mist/70 bg-cream/85 px-4 py-2.5 backdrop-blur-xl md:hidden" style={{ paddingTop: "calc(0.625rem + env(safe-area-inset-top))" }}>
          <Link href="/feed"><Logo small /></Link>
          <div className="ml-auto flex items-center gap-1">
            <Link href="/notifications" className="relative rounded-full p-2 text-ink/80 hover:bg-white" aria-label="Notifications">
              <Icon name="bell" />
              {unread > 0 && <span className="absolute right-0.5 top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-onaccent">{unread > 99 ? "99+" : unread}</span>}
            </Link>
            <Link href={`/u/${me.username}`} aria-label="My profile" className="ml-1 rounded-full ring-2 ring-brand/30 ring-offset-2 ring-offset-cream"><Avatar p={me} size={30} /></Link>
          </div>
        </header>
        <main className={`mx-auto w-full px-3 py-4 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-5 md:pb-8 ${full ? "max-w-3xl" : "max-w-2xl"}`}>{children}</main>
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

      {toast && (
        <Link href={toast.link} onClick={() => setToast(null)} style={{ top: "calc(0.75rem + env(safe-area-inset-top))" }} className="fixed inset-x-3 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-3xl border border-mist bg-white/95 p-3 shadow-pop backdrop-blur md:left-auto md:right-6 md:top-6 md:mx-0">
          <Avatar p={{ full_name: toast.who.replace(/^(Dr\.|Mr\.|Ms\.|Mx\.|Prof\.) /, ""), avatar_url: toast.avatar }} size={42} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">{toast.who}</div>
            <div className="truncate text-sm text-ink/60">{toast.body}</div>
          </div>
          <span className="rounded-full bg-soft px-3 py-1 text-xs font-bold text-brand">Reply</span>
        </Link>
      )}

      <RoomMiniBar />

      {/* Phone tab bar */}
      <nav className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-mist/70 bg-white/90 backdrop-blur-xl md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        {NAV.map((n) => (
          <Link key={n.href} href={n.href} className={`flex flex-col items-center gap-0.5 pb-2 pt-1.5 text-[10.5px] ${on(n.href) ? "font-bold text-brand" : "font-medium text-ink/50"}`}>
            <span className={`relative grid h-8 w-12 place-items-center rounded-full transition ${on(n.href) ? "bg-soft" : ""}`}><Icon name={n.icon} size={21} />{n.href === "/messages" && chats > 0 && <span className="absolute right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-onaccent">{chats > 99 ? "99+" : chats}</span>}</span>
            {n.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate><RoomSessionProvider><Shell>{children}</Shell></RoomSessionProvider></AuthGate>;
}
