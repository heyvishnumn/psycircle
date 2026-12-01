/**
 * Community guidelines: when they last changed, who still needs to agree, and how the word filter's
 * refusals read to a member.
 *
 * The database (SQL fix 030) refuses a post, comment, message or job that contains a blocked word with
 * the error "PH_GUIDELINES: word1, word2". guidelinesError() turns that into a friendly sentence.
 */

/** Bump this when the guidelines change in a way members must agree to again. */
export const GUIDELINES_UPDATED = "2026-12-01";

/**
 * True when a member who has finished sign-up hasn't agreed to the current guidelines yet.
 * Before SQL fix 030 runs, profiles have no guidelines_accepted_at column, so nobody is asked.
 */
export function needsGuidelines(p: { consent_at: string | null; guidelines_accepted_at?: string | null } | null) {
  if (!p || !p.consent_at || !("guidelines_accepted_at" in p)) return false;
  return !p.guidelines_accepted_at || p.guidelines_accepted_at < GUIDELINES_UPDATED;
}

/** Friendly text for a word-filter refusal, or null when the error is something else. */
export function guidelinesError(e: { message?: string } | null | undefined): string | null {
  const m = e?.message || "";
  if (!m.startsWith("PH_GUIDELINES")) return null;
  const words = m.replace(/^PH_GUIDELINES:\s*/, "").split(",").map((w) => w.trim().replace(/\*$/, "")).filter(Boolean);
  const list = words.length ? ` (${words.map((w) => `“${w}”`).join(", ")})` : "";
  return `This has language that goes against our Community guidelines${list}. Please rephrase it and try again.`;
}
