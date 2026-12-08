import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { smtpReady } from "@/lib/digest";
import { sendWelcome, type WelcomeRow } from "@/lib/welcomeEmail";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Admin > Waiting list > "Let in": emails each person who was just let in a one-time welcome (fix 043).
 *  The database only hands back people who are now in and haven't had the email, so repeats are safe. */
export async function POST(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!jwt) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });
  if (!smtpReady()) return NextResponse.json({ error: "Email sending isn't switched on (SMTP settings missing in Vercel)." }, { status: 503 });
  const { ids } = await req.json().catch(() => ({ ids: [] }));
  if (!Array.isArray(ids) || !ids.length || ids.some((x) => typeof x !== "string")) return NextResponse.json({ error: "Nobody to email" }, { status: 400 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("admin_claim_welcome_emails", { ids: ids.slice(0, 200) });
  if (error) return NextResponse.json({ error: error.message.includes("admin_claim_welcome_emails") ? "Run supabase/fixes/043-open-signups-welcome-emails.sql in Supabase first." : error.message }, { status: 400 });
  const site = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  let sent = 0, failed = 0;
  for (const row of (data || []) as WelcomeRow[]) {
    try { await sendWelcome(row, site); sent++; }
    catch { failed++; await db.rpc("admin_release_welcome_email", { uid: row.user_id }); }
  }
  return NextResponse.json({ ok: true, sent, failed });
}
