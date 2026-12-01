import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

/** One-click unsubscribe used by Gmail's and Outlook's own "Unsubscribe" button (List-Unsubscribe-Post).
 *  Only POST changes anything, so link checkers that open the link can't unsubscribe someone by accident. */
export async function POST(req: Request) {
  const t = new URL(req.url).searchParams.get("t") || "";
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data } = await db.rpc("digest_set_by_token", { t, sub: false });
  return NextResponse.json({ ok: !!data });
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  return NextResponse.redirect(new URL(`/unsubscribe?t=${encodeURIComponent(u.searchParams.get("t") || "")}`, u.origin));
}
