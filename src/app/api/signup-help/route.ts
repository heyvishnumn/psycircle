import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { smtpReady } from "@/lib/digest";
import { sendSignupHelp, type NudgeRow } from "@/lib/signupHelp";
import { reportServerError } from "@/lib/serverErrors";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Called by the database's timer (fix 036) with its secret key. Sends the next few "finish your sign-up"
 *  help emails. Anyone whose email fails is put back so a later run tries again. */
export async function POST(req: Request) {
  if (!smtpReady()) return NextResponse.json({ sent: 0, note: "SMTP_USER / SMTP_PASS not set" });
  const { key } = await req.json().catch(() => ({ key: "" }));
  if (!key || typeof key !== "string") return NextResponse.json({ error: "Missing key" }, { status: 400 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("claim_signup_nudges", { k: key, lim: 10 });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const site = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  let sent = 0, failed = 0;
  for (const row of (data || []) as NudgeRow[]) {
    let ok = false;
    try { if (row.email && row.step) { await sendSignupHelp(row, site); ok = true; sent++; } } catch (e) { if (!failed) await reportServerError(e, "Sign-up help email failed", "/api/signup-help"); failed++; }
    await db.rpc("signup_nudge_done", { k: key, uid: row.user_id, ok });
  }
  return NextResponse.json({ sent, failed });
}
