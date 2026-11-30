/**
 * Haptics: short vibrations on taps, each action with its own feel.
 * Android browsers can vibrate (navigator.vibrate). iPhone web apps cannot, so there the tapped
 * button gets a small lime pulse instead. Members can turn vibration and animations off in Settings,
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

/** Vibrate (Android) or pulse the element (everywhere else). */
export function buzz(kind: Haptic, el?: Element | null) {
  if (typeof window === "undefined") return;
  let vibrated = false;
  if (hapticsOn() && canVibrate()) { try { vibrated = navigator.vibrate(PATTERNS[kind] as unknown as number[]); } catch { /* blocked */ } }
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
