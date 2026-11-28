import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import webpush from "web-push";

export const runtime = "nodejs";

const PUBLIC = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";

// Sends the push notifications that the signed-in member's recent actions produced (each only once).
export async function POST(req: Request) {
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!priv || !PUBLIC) return NextResponse.json({ sent: 0, note: "Push keys not set" });
  const auth = req.headers.get("authorization") || "";
  if (!auth.startsWith("Bearer ")) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    global: { headers: { Authorization: auth } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("claim_my_pushes");
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  webpush.setVapidDetails("https://psyhuddle.vercel.app", PUBLIC, priv);
  const rows = (data || []) as { endpoint: string; p256dh: string; auth: string; title: string; body: string; link: string }[];
  let sent = 0;
  await Promise.all(rows.map(async (r) => {
    try {
      await webpush.sendNotification({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }, JSON.stringify({ title: r.title === "PsyCircle" ? "PsyHuddle" : r.title, body: r.body, link: r.link }), { TTL: 86400, urgency: "high" });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) await db.rpc("drop_push_subscription", { ep: r.endpoint });
    }
  }));
  return NextResponse.json({ sent });
}
