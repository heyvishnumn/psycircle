import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendDigest, smtpReady, type DigestRow } from "@/lib/digest";

export const runtime = "nodejs";

/** "Email me a sample now" in Settings: sends the signed-in member this week's digest straight away. */
export async function POST(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!jwt) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });
  if (!smtpReady()) return NextResponse.json({ error: "Email sending isn't switched on yet (SMTP settings missing in Vercel)." }, { status: 503 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("my_digest_sample");
  if (error) return NextResponse.json({ error: error.message.includes("my_digest_sample") ? "The digest isn't set up yet (fix 027 not run)." : error.message }, { status: 400 });
  const row = ((data || []) as DigestRow[])[0];
  if (!row?.email) return NextResponse.json({ error: "We couldn't find your email address." }, { status: 400 });
  try {
    await sendDigest(row, process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin, { sample: true });
  } catch {
    return NextResponse.json({ error: "The email couldn't be sent just now. Please try again later." }, { status: 502 });
  }
  return NextResponse.json({ ok: true, email: row.email });
}
