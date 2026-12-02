"use client";
import { useEffect, useRef, useState } from "react";
import { onToast, type ToastMsg } from "@/lib/toast";
import { buzz } from "@/lib/haptics";
import { Icon } from "@/components/Icon";

const STAY: Record<ToastMsg["kind"], number> = { ok: 4500, info: 2500, error: 7000 };

/** Shows toasts sent with toast() / toast.ok() / toast.error() from src/lib/toast. One at a time; a new one replaces the old. */
export function Toaster() {
  const [t, setT] = useState<ToastMsg | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => onToast((m) => {
    setT(m);
    if (m.kind === "ok") buzz("send");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setT((cur) => (cur?.id === m.id ? null : cur)), STAY[m.kind] + (m.detail ? 1500 : 0));
  }), []);
  useEffect(() => () => clearTimeout(timer.current), []);

  const tone = t?.kind === "ok" ? "bg-ok text-white" : t?.kind === "error" ? "bg-danger text-white" : "bg-ink text-cream";
  return (
    // The live region stays mounted so screen readers announce each new message.
    <div aria-live={t?.kind === "error" ? "assertive" : "polite"} role={t?.kind === "error" ? "alert" : "status"}
      className="pointer-events-none fixed inset-x-4 z-[60] flex justify-center md:!bottom-8" style={{ bottom: "calc(6.5rem + env(safe-area-inset-bottom))" }}>
      {t && (
        <button key={t.id} type="button" onClick={() => setT(null)} aria-label={`${t.text}. Tap to close`}
          className={`slidein pointer-events-auto flex max-w-md items-start gap-2.5 rounded-[22px] px-4 py-3 text-left shadow-pop ${tone}`}>
          {t.kind !== "info" && <span className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full bg-white/20"><Icon name={t.kind === "ok" ? "check" : "x"} size={16} /></span>}
          <span className="min-w-0">
            <span className="block text-[0.9375rem] font-bold leading-snug">{t.text}</span>
            {t.detail && <span className="mt-0.5 block text-sm leading-snug opacity-90">{t.detail}</span>}
          </span>
        </button>
      )}
    </div>
  );
}
