// Server-only: the "Something broke on PsyHuddle" email to admins (fix 041). Sent through the same Gmail
// account as the sign-up codes (SMTP_USER / SMTP_PASS in Vercel).
import { C, FONT, esc, mailer } from "./digest";

export type AlertError = { id: string; source: "browser" | "server"; message: string; stack: string | null; count: number;
  first_seen: string; last_seen: string; path: string | null; browser: string | null; release: string | null; returned: boolean };

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).replace(/\s?(am|pm)$/i, (m) => m.toUpperCase()) + " IST";
export const WHERE: Record<string, string> = { browser: "In the app (phone or computer)", server: "On the server" };

export function buildErrorAlert(errors: AlertError[], site: string) {
  const link = site.replace(/\/$/, "") + "/admin?tab=errors";
  const n = errors.length;
  const first = errors[0];
  const subject = n === 1
    ? `${first.returned ? "Error is back" : "New error"} on PsyHuddle: ${first.message.slice(0, 70)}`
    : `${n} new errors on PsyHuddle`;
  const cards = errors.map((e) => `
    <div style="border:1px solid ${C.line};border-radius:14px;padding:14px 16px;margin:10px 0;background:${C.card};">
      <div style="font:700 12px/1.3 ${FONT};letter-spacing:.05em;text-transform:uppercase;color:${e.returned ? C.coral : C.green};">${e.returned ? "Came back after being marked fixed" : "New"} · ${esc(WHERE[e.source])}</div>
      <div style="font:700 16px/1.4 ${FONT};color:${C.ink};margin-top:6px;word-break:break-word;">${esc(e.message)}</div>
      <div style="font:400 13px/1.6 ${FONT};color:${C.muted};margin-top:6px;">
        Happened ${e.count} time${e.count === 1 ? "" : "s"} · first ${esc(when(e.first_seen))}${e.count > 1 ? ` · last ${esc(when(e.last_seen))}` : ""}<br>
        ${e.path ? `Page: ${esc(e.path)}<br>` : ""}${e.browser ? `Device: ${esc(e.browser)}<br>` : ""}${e.release ? `App version: ${esc(e.release)}` : ""}
      </div>
      ${e.stack ? `<pre style="margin:10px 0 0 0;padding:10px;background:${C.soft};border-radius:10px;font:12px/1.45 ui-monospace,Menlo,Consolas,monospace;color:${C.ink};white-space:pre-wrap;word-break:break-all;">${esc(e.stack.split("\n").slice(0, 6).join("\n"))}</pre>` : ""}
    </div>`).join("");
  const html = `<!doctype html><html><body style="margin:0;background:${C.bg};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};"><tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
    <tr><td style="font:800 22px/1.3 ${FONT};color:${C.ink};padding:0 4px 4px 4px;">${n === 1 ? "Something broke on PsyHuddle" : `${n} things broke on PsyHuddle`}</td></tr>
    <tr><td style="font:400 15px/1.5 ${FONT};color:${C.muted};padding:0 4px 8px 4px;">You're getting this because you're a PsyHuddle admin. Personal details are blanked out.</td></tr>
    <tr><td>${cards}</td></tr>
    <tr><td style="padding:14px 4px;"><a href="${esc(link)}" style="display:inline-block;background:${C.green};color:#fff;font:700 15px/1 ${FONT};text-decoration:none;border-radius:999px;padding:13px 20px;">Open Admin &gt; Errors</a></td></tr>
    <tr><td style="font:400 13px/1.5 ${FONT};color:${C.muted};padding:4px;">You get one email when a new kind of error appears, or when one you marked fixed comes back, never more than once an hour for the same error. Press "Mute" on an error in Admin &gt; Errors to stop emails about it.</td></tr>
  </table></td></tr></table></body></html>`;
  const text = [
    n === 1 ? "Something broke on PsyHuddle" : `${n} things broke on PsyHuddle`, "",
    ...errors.flatMap((e) => [
      `${e.returned ? "CAME BACK" : "NEW"} · ${WHERE[e.source]}`, e.message,
      `Happened ${e.count} time(s), first ${when(e.first_seen)}${e.path ? ` · page ${e.path}` : ""}${e.browser ? ` · ${e.browser}` : ""}`, "",
    ]),
    `Open Admin > Errors: ${link}`,
  ].join("\n");
  return { subject, html, text };
}

export async function sendErrorAlert(errors: AlertError[], to: string[], site: string) {
  const d = buildErrorAlert(errors, site);
  await mailer().sendMail({ from: process.env.SMTP_FROM || `PsyHuddle alerts <${process.env.SMTP_USER}>`, to: to.join(", "), subject: d.subject, html: d.html, text: d.text });
}
