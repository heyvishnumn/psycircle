/**
 * Appearance settings, saved on this device: colour theme (bright by default, dark, or match the device)
 * and text size. APPLY_APPEARANCE runs in <head> before the first paint so pages never flash the wrong look.
 */
export type ThemePref = "light" | "dark" | "system";
export type TextPref = "m" | "l" | "xl";
const THEME_KEY = "psy_theme";
const TEXT_KEY = "psy_text";
export const BRIGHT_BG = "#F3F5EE";
export const DARK_BG = "#0D1612";

const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

export function themePref(): ThemePref { const v = read(THEME_KEY); return v === "dark" || v === "system" ? v : "light"; }
export function textPref(): TextPref { const v = read(TEXT_KEY); return v === "l" || v === "xl" ? v : "m"; }

/** Inline script for <head>: same logic as applyAppearance, written small. */
export const APPLY_APPEARANCE = `try{var t=localStorage.getItem('${THEME_KEY}'),d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches),h=document.documentElement;h.dataset.theme=d?'dark':'citrus';h.style.colorScheme=d?'dark':'light';var m=document.querySelector('meta[name=theme-color]');if(m)m.content=d?'${DARK_BG}':'${BRIGHT_BG}';var x=localStorage.getItem('${TEXT_KEY}');if(x==='l'||x==='xl')h.dataset.text=x}catch(e){}`;

export function applyAppearance() {
  const h = document.documentElement;
  const t = themePref();
  const dark = t === "dark" || (t === "system" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
  h.dataset.theme = dark ? "dark" : "citrus";
  h.style.colorScheme = dark ? "dark" : "light";
  document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]").forEach((m) => { m.content = dark ? DARK_BG : BRIGHT_BG; });
  const x = textPref();
  if (x === "m") delete h.dataset.text; else h.dataset.text = x;
}
export function setThemePref(v: ThemePref) { write(THEME_KEY, v); applyAppearance(); }
export function setTextPref(v: TextPref) { write(TEXT_KEY, v); applyAppearance(); }

/** Keeps "Match my device" in step when the device switches between light and dark. Returns a cleanup. */
export function watchSystemTheme() {
  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (!mq) return () => {};
  const on = () => { if (themePref() === "system") applyAppearance(); };
  mq.addEventListener("change", on);
  return () => mq.removeEventListener("change", on);
}
