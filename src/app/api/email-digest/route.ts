import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendDigest, smtpReady, type DigestRow } from "@/lib/digest";
import { reportServerError } from "@/lib/serverErrors";

export const runtime = "nodejs";
export const maxDuration = 60;

/** Called by the database's Monday timer (fix 027) with its secret key. Sends the next batch of weekly
 *  digests (up to 20). Anyone whose email fails is put back so the next run tries again. */
export async function POST(req: Request) {
  if (!smtpReady()) return NextResponse.json({ sent: 0, note: "SMTP_USER / SMTP_PASS not set" });
  const { key } = await req.json().catch(() => ({ key: "" }));
  if (!key || typeof key !== "string") return NextResponse.json({ error: "Missing key" }, { status: 400 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db.rpc("claim_email_digests", { k: key, lim: 20 });
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const site = process.env.NEXT_PUBLIC_SITE_URL || new URL(req.url).origin;
  let sent = 0, failed = 0;
  for (const row of (data || []) as (DigestRow & { user_id: string })[]) {
    try { await sendDigest(row, site); sent++; }
    catch (e) { if (!failed) await reportServerError(e, "Weekly digest email failed", "/api/email-digest"); failed++; await db.rpc("digest_send_failed", { k: key, uid: row.user_id }); }
  }
  return NextResponse.json({ sent, failed });
}
