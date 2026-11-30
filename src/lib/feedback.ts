export const FEEDBACK_CATEGORIES = [
  ["problem", "Something is broken"],
  ["confusing", "Something is confusing"],
  ["idea", "An idea or request"],
  ["other", "Something else"],
] as const;
export type FeedbackCategory = (typeof FEEDBACK_CATEGORIES)[number][0];
export const FEEDBACK_LABEL: Record<string, string> = Object.fromEntries(FEEDBACK_CATEGORIES);

export type Feedback = {
  id: string; user_id: string; category: FeedbackCategory; message: string; screenshot_path: string | null;
  page: string | null; device: string | null; status: "new" | "seen" | "resolved"; created_at: string; updated_at: string | null;
};

/** A short, readable summary of the device, so testers don't have to describe it. No identifiers. */
export function deviceSummary() {
  if (typeof navigator === "undefined") return "";
  const ua = navigator.userAgent;
  const os = /iPhone|iPad|iPod/.test(ua) ? `iOS ${(ua.match(/OS (\d+)[._](\d+)/) || []).slice(1, 3).join(".")}`.trim()
    : /Android/.test(ua) ? `Android ${(ua.match(/Android ([\d.]+)/) || [])[1] || ""}`.trim()
    : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Other";
  const v = (re: RegExp) => { const m = ua.match(re); return m ? m.slice(1).find(Boolean) || "" : null; };
  let browser = "Other browser";
  for (const [name, re] of [["Edge", /Edg\/(\d+)/], ["Samsung Internet", /SamsungBrowser\/(\d+)/], ["Chrome", /CriOS\/(\d+)|Chrome\/(\d+)/],
    ["Firefox", /FxiOS\/(\d+)|Firefox\/(\d+)/], ["Safari", /Version\/(\d+).*Safari/]] as const) {
    const n = v(re); if (n !== null) { browser = `${name} ${n}`.trim(); break; }
  }
  const installed = window.matchMedia?.("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone;
  const parts = [os, browser, `screen ${window.innerWidth}×${window.innerHeight}`, installed ? "installed app" : "in browser", navigator.onLine ? "" : "offline"];
  return parts.filter(Boolean).join(" · ").slice(0, 500);
}
