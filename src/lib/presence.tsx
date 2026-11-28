"use client";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";

const ONLINE_MS = 2 * 60 * 1000;

/** Tells the server "I'm here" every minute while the app is open and visible. */
export function usePresenceHeartbeat(active: boolean) {
  useEffect(() => {
    if (!active) return;
    const ping = () => { if (document.visibilityState === "visible") sb().rpc("touch_presence").then(() => {}); };
    ping();
    const t = setInterval(ping, 60000);
    document.addEventListener("visibilitychange", ping);
    window.addEventListener("focus", ping);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", ping); window.removeEventListener("focus", ping); };
  }, [active]);
}

/** Last-seen times for the given members (only connections who share their status are returned). */
export function usePresence(ids: string[]) {
  const key = [...new Set(ids)].sort().join(",");
  const [seen, setSeen] = useState<Record<string, string>>({});
  const [, tick] = useState(0);
  useEffect(() => {
    if (!key) { setSeen({}); return; }
    const load = () => sb().rpc("get_presence", { ids: key.split(",") }).then(({ data }: { data: { user_id: string; last_seen: string }[] | null }) => {
      setSeen(Object.fromEntries((data || []).map((r) => [r.user_id, r.last_seen])));
    });
    load();
    const t = setInterval(() => { load(); tick((n) => n + 1); }, 60000);
    return () => clearInterval(t);
  }, [key]);
  return seen;
}

export function isOnline(last?: string) { return !!last && Date.now() - new Date(last).getTime() < ONLINE_MS; }

export function lastSeenText(last?: string) {
  if (!last) return "";
  if (isOnline(last)) return "Online";
  const d = new Date(last), now = new Date();
  const mins = Math.round((now.getTime() - d.getTime()) / 60000);
  if (mins < 60) return `Last seen ${mins} min ago`;
  const time = d.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return `Last seen today at ${time}`;
  if (d.toDateString() === y.toDateString()) return `Last seen yesterday at ${time}`;
  return `Last seen ${d.toLocaleDateString("en-IN", { day: "numeric", month: "short" })}`;
}

export function OnlineDot({ last, size = 12 }: { last?: string; size?: number }) {
  if (!isOnline(last)) return null;
  return <span className="absolute bottom-0 right-0 rounded-full border-2 border-white bg-green-500" style={{ width: size, height: size }} aria-label="Online" />;
}
