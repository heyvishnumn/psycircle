"use client";
import { useEffect, useRef } from "react";
import { sb } from "./supabase";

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

/** Re-runs `load` shortly after any row in these tables changes, for anyone (live counts on open pages).
 *  Bursts of changes are folded into one reload. Needs the tables in the supabase_realtime publication (fix 021). */
export function useTablesLive(tables: string[], load: () => unknown, delay = 700) {
  const fn = useRef(load);
  fn.current = load;
  const key = tables.join(",");
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const kick = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => { t = null; if (document.visibilityState === "visible") fn.current(); }, delay);
    };
    const ch = sb().channel(`live-${key}-${Math.random().toString(36).slice(2, 8)}`);
    for (const table of key.split(",")) ch.on("postgres_changes", { event: "*", schema: "public", table }, kick);
    ch.subscribe();
    return () => { if (t) clearTimeout(t); sb().removeChannel(ch); };
  }, [key, delay]);
}
