"use client";
import { useLayoutEffect, useRef, useState } from "react";

/** Segmented tabs with a highlight that glides to the chosen one. */
export function Seg<K extends string>({ items, value, onChange, className = "" }: { items: [K, React.ReactNode][]; value: K; onChange: (k: K) => void; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const b = box.current?.querySelector<HTMLButtonElement>(`[data-k="${value}"]`);
      if (b) setPos({ x: b.offsetLeft, w: b.offsetWidth });
    };
    place();
    window.addEventListener("resize", place);
    document.fonts?.ready.then(place);
    return () => window.removeEventListener("resize", place);
  }, [value, items.length]);
  return (
    <div ref={box} role="tablist" className={`no-bar relative flex gap-0.5 overflow-x-auto rounded-2xl bg-surface p-1 min-[400px]:gap-1 ${className}`}>
      {pos && <span aria-hidden className="absolute bottom-1 top-1 rounded-xl bg-soft transition-[transform,width] duration-300 ease-[cubic-bezier(.2,.8,.2,1)]" style={{ left: 0, width: pos.w, transform: `translateX(${pos.x}px)` }} />}
      {items.map(([k, l]) => (
        <button key={k} data-k={k} role="tab" aria-selected={value === k} onClick={() => onChange(k)}
          className={`relative z-[1] flex-auto whitespace-nowrap rounded-xl px-1 py-2.5 text-[0.8125rem] font-semibold transition-colors min-[400px]:px-2.5 min-[400px]:text-sm ${value === k ? "text-ink" : "text-muted hover:text-ink"}`}>{l}</button>
      ))}
    </div>
  );
}
