/**
 * Haptics: short vibrations on taps, each action with its own feel.
 * Android browsers can vibrate (navigator.vibrate). iPhone web apps have no vibration API, but on
 * iOS 18 and newer, flipping a hidden switch control gives one light system "tick", so iPhones get
 * that plus a small lime pulse on the tapped button. Older iPhones just get the pulse. Members can turn vibration and animations off in Settings,
 * and the device's "reduce motion" setting is always respected.
 *
 * Easiest use: put data-haptic="tick" (or another kind) on any button or link. A listener in the
 * app shell does the rest. Or call buzz("send") from code.
 */
export const PATTERNS = {
  tick: [8],                 // tab change, chip, toggle, like
  send: [10, 40, 10],        // message or post sent: a double tap
  join: [12, 40, 22, 40, 36], // joining a room: a rising buzz
  knock: [30, 70, 30],       // raise hand: knock-knock
  thud: [45],                // leave or end a room
  soft: [5],                 // small things: dismiss, unlike
} as const;
export type Haptic = keyof typeof PATTERNS;

const KEY_VIBE = "psy_haptics";
const KEY_MOTION = "psy_motion";
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* private mode */ } };

export const hapticsOn = () => read(KEY_VIBE) !== "off";
export const motionOn = () => read(KEY_MOTION) !== "off" && !(typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
export const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";

export function setHaptics(on: boolean) { write(KEY_VIBE, on ? null : "off"); }
export function setMotion(on: boolean) {
  write(KEY_MOTION, on ? null : "off");
  if (on) delete document.documentElement.dataset.motion; else document.documentElement.dataset.motion = "off";
}

export const isIOS = () => typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

// iPhone light tap: Safari (iOS 18+) plays a system haptic when a <input type="checkbox" switch> is
// toggled by a tap, including through its <label>. We keep one invisible switch and click its label.
// It does nothing on older iOS, and only works during a real tap, so background events stay silent.
let iosSwitch: HTMLLabelElement | null = null;
function iosTick() {
  try {
    if (!iosSwitch || !iosSwitch.isConnected) {
      const label = document.createElement("label");
      label.setAttribute("aria-hidden", "true");
      label.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none;";
      const input = document.createElement("input");
      input.type = "checkbox";
      input.setAttribute("switch", "");
      input.tabIndex = -1;
      label.appendChild(input);
      // Keep these synthetic clicks away from the rest of the page.
      label.addEventListener("click", (e) => e.stopPropagation());
      input.addEventListener("click", (e) => e.stopPropagation());
      document.body.appendChild(label);
      iosSwitch = label;
    }
    iosSwitch.click();
  } catch { /* never let haptics break a tap */ }
}

/** Vibrate (Android), light tap (iPhone, iOS 18+), and pulse the element when there was no vibration. */
export function buzz(kind: Haptic, el?: Element | null) {
  if (typeof window === "undefined") return;
  let vibrated = false;
  if (hapticsOn() && canVibrate()) { try { vibrated = navigator.vibrate(PATTERNS[kind] as unknown as number[]); } catch { /* blocked */ } }
  else if (hapticsOn() && isIOS()) iosTick();
  if (!vibrated && el && motionOn()) {
    el.classList.remove("hpulse");
    void (el as HTMLElement).offsetWidth; // restart the animation
    el.classList.add("hpulse");
    setTimeout(() => el.classList.remove("hpulse"), 500);
  }
}

/** Installs one listener for every [data-haptic] element in the app. Returns a cleanup function. */
export function installHaptics() {
  const onClick = (e: Event) => {
    const t = e.target as Element | null;
    // Buttons with their own feel use data-haptic. Every other main button and chip gets a light tick.
    const el = t?.closest?.("[data-haptic]") || t?.closest?.(".btn, .btn-primary, .btn-ghost, .btn-dark, .btn-coral, .chip-on, .chip-off");
    if (!el || (el as HTMLButtonElement).disabled || el.getAttribute("data-haptic") === "none") return;
    const kind = (el.getAttribute("data-haptic") || "tick") as Haptic;
    if (kind in PATTERNS) buzz(kind, el);
  };
  document.addEventListener("click", onClick, true);
  return () => document.removeEventListener("click", onClick, true);
}
