import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

export const runtime = "nodejs";

/** Called by the database's minute timer (fix 019) with its secret key. Sends the room reminders it
 *  just created as phone alerts, each once. A wrong key simply gets nothing back. */
export async function POST(req: Request) {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return NextResponse.json({ sent: 0, note: "Push keys not set" });
  const { key } = await req.json().catch(() => ({ key: "" }));
  if (!key || typeof key !== "string") return NextResponse.json({ error: "Missing key" }, { status: 400 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("claim_reminder_pushes", { k: key });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  webpush.setVapidDetails("https://psyhuddle.vercel.app", pub, priv);
  const rows = (data || []) as { endpoint: string; p256dh: string; auth: string; title: string; body: string; link: string }[];
  let sent = 0;
  await Promise.all(rows.map(async (r) => {
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, JSON.stringify({ title: r.title, body: r.body, link: r.link }), { TTL: 900, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.rpc("drop_push_subscription", { ep: r.endpoint });
    }
  }));
  return NextResponse.json({ sent });
}
