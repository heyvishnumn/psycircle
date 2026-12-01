/**
 * "Install the app" helpers.
 *
 * - Android and desktop Chrome/Edge fire `beforeinstallprompt`. A tiny script in the root layout
 *   catches it before React loads (window.__psyBip) so we can show the browser's own install dialog later.
 * - iPhone and iPad have no install dialog: people add the app from the Share menu, so we show a guide.
 * - Links opened inside Instagram, Facebook, LinkedIn and similar apps load in that app's own browser,
 *   which cannot install web apps. We ask people to open the link in Safari or Chrome first.
 */

export type BipEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
declare global { interface Window { __psyBip?: BipEvent | null } }

/** Inline script for <head>: keeps the install event so the pop-up can use it after the page loads. */
export const CATCH_INSTALL_EVENT = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__psyBip=e;window.dispatchEvent(new Event('psy:bip'))});window.addEventListener('appinstalled',function(){window.__psyBip=null;try{localStorage.setItem('psy_installed','1')}catch(e){}})`;

export type Kind =
  | "installed"   // already running as the installed app
  | "native"      // browser offers its own install dialog (Android Chrome, Samsung, desktop Chrome/Edge)
  | "ios"         // iPhone/iPad in Safari, Chrome or another browser that can Add to Home Screen
  | "inapp"       // inside Instagram, Facebook, LinkedIn... (can't install from here)
  | "android-menu" // Android browser that hasn't offered its install dialog (yet): install from the menu
  | "desktop-menu" // Chrome/Edge on a computer that hasn't offered its install dialog (yet)
  | "mac-safari"  // Safari on a Mac: File > Add to Dock
  | "none";       // nothing useful to offer

export type Env = { kind: Kind; app?: string; android: boolean; ios: boolean };

const IN_APP: [RegExp, string][] = [
  [/Instagram/i, "Instagram"],
  [/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i, "Facebook"],
  [/Messenger/i, "Messenger"],
  [/LinkedInApp/i, "LinkedIn"],
  [/Barcelona/i, "Threads"],
  [/Twitter/i, "X"],
  [/Snapchat/i, "Snapchat"],
  [/\bLine\//i, "LINE"],
  [/WhatsApp/i, "WhatsApp"],
  [/GSA\//i, "the Google app"],
];

export function isStandalone() {
  if (typeof window === "undefined") return false;
  return !!(window.matchMedia?.("(display-mode: standalone)").matches || window.matchMedia?.("(display-mode: fullscreen)").matches || (navigator as { standalone?: boolean }).standalone);
}

export function isIOS() {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

export function detect(): Env {
  const ua = navigator.userAgent;
  const ios = isIOS();
  const android = /Android/i.test(ua);
  if (isStandalone()) return { kind: "installed", ios, android };
  const hit = IN_APP.find(([re]) => re.test(ua));
  // Android WebViews mark themselves with "; wv)". Unknown in-app browsers get a general name.
  if (hit || (android && /; wv\)/.test(ua))) return { kind: "inapp", app: hit?.[1], ios, android };
  if (window.__psyBip) return { kind: "native", ios, android };
  if (ios) return { kind: "ios", ios, android };
  // Chrome only offers its install dialog after the visitor has tapped the page and stayed about
  // 30 seconds, and never when the app is already installed. Until then, show the menu steps; the
  // pop-up switches to the Install button if Chrome offers it while it's open.
  if (android) return { kind: "android-menu", ios, android };
  if (/Chrome|Chromium|Edg\//.test(ua) && !/Firefox|OPR\//.test(ua)) return { kind: "desktop-menu", ios, android };
  if (!android && /Macintosh/.test(ua) && /Version\/1[7-9]|Version\/[2-9]\d/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua)) return { kind: "mac-safari", ios, android };
  return { kind: "none", ios, android };
}

/** Which browser an iPhone visitor is in, for the wording of step 1. */
export function iosBrowser(): "safari" | "chrome" | "other" {
  const ua = navigator.userAgent;
  if (/CriOS/.test(ua)) return "chrome";
  if (/FxiOS|EdgiOS|OPiOS|DuckDuckGo/.test(ua)) return "other";
  return "safari";
}

/** Android "Open in Chrome" link. Instagram and Facebook on Android follow intent links. */
export function chromeIntent(url: string) {
  const u = new URL(url);
  return `intent://${u.host}${u.pathname}${u.search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(url)};end`;
}

// How often the pop-up comes back: after "Not now", wait 7 days; after 3 "Not now"s, stop asking.
const KEY = "psy_install";
const WAIT_DAYS = 7;
const MAX_DISMISSALS = 3;
type Seen = { n: number; t: number };
function readSeen(): Seen { try { return { n: 0, t: 0, ...JSON.parse(localStorage.getItem(KEY) || "{}") }; } catch { return { n: 0, t: 0 }; } }

export function shouldAsk() {
  try { if (localStorage.getItem("psy_installed") === "1" && !isIOS()) return false; } catch { /* private mode */ }
  const s = readSeen();
  return s.n < MAX_DISMISSALS && Date.now() - s.t > WAIT_DAYS * 864e5;
}
export function noteDismissed() {
  const s = readSeen();
  try { localStorage.setItem(KEY, JSON.stringify({ n: s.n + 1, t: Date.now() })); } catch { /* private mode */ }
}

/** The in-app browser notice comes back each visit (it matters more), but only once per visit. */
export function inAppDismissed() { try { return sessionStorage.getItem("psy_inapp") === "1"; } catch { return false; } }
export function noteInAppDismissed() { try { sessionStorage.setItem("psy_inapp", "1"); } catch { /* private mode */ } }

/** Open the install pop-up from anywhere (Settings, landing page), ignoring the "not too often" rule. */
export function openInstall() { window.dispatchEvent(new Event("psy:install")); }
