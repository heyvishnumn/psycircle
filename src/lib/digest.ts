// Server-only: builds and sends the weekly email digest (fix 027). Email goes through the same Gmail
// account that sends the sign-up codes, using SMTP_USER and SMTP_PASS (a Google app password) from Vercel.
import nodemailer, { type Transporter } from "nodemailer";
import { CONTACT_EMAIL } from "./contact";

export type DigestPost = { id: string; body: string; more: boolean; created_at: string; likes: number; helpful: number; comments: number; topic: string; author: string; role: string };
export type DigestRoom = { id: string; title: string; starts_at: string; duration_min: number; is_private: boolean; host: string; going: number };
export type DigestEvent = { id: string; title: string; kind: string; starts_at: string; time_zone: string; format: string; city: string | null; is_free: boolean; organiser: string | null };
export type DigestJob = { id: string; title: string; organisation: string; job_type: string; workplace: string; city: string | null; country: string | null; created_at: string };
export type DigestContent = { posts: DigestPost[]; post_total: number; follows_topics: boolean; rooms: DigestRoom[]; events: DigestEvent[]; jobs: DigestJob[] };
export type DigestRow = { email: string; name: string; unsub_token: string; content: DigestContent };

export function smtpReady() {
  return !!(process.env.SMTP_USER && process.env.SMTP_PASS);
}

let transport: Transporter | null = null;
export function mailer() {
  if (!transport) {
    transport = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port: Number(process.env.SMTP_PORT || 465),
      secure: Number(process.env.SMTP_PORT || 465) === 465,
      auth: { user: process.env.SMTP_USER, pass: (process.env.SMTP_PASS || "").replace(/\s+/g, "") },
      pool: true, maxConnections: 2, maxMessages: 50,
    });
  }
  return transport;
}

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const firstName = (n: string) => {
  const parts = n.trim().split(/\s+/);
  return /^(dr|mr|ms|mrs|prof)\.?$/i.test(parts[0] || "") && parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1]}` : parts[0] || "there";
};
const IST = "Asia/Kolkata";
const when = (iso: string, tz = IST) =>
  new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz }).replace(/\s?(am|pm)$/i, (m) => m.toUpperCase()) + (tz === IST ? " IST" : "");
const JOB_TYPE: Record<string, string> = { full_time: "Full-time", part_time: "Part-time", contract: "Contract", internship: "Internship", research_assistant: "Research assistant", fellowship: "Fellowship", volunteer: "Volunteer" };
const WORKPLACE: Record<string, string> = { on_site: "On-site", hybrid: "Hybrid", remote: "Remote" };
const EVENT_KIND: Record<string, string> = { webinar: "Webinar", workshop: "Workshop", conference: "Conference", talk: "Talk", other: "Event" };
const ROLE: Record<string, string> = { registered: "Registered psychologist", unregistered: "Psychology professional", researcher: "Researcher", student: "Student" };

// Citrus Grove colours, written out because email apps ignore CSS variables.
export const C = { bg: "#F3F5EE", card: "#FFFFFF", line: "#D7E0CF", ink: "#0F3D2E", muted: "#4A5D53", lime: "#C8F45A", green: "#1F6E43", coral: "#FF6B57", soft: "#E9EEDF" };
export const FONT = "'DM Sans', -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

function section(title: string, inner: string, more?: { href: string; label: string }) {
  return `
  <tr><td style="padding:22px 24px 6px 24px;font:700 13px/1.3 ${FONT};letter-spacing:.06em;text-transform:uppercase;color:${C.green};">${esc(title)}</td></tr>
  <tr><td style="padding:0 24px;">${inner}</td></tr>
  ${more ? `<tr><td style="padding:8px 24px 0 24px;font:600 14px/1.4 ${FONT};"><a href="${esc(more.href)}" style="color:${C.green};text-decoration:underline;">${esc(more.label)}</a></td></tr>` : ""}`;
}
function item(href: string, title: string, meta: string, body = "") {
  return `<a href="${esc(href)}" style="display:block;text-decoration:none;color:${C.ink};border:1px solid ${C.line};border-radius:14px;padding:12px 14px;margin:8px 0;background:${C.card};">
    <span style="display:block;font:700 16px/1.35 ${FONT};color:${C.ink};">${title}</span>
    ${body ? `<span style="display:block;font:400 14px/1.5 ${FONT};color:${C.ink};margin-top:4px;">${body}</span>` : ""}
    <span style="display:block;font:400 13px/1.4 ${FONT};color:${C.muted};margin-top:6px;">${meta}</span></a>`;
}

/** Subject line, HTML and plain-text versions of one member's digest. */
export function buildDigest(row: DigestRow, site: string, opts: { sample?: boolean } = {}) {
  const c = row.content;
  const u = (p: string) => site.replace(/\/$/, "") + p;
  const unsub = u(`/unsubscribe?t=${encodeURIComponent(row.unsub_token)}`);
  const hi = firstName(row.name);

  const parts: string[] = [];
  const text: string[] = [`Hi ${hi},`, "", "Here's what happened on PsyHuddle this week.", ""];

  if (c.posts.length) {
    const head = c.follows_topics ? "New in your topics" : "Popular this week";
    parts.push(section(head, c.posts.map((p) => {
      const counts = [p.likes && `${p.likes} like${p.likes === 1 ? "" : "s"}`, p.helpful && `${p.helpful} found it helpful`, p.comments && `${p.comments} comment${p.comments === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
      return item(u(`/posts/${p.id}`), esc(p.author) + ` <span style="font-weight:400;color:${C.muted};font-size:13px;">· ${esc(ROLE[p.role] || "Member")}</span>`,
        `<span style="display:inline-block;background:${C.soft};border-radius:999px;padding:1px 8px;color:${C.ink};">${esc(p.topic)}</span>${counts ? " &nbsp;" + counts : ""}`,
        esc(p.body) + (p.more ? "…" : ""));
    }).join(""), c.post_total > c.posts.length ? { href: u("/feed"), label: `See all ${c.post_total} new posts` } : { href: u("/feed"), label: "Open your feed" }));
    text.push(head.toUpperCase(), ...c.posts.map((p) => `- ${p.author} (${p.topic}): ${p.body}${p.more ? "…" : ""}\n  ${u(`/posts/${p.id}`)}`), "");
  }
  if (c.rooms.length) {
    parts.push(section("Upcoming rooms", c.rooms.map((r) =>
      item(u(`/rooms/upcoming/${r.id}`), esc(r.title) + (r.is_private ? ` <span style="font-weight:400;color:${C.muted};font-size:13px;">· Private, you're invited</span>` : ""),
        `${esc(when(r.starts_at))} · ${r.duration_min} min · hosted by ${esc(r.host)}${r.going ? ` · ${r.going} going` : ""}`)).join(""),
      { href: u("/rooms/upcoming"), label: "See all upcoming rooms" }));
    text.push("UPCOMING ROOMS", ...c.rooms.map((r) => `- ${r.title}, ${when(r.starts_at)}, hosted by ${r.host}\n  ${u(`/rooms/upcoming/${r.id}`)}`), "");
  }
  if (c.events.length) {
    parts.push(section("Events coming up", c.events.map((e) => {
      const where = e.format === "online" ? "Online" : [e.format === "hybrid" ? "Hybrid" : "", e.city].filter(Boolean).join(", ");
      return item(u(`/events/${e.id}`), esc(e.title), `${esc(EVENT_KIND[e.kind] || "Event")} · ${esc(when(e.starts_at, e.time_zone || IST))} · ${esc(where)} · ${e.is_free ? "Free" : "Paid"}${e.organiser ? ` · ${esc(e.organiser)}` : ""}`);
    }).join(""), { href: u("/events"), label: "See all events" }));
    text.push("EVENTS", ...c.events.map((e) => `- ${e.title}, ${when(e.starts_at, e.time_zone || IST)}\n  ${u(`/events/${e.id}`)}`), "");
  }
  if (c.jobs.length) {
    parts.push(section("New openings", c.jobs.map((j) => {
      const where = j.workplace === "remote" ? "Remote" : [WORKPLACE[j.workplace], j.city || j.country].filter(Boolean).join(", ");
      return item(u(`/jobs/${j.id}`), esc(j.title) + ` <span style="font-weight:400;color:${C.muted};font-size:14px;">at ${esc(j.organisation)}</span>`, `${esc(JOB_TYPE[j.job_type] || "Job")} · ${esc(where)}`);
    }).join(""), { href: u("/jobs"), label: "See all openings" }));
    text.push("NEW OPENINGS", ...c.jobs.map((j) => `- ${j.title} at ${j.organisation}\n  ${u(`/jobs/${j.id}`)}`), "");
  }
  const empty = !parts.length;
  if (empty) {
    parts.push(`<tr><td style="padding:22px 24px 0 24px;font:400 15px/1.55 ${FONT};color:${C.ink};">It's been a quiet week in your topics. Start a conversation, or follow a few more topics so there's more here next Monday.</td></tr>`);
    text.push("It's been a quiet week in your topics.", "");
  }
  if (!c.follows_topics) {
    parts.push(`<tr><td style="padding:18px 24px 0 24px;"><div style="background:${C.soft};border-radius:14px;padding:12px 14px;font:400 14px/1.5 ${FONT};color:${C.ink};">You don't follow any topics yet, so these are the week's most liked posts. <a href="${esc(u("/feed"))}" style="color:${C.green};font-weight:700;">Follow topics</a> to get posts on what you care about.</div></td></tr>`);
  }

  const subject = (opts.sample ? "[Sample] " : "") + (empty
    ? "Your PsyHuddle week"
    : c.posts.length
      ? `${c.post_total} new post${c.post_total === 1 ? "" : "s"}${c.rooms.length ? `, ${c.rooms.length} room${c.rooms.length === 1 ? "" : "s"}` : ""}${c.jobs.length ? `, ${c.jobs.length} opening${c.jobs.length === 1 ? "" : "s"}` : ""} this week on PsyHuddle`
      : "Your week on PsyHuddle");
  const preheader = c.posts[0] ? `${c.posts[0].author}: ${c.posts[0].body.slice(0, 90)}` : c.rooms[0] ? `Upcoming room: ${c.rooms[0].title}` : c.jobs[0] ? `New opening: ${c.jobs[0].title}` : "Your weekly round-up";

  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg};">
<span style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(preheader)}</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.bg};"><tr><td align="center" style="padding:20px 10px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:${C.card};border-radius:20px;overflow:hidden;">
  <tr><td style="background:${C.lime};padding:18px 24px;">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="width:36px;height:36px;"><img src="${esc(u("/icons/icon-192.png"))}" width="36" height="36" alt="" style="display:block;border:0;border-radius:10px;"></td>
      <td style="padding-left:10px;font:800 20px/1 ${FONT};color:${C.ink};">PsyHuddle</td>
    </tr></table>
    <div style="font:400 14px/1.4 ${FONT};color:${C.ink};margin-top:10px;">Your weekly round-up</div>
  </td></tr>
  <tr><td style="padding:22px 24px 0 24px;font:400 16px/1.55 ${FONT};color:${C.ink};">Hi ${esc(hi)}, here's what happened in the community this week.</td></tr>
  ${parts.join("")}
  <tr><td style="padding:26px 24px 8px 24px;" align="center"><a href="${esc(u("/feed"))}" style="display:inline-block;background:${C.ink};color:#fff;text-decoration:none;font:700 15px/1 ${FONT};padding:14px 26px;border-radius:999px;">Open PsyHuddle</a></td></tr>
  <tr><td style="padding:18px 24px 24px 24px;border-top:1px solid ${C.line};font:400 12px/1.6 ${FONT};color:${C.muted};">
    You get this every Monday because you're a PsyHuddle member. Posts from people you've blocked are never included. Questions? Reply to this email or write to <a href="mailto:${CONTACT_EMAIL}" style="color:${C.muted};text-decoration:underline;">${CONTACT_EMAIL}</a>.<br>
    <a href="${esc(unsub)}" style="color:${C.muted};text-decoration:underline;">Unsubscribe from the weekly digest</a> · <a href="${esc(u("/settings"))}" style="color:${C.muted};text-decoration:underline;">Email settings</a> · <a href="${esc(u("/privacy"))}" style="color:${C.muted};text-decoration:underline;">Privacy</a>
  </td></tr>
</table></td></tr></table></body></html>`;

  text.push(`Open PsyHuddle: ${u("/feed")}`, "", `Unsubscribe from the weekly digest: ${unsub}`, `Email settings: ${u("/settings")}`, `Questions? Write to ${CONTACT_EMAIL}`);
  return { subject, html, text: text.join("\n"), unsub };
}

export async function sendDigest(row: DigestRow, site: string, opts: { sample?: boolean } = {}) {
  const d = buildDigest(row, site, opts);
  const from = process.env.SMTP_FROM || `PsyHuddle <${process.env.SMTP_USER}>`;
  await mailer().sendMail({
    from, to: row.email, subject: d.subject, html: d.html, text: d.text,
    replyTo: process.env.SIGNUP_HELP_REPLY_TO || CONTACT_EMAIL,
    headers: {
      "List-Unsubscribe": `<${site.replace(/\/$/, "")}/api/email-digest/unsubscribe?t=${encodeURIComponent(row.unsub_token)}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
  });
}
