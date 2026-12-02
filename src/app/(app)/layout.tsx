"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { usePresenceHeartbeat } from "@/lib/presence";
import { announceChange } from "@/lib/useLive";
import { AuthGate, useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { HuddleMark, Icon, Logo } from "@/components/Icon";
import { LibIcon } from "@/components/Library";
import { RightRail } from "@/components/RightRail";
import { DoodleWallpaper, SideDoodle } from "@/components/Doodles";
import { Toaster } from "@/components/Toaster";
import { RoomMiniBar, RoomSessionProvider } from "@/components/RoomSession";
import { sb } from "@/lib/supabase";
import { buzz, installHaptics } from "@/lib/haptics";
import { useEventReminders } from "@/lib/events";

const NAV = [
  { href: "/feed", label: "Home", short: "Home", icon: "home" },
  { href: "/network", label: "Network", short: "Network", icon: "users" },
  { href: "/rooms", label: "Rooms", short: "Rooms", icon: "mic" },
  { href: "/messages", label: "Messages", short: "Chats", icon: "chat" },
  { href: "/referrals", label: "Referrals", short: "Referrals", icon: "send" },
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
    // Tells senders their messages reached this device (the second tick). Fine if the database isn't updated yet.
    const delivered = () => sb().rpc("mark_chats_delivered").then(() => {}, () => {});
    delivered();
    count();
    const ch = sb().channel("dm-" + me.id)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, async (p: { new: { sender: string; body: string; conversation_id: string } }) => {
        const m = p.new;
        if (m.sender === me.id) return;
        delivered();
        if (window.location.pathname === `/messages/${m.conversation_id}` && document.visibilityState === "visible") return;
        count();
        const { data: who } = await sb().from("profiles").select("full_name,salutation,avatar_url").eq("id", m.sender).single();
        const name = who ? [who.salutation, who.full_name].filter(Boolean).join(" ") : "Someone";
        const link = `/messages/${m.conversation_id}`;
        setToast({ who: name, body: m.body, link, avatar: who?.avatar_url || null });
        if (document.visibilityState === "visible") buzz("tick");
        setTimeout(() => setToast((t) => (t && t.link === link ? null : t)), 7000);
        if (document.visibilityState !== "visible" && "Notification" in window && Notification.permission === "granted") {
          navigator.serviceWorker?.getRegistration().then((reg) => reg?.showNotification(`New message from ${name}`, { body: m.body.slice(0, 120), icon: "/icons/icon-192.png", tag: link, data: { link } }));
        }
      })
      .subscribe();
    const t = setInterval(() => { count(); delivered(); }, 30000);
    const onVis = () => { if (document.visibilityState === "visible") { count(); delivered(); } };
    document.addEventListener("visibilitychange", onVis);
    return () => { sb().removeChannel(ch); clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [me, path]);

  usePresenceHeartbeat(!!me);
  useEventReminders(!!me);
  // One listener gives every [data-haptic] button its vibration (Android) or pulse (iPhone).
  useEffect(() => installHaptics(), []);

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
  // Match whole path segments, so /feedback does not light up the /feed tab.
  const on = (h: string) => path === h || path.startsWith(h + "/");
  const count = (n: number) => (n > 99 ? "99+" : n);
  const pip = (n: number, cls = "") => n > 0 && <span className={`absolute grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-onaccent ${cls}`}>{count(n)}</span>;
  const side = (href: string, label: string, icon: React.ReactNode, badge = 0) => (
    <Link key={href} href={href} aria-label={label} className={`tap group flex min-h-12 items-center gap-3 rounded-full px-3.5 py-2.5 text-base transition ${on(href.split("?")[0]) ? "bg-brand font-bold text-onbrand" : "font-semibold text-muted hover:bg-surface hover:text-ink"}`}>
      <span className="relative">{icon}{pip(badge, "-right-2 -top-1.5")}</span>
      <span className="hidden lg:inline">{label}</span>
    </Link>
  );
  // The feedback form learns which page the tester was on.
  const feedbackHref = path.startsWith("/feedback") ? "/feedback" : `/feedback?from=${encodeURIComponent(path)}`;
  const tab = NAV.findIndex((n) => on(n.href));
  const full = path.startsWith("/rooms/") || path.startsWith("/messages/");
  const chat = path.startsWith("/messages/");

  return (
    <div className="mx-auto min-h-screen max-w-7xl md:grid md:grid-cols-[84px_1fr] lg:grid-cols-[250px_1fr] xl:grid-cols-[250px_1fr_320px]">
      {/* Faint doodles behind every page; the live room screen draws its own scene, so it skips them. */}
      {!(full && !chat) && <DoodleWallpaper />}
      {/* Desktop side menu */}
      <aside className="sticky top-0 hidden h-screen flex-col gap-1 border-r border-mist px-3 py-5 md:flex">
        <Link href="/feed" className="mb-5 px-2"><span className="lg:hidden"><Logo small /></span><span className="hidden lg:inline"><Logo /></span></Link>
        {NAV.map((n) => side(n.href, n.label, <Icon name={n.icon} filled={false} />, n.href === "/messages" ? chats : 0))}
        {side(path.startsWith("/research") ? "/research" : "/mentorship", "Mentors & research", <Icon name="cap" />)}
        {side("/jobs", "Jobs", <Icon name="briefcase" />)}
        {side("/library", "Library", <LibIcon name="book" size={22} />)}
        {side("/circles", "Circles", <Icon name="circle" />)}
        {side("/events", "Events", <Icon name="calendar" />)}
        {side("/notifications", "Notifications", <Icon name="bell" />, unread)}
        {side(`/u/${me.username}`, "Profile", <Avatar p={me} size={24} />)}
        {side("/saved", "Saved", <Icon name="bookmark" />)}
        {side("/settings", "Settings", <Icon name="settings" />)}
        {side(feedbackHref, "Report a problem", <Icon name="flag" />)}
        {me.is_admin && side("/admin", "Admin", <Icon name="shield" />)}
        <Link href="/feed?compose=1" onClick={(e) => { if (path === "/feed") { e.preventDefault(); window.dispatchEvent(new Event("psy:compose")); } }} className="btn-dark mt-4 py-3"><Icon name="plus" size={20} /><span className="hidden lg:inline">New post</span></Link>
        {/* Doodle in the space under the menu; it only shows when the screen is tall enough to have that space. */}
        <div className="doodle-slot mt-2 hidden min-h-0 flex-1 items-end justify-center px-2 lg:flex"><SideDoodle /></div>
      </aside>

      <div className="min-w-0">
        {/* Phone top bar */}
        <header className="sticky top-0 z-20 flex items-center gap-2 bg-cream/90 px-4 py-2 backdrop-blur-xl md:hidden" style={{ paddingTop: "calc(0.5rem + env(safe-area-inset-top))" }}>
          <Link href="/feed" aria-label="Home"><span className="hidden min-[420px]:inline"><Logo small /></span><span className="grid h-8 w-8 place-items-center rounded-xl bg-brand text-onbrand min-[420px]:hidden"><HuddleMark size={20} /></span></Link>
          <div className="ml-auto flex items-center gap-1.5 min-[400px]:gap-2">
            <Link href="/mentorship" data-haptic="tick" className={`tap grid h-11 w-11 place-items-center rounded-2xl ${on("/mentorship") || on("/research") || on("/jobs") ? "bg-brand text-onbrand" : "bg-surface text-ink"}`} aria-label="Mentors, research and jobs"><Icon name="cap" /></Link>
            <Link href="/library" data-haptic="tick" className={`tap grid h-11 w-11 place-items-center rounded-2xl ${on("/library") ? "bg-brand text-onbrand" : "bg-surface text-ink"}`} aria-label="Library"><LibIcon name="book" size={22} /></Link>
            <Link href="/events" data-haptic="tick" className={`tap grid h-11 w-11 place-items-center rounded-2xl ${on("/events") ? "bg-brand text-onbrand" : "bg-surface text-ink"}`} aria-label="Events">
              <Icon name="calendar" />
            </Link>
            <Link href="/notifications" data-haptic="tick" className="tap relative grid h-11 w-11 place-items-center rounded-2xl bg-surface text-ink" aria-label="Notifications">
              <Icon name="bell" />
              {pip(unread, "-right-1 -top-1")}
            </Link>
            <Link href={`/u/${me.username}`} aria-label="My profile" className="tap rounded-full"><Avatar p={me} size={40} /></Link>
          </div>
        </header>
        <main className={`mx-auto w-full px-4 py-3 sm:px-5 md:py-5 md:pb-8 ${chat ? "pb-0" : "pb-[calc(7rem+env(safe-area-inset-bottom))]"} ${full ? "max-w-3xl" : "max-w-2xl"}`}>{children}</main>
      </div>

      <RightRail />

      {popup && (
        <div role="alertdialog" className="slidein fixed inset-x-4 top-20 z-50 mx-auto max-w-sm overflow-hidden rounded-[26px] border-[1.5px] border-mist bg-surface p-4 shadow-pop">
          <span className="aura" aria-hidden />
          <div className="relative flex items-center gap-2 text-sm font-semibold"><span className="eq text-accentink" aria-hidden><i /><i /><i /><i /></span> {popup.body}</div>
          <div className="relative mt-3 flex gap-2">
            <Link href={popup.link} data-haptic="join" onClick={() => setPopup(null)} className="btn-primary flex-1">{popup.link?.startsWith("/rooms/upcoming/") ? "Open" : "Join now"}</Link>
            <button className="btn-ghost flex-1" onClick={() => setPopup(null)}>Not now</button>
          </div>
        </div>
      )}

      {toast && (
        <Link href={toast.link} onClick={() => setToast(null)} style={{ top: "calc(0.75rem + env(safe-area-inset-top))" }} className="slidein fixed inset-x-3 z-50 mx-auto flex max-w-sm items-center gap-3 rounded-[26px] border-[1.5px] border-mist bg-surface p-3 shadow-pop md:left-auto md:right-6 md:top-6 md:mx-0">
          <Avatar p={{ full_name: toast.who.replace(/^(Dr\.|Mr\.|Ms\.|Mx\.|Prof\.) /, ""), avatar_url: toast.avatar }} size={42} />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold">{toast.who}</div>
            <div className="truncate text-sm text-muted">{toast.body}</div>
          </div>
          <span className="rounded-full bg-brand px-3.5 py-1.5 text-sm font-bold text-onbrand">Reply</span>
        </Link>
      )}

      <RoomMiniBar />
      <Toaster />

      {/* Phone tab bar: a floating white pill, with a lime highlight that slides to the open tab */}
      <nav aria-label="Main" className="fixed inset-x-3 z-20 mx-auto h-16 max-w-md rounded-full border-[1.5px] border-mist bg-nav p-1.5 shadow-pop md:hidden" style={{ bottom: "calc(0.625rem + env(safe-area-inset-bottom))" }}>
        <div className="relative grid h-full grid-cols-5">
          <span aria-hidden className={`absolute inset-y-0 left-0 w-1/5 rounded-full bg-brand transition-[transform,opacity] duration-500 [transition-timing-function:cubic-bezier(.3,1.4,.5,1)] ${tab < 0 ? "opacity-0" : ""}`} style={{ transform: `translateX(${Math.max(tab, 0) * 100}%)` }} />
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} aria-label={n.label} aria-current={on(n.href) ? "page" : undefined} data-haptic="tick"
              className={`tap relative flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-full text-[11px] font-bold leading-none transition-colors ${on(n.href) ? "text-ink" : "text-muted"}`}>
              <Icon name={n.icon} size={21} />
              <span className="max-w-full truncate px-0.5">{n.short}</span>
              {n.href === "/messages" && pip(chats, "right-1 top-0")}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AuthGate><RoomSessionProvider><Shell>{children}</Shell></RoomSessionProvider></AuthGate>;
}
