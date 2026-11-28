"use client";
import { useEffect, useRef } from "react";

/** Re-runs `load` when the app comes back to the foreground, when something changes elsewhere
 *  (a new notification arrives), and every `every` ms while the page is visible. */
export function useLive(load: () => unknown, every = 20000) {
  const fn = useRef(load);
  fn.current = load;
  useEffect(() => {
    const run = () => { if (document.visibilityState === "visible") fn.current(); };
    const t = setInterval(run, every);
    document.addEventListener("visibilitychange", run);
    window.addEventListener("focus", run);
    window.addEventListener("pageshow", run);
    window.addEventListener("psy:changed", run);
    return () => {
      clearInterval(t);
      document.removeEventListener("visibilitychange", run);
      window.removeEventListener("focus", run);
      window.removeEventListener("pageshow", run);
      window.removeEventListener("psy:changed", run);
    };
  }, [every]);
}

/** Tells open pages that data may have changed. */
export const announceChange = () => window.dispatchEvent(new Event("psy:changed"));
