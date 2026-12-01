import { guidelinesError } from "./guidelines";

/**
 * One shared toast for the whole app: a short message near the bottom of the screen that confirms
 * a save ("Your mentor offer is live") or says what went wrong. Call it from anywhere:
 *
 *   toast.ok("Posted to the research board");
 *   toast.error("Couldn't save. Check your connection and try again.");
 *   toast("Link copied");
 *
 * The <Toaster /> in the app shell shows it. It stays on screen through page changes, so a page can
 * confirm and then navigate. Animations follow the member's motion setting and the device's
 * "reduce motion" setting (handled in globals.css).
 */
export type ToastKind = "ok" | "error" | "info";
export type ToastMsg = { id: number; kind: ToastKind; text: string; detail?: string };

const EVT = "psy:toast";
let seq = 0;

function show(text: string, kind: ToastKind = "info", detail?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ToastMsg>(EVT, { detail: { id: ++seq, kind, text, detail } }));
}

export const toast = Object.assign((text: string) => show(text, "info"), {
  ok: (text: string, detail?: string) => show(text, "ok", detail),
  error: (text: string, detail?: string) => show(text, "error", detail),
});

export function onToast(fn: (m: ToastMsg) => void) {
  const h = (e: Event) => fn((e as CustomEvent<ToastMsg>).detail);
  window.addEventListener(EVT, h);
  return () => window.removeEventListener(EVT, h);
}

/** Turn a database error into words a member can act on. */
export function friendlyError(e: { message?: string; code?: string } | null | undefined, what = "save that") {
  const g = guidelinesError(e); if (g) return g;
  // Poll rules from SQL 032 ("PH_POLL: This poll has closed") are already written for members.
  if (e?.message?.startsWith("PH_POLL:")) return e.message.slice(8).trim() + ".";
  const m = (e?.message || "").toLowerCase();
  if (m.includes("failed to fetch") || m.includes("network")) return `Couldn't ${what}. Check your internet connection and try again.`;
  if (e?.code === "42501" || m.includes("row-level security") || m.includes("permission")) return `Couldn't ${what}. Your account may be on hold, or you don't have access to this.`;
  return `Couldn't ${what}. Please try again.`;
}
