// Server-only: the "You're in" welcome email for people let in from the waiting list (fix 043).
// Sent through the same Gmail account as the sign-up codes and the weekly digest (SMTP_USER / SMTP_PASS).
import { C, FONT, esc, firstName, mailer } from "./digest";
import { CONTACT_EMAIL } from "./contact";

export type WelcomeRow = { user_id: string; email: string; name: string | null };

export function buildWelcome(row: WelcomeRow, site: string) {
  const u = (p: string) => site.replace(/\/$/, "") + p;
  const hi = row.name ? firstName(row.name) : "there";
  const subject = "You're in: welcome to PsyHuddle";
  const tips = [
    "Follow a few topics so your feed shows what matters to you.",
    "Connect with people you know. You can message anyone you're connected with.",
    "Say hello in the introductions post, or drop into a live voice room.",
  ];
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">Your PsyHuddle account is ready. Sign in with the email and password you chose.</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};"><tr><td align="center" style="padding:20px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${C.card};border-radius:20px;overflow:hidden;">
  <tr><td style="background:${C.lime};padding:18px 24px;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="width:36px;height:36px;"><img src="${esc(u("/icons/icon-192.png"))}" width="36" height="36" alt="" style="display:block;border:0;border-radius:10px;"></td>
      <td style="padding-left:10px;font:800 20px/1 ${FONT};color:${C.ink};">PsyHuddle</td>
    </tr></table>
    <div style="font:700 22px/1.25 ${FONT};color:${C.ink};margin-top:14px;">You're in!</div>
  </td></tr>
  <tr><td style="padding:22px 24px 0 24px;font:400 16px/1.55 ${FONT};color:${C.ink};">Hi ${esc(hi)},<br><br>Thanks for waiting. PsyHuddle is now open to the whole psychology community, and your account is ready. Sign in with the email and password you chose when you signed up.</td></tr>
  <tr><td style="padding:22px 24px 6px 24px;font:700 13px/1.3 ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${C.green};">Three good first steps</td></tr>
  <tr><td style="padding:6px 24px 0 24px;"><ol style="margin:0;padding-left:20px;font:400 15px/1.55 ${FONT};color:${C.ink};">${tips.map((t) => `<li style="margin:0 0 8px 0;">${esc(t)}</li>`).join("")}</ol></td></tr>
  <tr><td style="padding:14px 24px 6px 24px;" align="center"><a href="${esc(u("/feed"))}" style="display:inline-block;background:${C.ink};color:#fff;text-decoration:none;font:700 15px/1 ${FONT};padding:14px 26px;border-radius:999px;">Open PsyHuddle</a>
    <div style="font:400 13px/1.5 ${FONT};color:${C.muted};margin-top:10px;">Sign in with: <b style="color:${C.ink};">${esc(row.email)}</b></div></td></tr>
  <tr><td style="padding:22px 24px 24px 24px;font:400 13px/1.55 ${FONT};color:${C.muted};">Tip: add PsyHuddle to your phone's home screen from the app's install prompt, so it opens like an app.<br><br>Remember: no case posting and nothing that could identify a client, anywhere on PsyHuddle.<br><br>You're getting this one-time email because you joined the PsyHuddle waiting list.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `Hi ${hi},

Thanks for waiting. PsyHuddle is now open to the whole psychology community, and your account is ready. Sign in with the email and password you chose (${row.email}).

Three good first steps:
1. ${tips[0]}
2. ${tips[1]}
3. ${tips[2]}

Open PsyHuddle: ${u("/feed")}

Remember: no case posting and nothing that could identify a client, anywhere on PsyHuddle.

You're getting this one-time email because you joined the PsyHuddle waiting list.`;
  return { subject, html, text };
}

export async function sendWelcome(row: WelcomeRow, site: string) {
  const d = buildWelcome(row, site);
  await mailer().sendMail({
    from: process.env.SMTP_FROM || `PsyHuddle <${process.env.SMTP_USER}>`,
    to: row.email, subject: d.subject, html: d.html, text: d.text,
    replyTo: process.env.SIGNUP_HELP_REPLY_TO || CONTACT_EMAIL,
  });
}
