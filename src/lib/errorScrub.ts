// Shared by the phone/browser reporter and the server reporter (fix 041). Blanks out anything personal
// before an error leaves the device: the database cleans it again, so this is a second layer.
export function scrubError(t: unknown, max = 300) {
  return String(t ?? "")
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>")
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "<id>")
    .replace(/eyJ[A-Za-z0-9_-]+(\.[A-Za-z0-9_-]+)*/g, "<token>")
    .replace(/[A-Za-z0-9_-]{32,}/g, "<key>")
    .replace(/(^|[^\w.])\+?\d[\d -]{5,}\d(?!\w)/g, "$1<number>")
    .replace(/=\([^)]*\)/g, "=(…)")
    .replace(/"[^"\n]{16,}"/g, '"…"')
    .trim()
    .slice(0, max);
}

/** Keeps the first few lines of a stack, without anything after "?" in file links. */
export function scrubStack(stack: unknown) {
  if (!stack) return null;
  const lines = String(stack).split("\n").slice(0, 10).map((l) => l.replace(/\?[^\s):]*/g, "").trim()).filter(Boolean);
  return scrubError(lines.join("\n"), 2000) || null;
}

/** Version of the app that was running (Vercel sets this from the git commit). */
export const RELEASE = (process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA || "").slice(0, 7) || null;
