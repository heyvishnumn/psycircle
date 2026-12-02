// Server side of the crash alerts (fix 041): records an error in the database without needing a signed-in
// member. Never throws, and waits at most 3 seconds so it can't slow a page down.
import { RELEASE, scrubError, scrubStack } from "./errorScrub";

export async function reportServerError(err: unknown, where: string, path?: string) {
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !key) return;
    const e = err instanceof Error ? err : new Error(String(err));
    const res = await fetch(`${url}/rest/v1/rpc/log_app_error`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key, Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        src: "server", msg: scrubError(`${where}: ${e.name && e.name !== "Error" ? e.name + ": " : ""}${e.message}`),
        stk: scrubStack(e.stack), pth: path || null, brw: "Server", rel: RELEASE,
      }),
      signal: AbortSignal.timeout(3000),
      cache: "no-store",
    });
    await res.body?.cancel().catch(() => {});
  } catch { /* never let reporting break the request */ }
}
