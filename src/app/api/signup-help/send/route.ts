import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { smtpReady } from "@/lib/digest";
import { sendSignupHelp, type NudgeRow } from "@/lib/signupHelp";

export const runtime = "nodejs";

/** Admin > Sign-ups > "Send help email": sends one person the help email straight away. */
export async function POST(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace("Bearer ", "");
  if (!jwt) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });
  if (!smtpReady()) return NextResponse.json({ error: "Email sending isn't switched on yet (SMTP settings missing in Vercel)." }, { status: 503 });
  const { uid } = await req.json().catch(() => ({ uid: "" }));
  if (!uid || typeof uid !== "string") return NextResponse.json({ error: "Missing person" }, { status: 400 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } }, auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("admin_claim_signup_nudge", { uid });
  if (error) return NextResponse.json({ error: error.message.includes("admin_claim_signup_nudge") ? "Run supabase/fixes/036-signup-help-emails.sql in Supabase first." : error.message }, { status: 400 });
  const row = ((data || []) as NudgeRow[])[0];
  if (!row?.email || !row.step) return NextResponse.json({ error: "We couldn't find their email address." }, { status: 400 });
  try {
    await sendSignupHelp(row, process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin);
  } catch {
    await db.rpc("signup_nudge_done", { k: "", uid, ok: false });
    return NextResponse.json({ error: "The email couldn't be sent just now. Please try again later." }, { status: 502 });
  }
  await db.rpc("signup_nudge_done", { k: "", uid, ok: true });
  return NextResponse.json({ ok: true, email: row.email });
}
