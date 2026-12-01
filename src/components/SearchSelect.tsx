"use client";
import { useEffect, useRef, useState } from "react";

/** A drop-down with a search box at the top. Pass sections to show headed groups (headers hide while searching). */
export function SearchSelect({ value, options: flat, sections, onChange, placeholder = "Select…", label, menuClass = "w-full", ariaLabel }: { value: string; options?: string[]; sections?: [string, string[]][]; onChange: (v: string) => void; placeholder?: string; label?: (v: string) => string; menuClass?: string; ariaLabel?: string }) {
  const options = flat || (sections || []).flatMap(([, o]) => o);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ(""); setTimeout(() => search.current?.focus(), 0);
    const close = (e: MouseEvent | TouchEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("touchstart", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("touchstart", close); };
  }, [open]);

  const s = q.trim().toLowerCase().replace(/^\+/, "");
  // Best first: an exact code ("44" finds "+44"), then names that start with the search.
  const rank = (o: string) => { const l = o.toLowerCase(); return l.endsWith(" +" + s) ? 0 : l.startsWith(s) ? 1 : 2; };
  const list = s ? options.filter((o) => o.toLowerCase().includes(s)).sort((a, b) => rank(a) - rank(b)) : options;
  const pick = (o: string) => { onChange(o); setOpen(false); };

  return (
    <div ref={box} className="relative">
      <button type="button" className="input flex items-center justify-between text-left" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel}>
        <span className={value ? "" : "text-ink/40"}>{value ? (label ? label(value) : value) : placeholder}</span>
        <span className="text-ink/40" aria-hidden>▾</span>
      </button>
      {open && (
        <div className={`absolute left-0 z-30 mt-1 ${menuClass} overflow-hidden rounded-2xl border border-mist bg-surface shadow-lg`}>
          <div className="border-b border-mist p-2">
            <input ref={search} className="input" placeholder="🔍 Search" value={q} onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (list[0]) pick(list[0]); } if (e.key === "Escape") setOpen(false); }} />
          </div>
          <ul role="listbox" className="max-h-64 overflow-y-auto py-1">
            {list.length === 0 && <li className="px-4 py-2 text-sm text-ink/50">No match</li>}
            {(sections && !s ? sections : [["", list] as [string, string[]]]).map(([title, opts], i) => [
              title ? <li key={`h-${title}`} role="presentation" className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-ink/45">{title}</li>
                : i > 0 ? <li key={`h-${i}`} role="presentation" className="mx-4 my-1 border-t border-mist" /> : null,
              ...opts.map((o) => (
                <li key={o} role="option" aria-selected={o === value}>
                  <button type="button" className={`w-full px-4 py-2 text-left text-sm hover:bg-cream ${o === value ? "font-semibold" : ""}`} onClick={() => pick(o)}>{o === value ? "✓ " : ""}{o}</button>
                </li>
              )),
            ])}
          </ul>
        </div>
      )}
    </div>
  );
}
