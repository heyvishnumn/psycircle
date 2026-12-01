"use client";
import { createBrowserClient } from "@supabase/ssr";

// Writes to these tables can alert other members, so after one succeeds we ask the server to send pushes.
const ALERTING = /\/rest\/v1\/(messages|connections|referrals|room_invites|rooms|comments|post_likes|post_helpful|notifications|mentor_requests|rpc\/(?:respond_referral|thank_referral|withdraw_referral))(\?|$)/;

let client: ReturnType<typeof createBrowserClient> | null = null;
export function sb() {
  if (!client) {
    client = createBrowserClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!,
      {
        global: {
          fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
            const res = await fetch(input, init);
            const method = (init?.method || "GET").toUpperCase();
            if (res.ok && (method === "POST" || method === "PATCH") && ALERTING.test(String(input instanceof Request ? input.url : input))) {
              import("./push").then((m) => m.pushSoon()).catch(() => {});
            }
            return res;
          },
        },
      }
    );
  }
  return client;
}
