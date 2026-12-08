import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { smtpReady } from "@/lib/digest";
import { CONTACT_EMAIL } from "@/lib/contact";
import { sendErrorAlert, type AlertError } from "@/lib/errorAlerts";

export const runtime = "nodejs";
export const maxDuration = 30;

/** Called by the database (fix 041) with its secret key when a new kind of error appears, or by its 15-minute
 *  timer. Emails admins about it. If the email fails, the errors are put back so the timer tries again. */
export async function POST(req: Request) {
  if (!smtpReady()) return NextResponse.json({ sent: 0, note: "SMTP_USER / SMTP_PASS not set" });
  const { key } = await req.json().catch(() => ({ key: "" }));
  if (!key || typeof key !== "string") return NextResponse.json({ error: "Missing key" }, { status: 400 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("claim_error_alerts", { k: key });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  const claim = data as { errors: AlertError[] | null; to: string[] } | null;
  if (!claim?.errors?.length) return NextResponse.json({ sent: 0 });

  const extra = (process.env.ERROR_ALERT_TO || "").split(",").map((s) => s.trim()).filter((s) => s.includes("@"));
  const to = [...new Set([...(claim.to || []), ...extra])];
  // SMTP_USER is not an address with some providers (ZeptoMail uses "emailapikey"), so fall back to the contact inbox.
  if (!to.length) to.push(CONTACT_EMAIL);
  try {
    await sendErrorAlert(claim.errors, to, process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin);
  } catch {
    await db.rpc("error_alerts_failed", { k: key, ids: claim.errors.map((e) => e.id) });
    return NextResponse.json({ sent: 0, failed: claim.errors.length }, { status: 502 });
  }
  return NextResponse.json({ sent: claim.errors.length, to: to.length });
}
