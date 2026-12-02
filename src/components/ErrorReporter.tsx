"use client";
import { useEffect } from "react";
import { installErrorReporter } from "@/lib/errorReport";

/** Quietly reports crashes so the team hears about them before a tester has to (fix 041). */
export function ErrorReporter() {
  useEffect(() => { installErrorReporter(); }, []);
  return null;
}
