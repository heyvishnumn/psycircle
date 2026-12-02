"use client";
// Sends crashes from phones and computers to the database (fix 041), where admins see them in Admin > Errors
// and get an email when a new kind appears. Never sends names, emails, message text or page details after "?".
import { RELEASE, scrubError, scrubStack } from "./errorScrub";
import { deviceSummary } from "./feedback";

const sentThisVisit = new Set<string>();
let sentCount = 0;

// Things that aren't our bugs: browser extensions, cross-site scripts that hide their details,
// a harmless layout warning, the phone losing signal, and someone leaving a page mid-load.
const IGNORE = [
  /^Script error\.?$/i,
  /ResizeObserver loop/i,
  /AbortError|The user aborted a request|signal is aborted/i,
  /Non-Error promise rejection captured/i,
  /^(TypeError: )?(Failed to fetch|Load failed|NetworkError when attempting to fetch resource\.?|cancelled|Network request failed)$/i,
];
const FROM_EXTENSION = /(chrome|moz|safari(-web)?)-extension:\/\//;

function browserLabel() {
  try { return deviceSummary().split(" · ").filter((p) => !p.startsWith("screen ")).join(" · ").slice(0, 80); } catch { return ""; }
}

export function errorText(e: unknown): { message: string; stack: string | null } {
  if (e instanceof Error) return { message: `${e.name && e.name !== "Error" ? e.name + ": " : ""}${e.message || "(no message)"}`, stack: e.stack || null };
  if (typeof e === "string") return { message: e, stack: null };
  if (e && typeof e === "object" && "message" in e) return { message: String((e as { message: unknown }).message), stack: null };
  try { return { message: `Non-error thrown: ${JSON.stringify(e)?.slice(0, 80)}`, stack: null }; } catch { return { message: "Non-error thrown", stack: null }; }
}

/** Records one error. Safe to call anywhere: it never throws and never shows anything to the member. */
export async function reportError(e: unknown, opts: { where?: string } = {}) {
  try {
    const { message: raw, stack } = errorText(e);
    if (IGNORE.some((r) => r.test(raw.trim()))) return;
    if (stack && FROM_EXTENSION.test(stack) && !stack.includes("/_next/")) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    const message = scrubError((opts.where ? `${opts.where}: ` : "") + raw);
    if (!message || sentThisVisit.has(message) || sentCount >= 15) return;
    sentThisVisit.add(message); sentCount++;
    const { sb } = await import("./supabase");
    await sb().rpc("log_app_error", {
      src: "browser", msg: message, stk: scrubStack(stack), pth: window.location.pathname,
      brw: browserLabel(), rel: RELEASE,
    });
  } catch { /* reporting must never cause a second crash */ }
}

/** Listens for crashes the app didn't catch. Call once when the page loads. */
export function installErrorReporter() {
  if (typeof window === "undefined" || (window as { __psyErrors?: boolean }).__psyErrors) return;
  (window as { __psyErrors?: boolean }).__psyErrors = true;
  window.addEventListener("error", (ev) => {
    if (ev.filename && FROM_EXTENSION.test(ev.filename)) return;
    reportError(ev.error ?? ev.message);
  });
  window.addEventListener("unhandledrejection", (ev) => reportError(ev.reason));
}
