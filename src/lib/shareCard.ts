"use client";
// Share cards: a picture of a post, event, room or job, drawn in the browser on a <canvas>, for
// WhatsApp, Instagram and the like. Two sizes: square (1080 x 1080, feed posts and WhatsApp) and
// story (1080 x 1920, Instagram and WhatsApp status). Only what the member can already see is drawn,
// and the card never names anyone except the member sharing it (see ShareCardSheet for the rules).
import { ICON_PATHS } from "@/components/Icon";

export type CardKind = "post" | "event" | "room" | "job";
export type CardFormat = "square" | "story";
export type CardFact = { icon: string; text: string };
export type CardInput = {
  kind: CardKind;
  /** The small pill at the top of the card, e.g. "Workshop · Online" or "#Ethics". */
  tag: string;
  title?: string;
  body?: string;
  facts?: CardFact[];
  /** Only ever the member who is sharing. */
  byline?: { name: string; sub?: string; avatar?: string | null };
  /** e.g. "RSVP". Drawn as "RSVP at <site address>". */
  cta: string;
};

export const TAGLINE = "A trusted circle for the psychology community.";

const C = { lime: "#C8F45A", forest: "#0F3D2E", coral: "#FF6B57", cream: "#F3F5EE", ink2: "#244439", muted: "#5B7066", soft: "#EEF3E2", white: "#FFFFFF" };
const THEMES: Record<CardKind, { bg: string; fg: string; deco: string; deco2: string; pill: string; pillFg: string; tile: string; tileFg: string }> = {
  post:  { bg: C.lime,   fg: C.forest, deco: "rgba(15,61,46,0.10)",   deco2: C.coral, pill: C.forest, pillFg: C.lime,   tile: C.forest, tileFg: C.lime },
  event: { bg: C.forest, fg: C.white,  deco: "rgba(200,244,90,0.16)", deco2: C.coral, pill: C.lime,   pillFg: C.forest, tile: C.lime,   tileFg: C.forest },
  room:  { bg: C.coral,  fg: C.forest, deco: "rgba(255,255,255,0.22)", deco2: C.lime, pill: C.forest, pillFg: C.lime,   tile: C.forest, tileFg: C.lime },
  job:   { bg: C.cream,  fg: C.forest, deco: "rgba(200,244,90,0.75)", deco2: C.coral, pill: C.forest, pillFg: C.lime,   tile: C.forest, tileFg: C.lime },
};
const TAG_TONE: Record<CardKind, [string, string]> = {
  post: ["#E3EBC9", C.forest], event: [C.lime, C.forest], room: ["#FFE1D9", "#9A2A17"], job: ["#FFE7A3", "#5C4300"],
};

let fonts: { body: string; display: string } | null = null;
async function loadFonts() {
  if (fonts) return fonts;
  const css = getComputedStyle(document.body);
  const body = css.getPropertyValue("--font-body").trim() || "system-ui, sans-serif";
  const display = css.getPropertyValue("--font-display").trim() || body;
  try {
    await Promise.all([
      document.fonts.load(`500 32px ${body}`), document.fonts.load(`700 32px ${body}`), document.fonts.load(`800 32px ${body}`),
      document.fonts.load(`800 32px ${display}`),
    ]);
  } catch { /* fall back to whatever the browser has */ }
  fonts = { body, display };
  return fonts;
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    const t = setTimeout(() => res(null), 4000);
    img.onload = () => { clearTimeout(t); res(img); };
    img.onerror = () => { clearTimeout(t); res(null); };
    img.src = src;
  });
}

/** Breaks text into lines that fit `width`. Keeps the author's line breaks, breaks very long words,
 *  and ends with "…" when it runs past `maxLines`. */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number, maxLines = Infinity) {
  const out: string[] = [];
  let cut = false;
  const paras = text.replace(/\r/g, "").split("\n");
  for (let pi = 0; pi < paras.length; pi++) {
    const words = paras[pi].split(/\s+/).filter(Boolean);
    if (!words.length) { if (out.length && pi < paras.length - 1) out.push(""); continue; }
    let line = "";
    for (let w of words) {
      while (ctx.measureText(w).width > width) {        // a single word wider than the card
        let i = w.length - 1;
        while (i > 1 && ctx.measureText(w.slice(0, i) + "-").width > width) i--;
        if (line) { out.push(line); line = ""; }
        out.push(w.slice(0, i) + "-"); w = w.slice(i);
      }
      const next = line ? `${line} ${w}` : w;
      if (ctx.measureText(next).width <= width) line = next;
      else { out.push(line); line = w; }
    }
    if (line) out.push(line);
  }
  while (out.length && out[out.length - 1] === "") out.pop();
  if (out.length > maxLines) { out.length = maxLines; cut = true; }
  if (cut) {
    let last = out[out.length - 1].replace(/[\s.,;:!?-]+$/, "");
    while (last && ctx.measureText(last + "…").width > width) last = last.slice(0, -1).trimEnd();
    out[out.length - 1] = last + "…";
  }
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** The PsyHuddle mark (same shapes as HuddleMark in Icon.tsx), drawn into a `size` square. */
function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, ink: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = ink;
  roundRect(ctx, 16, 12, 18, 78, 9); ctx.fill();
  ctx.fill(new Path2D("M68 60l15 17-3-21z"));
  ctx.beginPath(); ctx.arc(56, 40, 23, 0, Math.PI * 2); ctx.lineWidth = 15; ctx.strokeStyle = ink; ctx.stroke();
  ctx.beginPath(); ctx.arc(56, 40, 7.5, 0, Math.PI * 2); ctx.fillStyle = C.coral; ctx.fill();
  ctx.restore();
}

function drawIcon(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, color: string) {
  const d = ICON_PATHS[name];
  if (!d) return;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.stroke(new Path2D(d));
  ctx.restore();
}

type Block =
  | { t: "tag"; h: number }
  | { t: "text"; lines: string[]; font: string; color: string; lh: number; h: number; body?: boolean }
  | { t: "facts"; rows: { icon: string; lines: string[] }[]; font: string; lh: number; h: number }
  | { t: "byline"; h: number }
  | { t: "gap"; h: number };

/** Draws the card and returns it as a PNG. */
export async function renderCard(input: CardInput, format: CardFormat, host: string): Promise<Blob> {
  const f = await loadFonts();
  const W = 1080, H = format === "story" ? 1920 : 1080;
  const story = format === "story";
  const th = THEMES[input.kind];
  const canvas = document.createElement("canvas");
  canvas.width = W; canvas.height = H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "alphabetic";

  // Background with two soft rings (the speech-bubble "O" of the mark) and a coral dot.
  ctx.fillStyle = th.bg; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = th.deco; ctx.lineWidth = story ? 120 : 96;
  ctx.beginPath(); ctx.arc(W - 40, story ? 170 : 90, story ? 330 : 250, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(-30, H - (story ? 180 : 70), story ? 260 : 190, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = th.deco2;
  ctx.beginPath(); ctx.arc(W - 40, story ? 170 : 90, story ? 54 : 42, 0, Math.PI * 2); ctx.fill();

  const pad = 72;
  // Header: logo tile + wordmark. Stories keep clear of the top 220px, where Instagram puts its bars.
  const top = story ? 230 : 70;
  const tile = story ? 112 : 92;
  ctx.fillStyle = th.tile; roundRect(ctx, pad, top, tile, tile, tile * 0.28); ctx.fill();
  drawMark(ctx, pad + tile * 0.2, top + tile * 0.2, tile * 0.6, th.tileFg);
  const wm = story ? 62 : 52;
  ctx.font = `800 ${wm}px ${f.display}`;
  ctx.fillStyle = th.fg;
  const wx = pad + tile + 24, wy = top + tile / 2 + wm * 0.36;
  ctx.fillText("Psy", wx, wy);
  ctx.fillStyle = { post: C.forest, event: C.lime, room: C.white, job: "#1F6E43" }[input.kind];
  ctx.fillText("Huddle", wx + ctx.measureText("Psy").width, wy);
  if (input.kind === "post") { // underline "Huddle" in coral so it still reads as two words on lime
    const hx = wx + ctx.measureText("Psy").width, hw = ctx.measureText("Huddle").width;
    ctx.fillStyle = C.coral; roundRect(ctx, hx, wy + 10, hw, 8, 4); ctx.fill();
  }

  // Footer: CTA pill and tagline. Stories keep clear of the bottom ~250px (reply bar).
  const footBottom = H - (story ? 270 : 66);
  const tagSize = story ? 36 : 30;
  ctx.font = `700 ${tagSize}px ${f.body}`;
  const tagLines = wrap(ctx, TAGLINE, W - pad * 2, 2);
  const tagH = tagLines.length * tagSize * 1.3;
  const pillH = story ? 92 : 80;
  const pillSize = story ? 34 : 30;
  const footTop = footBottom - tagH - 22 - pillH;
  ctx.font = `800 ${pillSize}px ${f.body}`;
  let pillText = `${input.cta} at ${host}`;
  if (ctx.measureText(pillText).width > W - pad * 2 - 80) pillText = host;
  const pw = ctx.measureText(pillText).width + 76;
  ctx.fillStyle = th.pill; roundRect(ctx, pad, footTop, pw, pillH, pillH / 2); ctx.fill();
  ctx.fillStyle = th.pillFg; ctx.fillText(pillText, pad + 38, footTop + pillH / 2 + pillSize * 0.36);
  ctx.font = `700 ${tagSize}px ${f.body}`; ctx.fillStyle = th.fg;
  tagLines.forEach((l, i) => ctx.fillText(l, pad, footTop + pillH + 22 + tagSize * 1.05 + i * tagSize * 1.3));

  // The white panel in the middle.
  const areaTop = top + tile + (story ? 70 : 44);
  const areaBottom = footTop - (story ? 70 : 40);
  const pIn = story ? 64 : 52;
  const panelW = W - pad * 2;
  const innerW = panelW - pIn * 2;
  const maxInner = areaBottom - areaTop - pIn * 2;

  const tagFont = `800 ${story ? 30 : 26}px ${f.body}`;
  const tagH2 = story ? 60 : 54;
  const bylineH = input.byline ? (story ? 104 : 88) : 0;
  const post = input.kind === "post";

  const layout = (scale: number, clampBody?: number): Block[] => {
    const blocks: Block[] = [{ t: "tag", h: tagH2 }];
    if (input.title) {
      const size = Math.round((story ? 76 : 62) * scale);
      ctx.font = `800 ${size}px ${f.display}`;
      blocks.push({ t: "gap", h: story ? 34 : 26 });
      blocks.push({ t: "text", lines: wrap(ctx, input.title, innerW, 4), font: ctx.font, color: C.forest, lh: size * 1.1, h: 0 });
    }
    if (input.body) {
      const size = Math.round((post ? (story ? 58 : 50) : (story ? 36 : 31)) * scale);
      ctx.font = `600 ${size}px ${f.body}`;
      blocks.push({ t: "gap", h: input.title ? (story ? 22 : 16) : (story ? 36 : 28) });
      blocks.push({ t: "text", lines: wrap(ctx, input.body, innerW, clampBody ?? (post ? 40 : 3)), font: ctx.font, color: post ? C.forest : C.ink2, lh: size * (post ? 1.32 : 1.3), h: 0, body: true });
    }
    if (input.facts?.length) {
      const size = Math.round((story ? 36 : 30) * Math.max(scale, 0.85));
      ctx.font = `700 ${size}px ${f.body}`;
      const iconW = size * 1.5;
      blocks.push({ t: "gap", h: story ? 40 : 30 });
      blocks.push({ t: "facts", rows: input.facts.map((x) => ({ icon: x.icon, lines: wrap(ctx, x.text, innerW - iconW, 2) })), font: ctx.font, lh: size * 1.3, h: 0 });
    }
    if (input.byline) { blocks.push({ t: "gap", h: story ? 44 : 34 }); blocks.push({ t: "byline", h: bylineH }); }
    for (const b of blocks) {
      if (b.t === "text") b.h = b.lines.length * b.lh;
      if (b.t === "facts") b.h = b.rows.reduce((a, r) => a + r.lines.length * b.lh + (story ? 22 : 16), 0) - (story ? 22 : 16);
    }
    return blocks;
  };
  const total = (bs: Block[]) => bs.reduce((a, b) => a + b.h, 0);

  let blocks = layout(1);
  for (const s of [0.92, 0.85, 0.78, 0.7, 0.62, 0.56]) {
    if (total(blocks) <= maxInner) break;
    blocks = layout(s);
  }
  if (total(blocks) > maxInner) {
    // Still too long: keep the smallest size and cut the body short.
    const bodyBlock = blocks.find((b) => b.t === "text" && b.body);
    const over = total(blocks) - maxInner;
    if (bodyBlock && bodyBlock.t === "text") {
      const keep = Math.max(1, bodyBlock.lines.length - Math.ceil(over / bodyBlock.lh));
      blocks = layout(0.56, keep);
    }
  }

  const contentH = Math.min(total(blocks), maxInner);
  const panelH = contentH + pIn * 2;
  // Sit the panel in the middle of the free space, a touch higher than centre.
  const panelY = areaTop + Math.max(0, (areaBottom - areaTop - panelH) * 0.45);
  ctx.save();
  ctx.shadowColor = "rgba(15,61,46,0.18)"; ctx.shadowBlur = 40; ctx.shadowOffsetY = 14;
  ctx.fillStyle = C.white; roundRect(ctx, pad, panelY, panelW, panelH, story ? 56 : 48); ctx.fill();
  ctx.restore();

  const avatar = input.byline?.avatar ? await loadImage(input.byline.avatar) : null;
  let y = panelY + pIn;
  const x = pad + pIn;
  ctx.save();
  roundRect(ctx, pad, panelY, panelW, panelH, story ? 56 : 48); ctx.clip();
  for (const b of blocks) {
    if (b.t === "gap") { y += b.h; continue; }
    if (b.t === "tag") {
      ctx.font = tagFont;
      const [bg, fg] = TAG_TONE[input.kind];
      let label = input.tag;
      while (label.length > 4 && ctx.measureText(label).width > innerW - 56) label = label.slice(0, -2).trimEnd() + "…";
      const w = ctx.measureText(label).width + 52;
      ctx.fillStyle = bg; roundRect(ctx, x, y, w, b.h, b.h / 2); ctx.fill();
      ctx.fillStyle = fg; ctx.fillText(label, x + 26, y + b.h / 2 + (story ? 11 : 9.5));
      y += b.h; continue;
    }
    if (b.t === "text") {
      ctx.font = b.font; ctx.fillStyle = b.color;
      b.lines.forEach((l, i) => ctx.fillText(l, x, y + b.lh * 0.8 + i * b.lh));
      y += b.h; continue;
    }
    if (b.t === "facts") {
      ctx.font = b.font;
      const size = parseInt(b.font.split(" ")[1]);
      for (const r of b.rows) {
        const iconSize = size * 1.05;
        drawIcon(ctx, r.icon, x, y + (b.lh - iconSize) / 2, iconSize, "#1F6E43");
        ctx.fillStyle = C.forest;
        r.lines.forEach((l, i) => ctx.fillText(l, x + size * 1.5, y + b.lh * 0.76 + i * b.lh));
        y += r.lines.length * b.lh + (story ? 22 : 16);
      }
      y -= story ? 22 : 16;
      continue;
    }
    if (b.t === "byline" && input.byline) {
      const d = b.h;
      ctx.save();
      ctx.beginPath(); ctx.arc(x + d / 2, y + d / 2, d / 2, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
      if (avatar) {
        const s = Math.min(avatar.naturalWidth, avatar.naturalHeight);
        ctx.drawImage(avatar, (avatar.naturalWidth - s) / 2, (avatar.naturalHeight - s) / 2, s, s, x, y, d, d);
      } else {
        ctx.fillStyle = C.lime; ctx.fillRect(x, y, d, d);
        ctx.fillStyle = C.forest; ctx.font = `800 ${Math.round(d * 0.38)}px ${f.body}`;
        const ini = input.byline.name.replace(/^(Dr|Mr|Ms|Mrs|Mx|Prof)\.?\s+/i, "").split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase();
        const iw = ctx.measureText(ini).width;
        ctx.fillText(ini, x + (d - iw) / 2, y + d / 2 + d * 0.135);
      }
      ctx.restore();
      const ns = story ? 36 : 31;
      ctx.font = `800 ${ns}px ${f.body}`; ctx.fillStyle = C.forest;
      const tx = x + d + 22;
      const nameLine = wrap(ctx, input.byline.name, innerW - d - 22, 1)[0] || "";
      if (input.byline.sub) {
        ctx.fillText(nameLine, tx, y + d / 2 - 4);
        ctx.font = `600 ${Math.round(ns * 0.8)}px ${f.body}`; ctx.fillStyle = C.muted;
        ctx.fillText(wrap(ctx, input.byline.sub, innerW - d - 22, 1)[0] || "", tx, y + d / 2 + ns * 0.95);
      } else ctx.fillText(nameLine, tx, y + d / 2 + ns * 0.36);
      y += b.h;
    }
  }
  ctx.restore();

  return new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't draw the card"))), "image/png"));
}
