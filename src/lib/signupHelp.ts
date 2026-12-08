// Server-only: the "need a hand finishing your sign-up?" email (fix 036). Sent through the same Gmail
// account as the sign-up codes and the weekly digest (SMTP_USER / SMTP_PASS in Vercel).
// Replies go to SIGNUP_HELP_REPLY_TO if set in Vercel, otherwise to CONTACT_EMAIL (info@psyhuddle.com).
import { C, FONT, esc, firstName, mailer } from "./digest";
import { CONTACT_EMAIL } from "./contact";
import { REASONS, STEPS, stepButton, stepLink, type SignupStep } from "./signupSteps";

export type NudgeRow = { user_id: string; email: string; name: string | null; step: SignupStep; token: string; sent_count: number; started_at: string };

const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", timeZone: "Asia/Kolkata" });

/** Subject, HTML and plain text for one person. sent_count is already counting this email (1 = first). */
export function buildSignupHelp(row: NudgeRow, site: string) {
  const u = (p: string) => site.replace(/\/$/, "") + p;
  const help = (extra = "") => u(`/signup-help?t=${encodeURIComponent(row.token)}${extra}`);
  const hi = row.name ? firstName(row.name) : "there";
  const followUp = row.sent_count > 1;
  const cur = STEPS.findIndex((s) => s.key === row.step);
  const step = STEPS[cur];
  const cta = u(stepLink(row.step));

  const subject = followUp
    ? "Still want to join PsyHuddle? A 3-minute guide"
    : row.step === "profile" ? "You're one step away from PsyHuddle" : "Need a hand finishing your PsyHuddle sign-up?";
  const intro = followUp
    ? `Just checking in once more. Your PsyHuddle sign-up is still waiting at <b>${esc(step.title.toLowerCase())}</b>. If something got in the way, the guide below should help, and you can always tell us what happened.`
    : `You started joining PsyHuddle on ${esc(day(row.started_at))}, but it looks like the sign-up didn't go all the way through. That happens: codes land in spam, pages get closed, forms get interrupted. Here's how to finish in about 3 minutes.`;

  const stepsHtml = STEPS.map((s, i) => {
    const done = i < cur, here = i === cur;
    const dot = done
      ? `<td width="30" valign="top"><div style="width:26px;height:26px;border-radius:13px;background:${C.green};color:#fff;font:700 14px/26px ${FONT};text-align:center;">&#10003;</div></td>`
      : `<td width="30" valign="top"><div style="width:26px;height:26px;border-radius:13px;background:${here ? C.coral : C.soft};color:${here ? "#fff" : C.muted};font:700 14px/26px ${FONT};text-align:center;">${i + 1}</div></td>`;
    const body = here
      ? `<div style="font:700 16px/1.35 ${FONT};color:${C.ink};">${esc(s.title)} <span style="display:inline-block;background:#FFE3DE;color:#B83A2A;border-radius:999px;padding:2px 8px;font:700 12px/1.4 ${FONT};margin-left:4px;">You stopped here</span></div>
         <ul style="margin:8px 0 0 0;padding-left:18px;font:400 14px/1.55 ${FONT};color:${C.ink};">${s.tips.map((t) => `<li style="margin:0 0 6px 0;">${esc(t)}</li>`).join("")}</ul>`
      : `<div style="font:700 15px/1.35 ${FONT};color:${done ? C.muted : C.ink};">${esc(s.title)}${done ? ` <span style="font-weight:400;">· done</span>` : ""}</div>
         ${done ? "" : `<div style="font:400 14px/1.5 ${FONT};color:${C.muted};margin-top:2px;">${esc(s.short)}</div>`}`;
    return `<tr>${dot}<td style="padding:2px 0 14px 10px;">${body}</td></tr>`;
  }).join("");

  const chips = REASONS.map((r) => `<a href="${esc(help(`&r=${r.key}`))}" style="display:inline-block;margin:0 6px 8px 0;padding:8px 12px;border:1px solid ${C.line};border-radius:999px;background:${C.card};color:${C.ink};text-decoration:none;font:600 13px/1.2 ${FONT};">${esc(r.label)}</a>`).join("");

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(`${step.title}: ${step.tips[0]}`)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};"><tr><td align="center" style="padding:20px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${C.card};border-radius:20px;overflow:hidden;">
  <tr><td style="background:${C.lime};padding:18px 24px;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="width:36px;height:36px;"><img src="${esc(u("/icons/icon-192.png"))}" width="36" height="36" alt="" style="display:block;border:0;border-radius:10px;"></td>
      <td style="padding-left:10px;font:800 20px/1 ${FONT};color:${C.ink};">PsyHuddle</td>
    </tr></table>
    <div style="font:700 22px/1.25 ${FONT};color:${C.ink};margin-top:14px;">${followUp ? "Your spot is still here" : "You're nearly in"}</div>
  </td></tr>
  <tr><td style="padding:22px 24px 0 24px;font:400 16px/1.55 ${FONT};color:${C.ink};">Hi ${esc(hi)},<br><br>${intro}</td></tr>
  <tr><td style="padding:22px 24px 6px 24px;font:700 13px/1.3 ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${C.green};">Your sign-up, step by step</td></tr>
  <tr><td style="padding:6px 24px 0 24px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${stepsHtml}</table></td></tr>
  <tr><td style="padding:6px 24px 6px 24px;" align="center"><a href="${esc(cta)}" style="display:inline-block;background:${C.ink};color:#fff;text-decoration:none;font:700 15px/1 ${FONT};padding:14px 26px;border-radius:999px;">${esc(stepButton(row.step))}</a>
    <div style="font:400 13px/1.5 ${FONT};color:${C.muted};margin-top:10px;">Use this email address: <b style="color:${C.ink};">${esc(row.email)}</b></div></td></tr>
  <tr><td style="padding:22px 24px 0 24px;"><div style="background:${C.soft};border-radius:16px;padding:16px;">
    <div style="font:700 16px/1.35 ${FONT};color:${C.ink};">Where did you get stuck?</div>
    <div style="font:400 14px/1.5 ${FONT};color:${C.ink};margin:4px 0 12px 0;">One tap tells us, so we can fix it for everyone.</div>
    ${chips}
    <div style="font:400 14px/1.5 ${FONT};color:${C.ink};margin-top:4px;">Or simply reply to this email. A real person on the PsyHuddle team reads every reply.</div>
  </div></td></tr>
  <tr><td style="padding:22px 24px 0 24px;font:400 15px/1.55 ${FONT};color:${C.ink};">PsyHuddle is a free, trusted circle for the psychology community: psychologists, psychology professionals, researchers and students. We'd love to have you with us.</td></tr>
  <tr><td style="padding:22px 24px 24px 24px;border-top:1px solid ${C.line};margin-top:22px;font:400 12px/1.6 ${FONT};color:${C.muted};">
    You're getting this because someone started a PsyHuddle sign-up with this email address. ${followUp ? "This is the last reminder we'll send." : "We'll send at most one more reminder."}
    Not you? Ignore this email, or <a href="${esc(help("&do=delete"))}" style="color:${C.muted};text-decoration:underline;">delete these details</a>.<br>
    <a href="${esc(help("&do=stop"))}" style="color:${C.muted};text-decoration:underline;">Stop these emails</a> · <a href="${esc(help())}" style="color:${C.muted};text-decoration:underline;">Sign-up help</a> · <a href="${esc(u("/privacy"))}" style="color:${C.muted};text-decoration:underline;">Privacy</a>
  </td></tr>
</table></td></tr></table></body></html>`;

  const text = [
    `Hi ${hi},`, "",
    intro.replace(/<[^>]+>/g, ""), "",
    "YOUR SIGN-UP, STEP BY STEP",
    ...STEPS.map((s, i) => i < cur ? `${i + 1}. ${s.title} (done)` : i === cur ? `${i + 1}. ${s.title} <- you stopped here\n${s.tips.map((t) => `   - ${t}`).join("\n")}` : `${i + 1}. ${s.title}: ${s.short}`),
    "", `${stepButton(row.step)}: ${cta}`, `Use this email address: ${row.email}`, "",
    "WHERE DID YOU GET STUCK?", ...REASONS.map((r) => `- ${r.label}: ${help(`&r=${r.key}`)}`),
    "Or simply reply to this email. A real person on the PsyHuddle team reads every reply.", "",
    `You're getting this because someone started a PsyHuddle sign-up with this email address. ${followUp ? "This is the last reminder we'll send." : "We'll send at most one more reminder."}`,
    `Not you? Ignore this email, or delete these details: ${help("&do=delete")}`,
    `Stop these emails: ${help("&do=stop")}`,
  ].join("\n");
  return { subject, html, text };
}

export async function sendSignupHelp(row: NudgeRow, site: string) {
  const d = buildSignupHelp(row, site);
  const from = process.env.SMTP_FROM || `PsyHuddle <${process.env.SMTP_USER}>`;
  await mailer().sendMail({
    from, to: row.email, subject: d.subject, html: d.html, text: d.text,
    replyTo: process.env.SIGNUP_HELP_REPLY_TO || CONTACT_EMAIL,
    headers: {
      "List-Unsubscribe": `<${site.replace(/\/$/, "")}/api/signup-help/stop?t=${encodeURIComponent(row.token)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}
