"use client";
import { sb } from "./supabase";

// Public half of the push key pair, set in Vercel. The private half is VAPID_PRIVATE_KEY (server only).
export const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

const toBytes = (b64: string) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};

export const pushSupported = () => typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

/** Asks permission and registers this device for push alerts. Returns a short status for the UI. */
export async function enablePush(userId: string): Promise<string> {
  if (!pushSupported()) {
    const ios = /iphone|ipad/i.test(navigator.userAgent);
    return ios ? "On iPhone, first add PsyHuddle to your Home Screen, then open it from there" : "Not supported on this browser";
  }
  if (!VAPID_PUBLIC_KEY) return "Push isn't set up yet (the admin needs to add the push keys)";
  const perm = await Notification.requestPermission();
  if (perm !== "granted") return "Blocked. Allow notifications for this site in your browser settings";
  const reg = await navigator.serviceWorker.register("/sw.js");
  await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toBytes(VAPID_PUBLIC_KEY) });
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const { error } = await sb().from("push_subscriptions").upsert({ endpoint: j.endpoint, user_id: userId, p256dh: j.keys.p256dh, auth: j.keys.auth });
  if (error) return "Couldn't save: " + error.message;
  return "On";
}

export async function pushStatus(): Promise<"on" | "off" | "blocked" | "unsupported"> {
  if (!pushSupported() || !VAPID_PUBLIC_KEY) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await sb().from("push_subscriptions").delete().eq("endpoint", sub.endpoint); await sub.unsubscribe(); }
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** Called after actions that may alert others; the server sends whatever pushes they produced. */
export function pushSoon() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(async () => {
    timer = null;
    const { data } = await sb().auth.getSession();
    const token = data.session?.access_token;
    if (token) fetch("/api/push", { method: "POST", headers: { Authorization: "Bearer " + token }, keepalive: true }).catch(() => {});
  }, 400);
}
