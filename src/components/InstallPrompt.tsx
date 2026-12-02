"use client";
import { TOUR_DONE_EVENT } from "./Tour";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { HuddleMark, Icon } from "@/components/Icon";
import { buzz } from "@/lib/haptics";
import { chromeIntent, detect, inAppDismissed, iosBrowser, noteDismissed, noteInAppDismissed, shouldAsk, type Env } from "@/lib/install";

// Pages where a pop-up would get in the way: mid sign-up, inside a live room, legal pages.
const QUIET = [/^\/(signup|signup-help|unsubscribe|login|forgot|auth|onboarding|hold|privacy|terms)(\/|$)/, /^\/rooms\/[^/]+/];
const DELAY_MS = 2500;

/** Bottom sheet that invites visitors to install PsyHuddle. Mounted once in the root layout. */
export function InstallPrompt() {
  const path = usePathname() || "/";
  const [env, setEnv] = useState<Env | null>(null);
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState(false); // opened from a button, so "Not now" doesn't count
  const [copied, setCopied] = useState(false);
  const quiet = QUIET.some((re) => re.test(path));
  const pathRef = useRef(path);
  pathRef.current = path;

  // Decide whether to show, a moment after the page settles.
  useEffect(() => {
    const e = detect();
    setEnv(e);
    if (e.kind === "installed") return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const tryShow = () => {
      const now = detect();
      setEnv(now);
      if (QUIET.some((re) => re.test(pathRef.current))) return;
      if (document.documentElement.dataset.tour === "on") return; // the welcome tour is open; try again when it closes
      if (now.kind === "inapp" ? !inAppDismissed() : now.kind !== "none" && shouldAsk()) setOpen(true);
    };
    t = setTimeout(tryShow, e.kind === "inapp" ? 900 : DELAY_MS);
    // Chrome can fire its install event late; give it another chance.
    const onBip = () => { setEnv(detect()); clearTimeout(t); t = setTimeout(tryShow, 600); };
    const onManual = () => { setEnv(detect()); setManual(true); setOpen(true); };
    const onInstalled = () => setOpen(false);
    const onTourDone = () => { clearTimeout(t); t = setTimeout(tryShow, 1500); };
    window.addEventListener(TOUR_DONE_EVENT, onTourDone);
    window.addEventListener("psy:bip", onBip);
    window.addEventListener("psy:install", onManual);
    window.addEventListener("appinstalled", onInstalled);
    return () => { clearTimeout(t); window.removeEventListener("psy:bip", onBip); window.removeEventListener("psy:install", onManual); window.removeEventListener("appinstalled", onInstalled); window.removeEventListener(TOUR_DONE_EVENT, onTourDone); };
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    if (!env || manual) { setManual(false); return; }
    if (env.kind === "inapp") noteInAppDismissed(); else noteDismissed();
  }, [env, manual]);

  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [open, close]);

  if (!open || !env || (quiet && !manual)) return null;

  const install = async () => {
    const ev = window.__psyBip;
    if (!ev) return;
    buzz("join");
    await ev.prompt();
    const { outcome } = await ev.userChoice;
    window.__psyBip = null;
    setOpen(false);
    if (outcome === "dismissed" && !manual) noteDismissed();
  };
  const copy = async () => {
    try { await navigator.clipboard.writeText(location.href); setCopied(true); buzz("tick"); setTimeout(() => setCopied(false), 2500); }
    catch { window.prompt("Copy this link", location.href); }
  };

  const desktop = !env.ios && !env.android;
  return (
    // Phones: a bottom sheet over a dimmed page. Computers: a card in the corner that doesn't block the page.
    <div className={`fixed inset-0 z-[80] flex items-end justify-center ${desktop ? "pointer-events-none md:justify-end" : ""}`} role="dialog" aria-modal={!desktop} aria-labelledby="install-title">
      {!desktop && <button type="button" aria-label="Close" data-haptic="none" className="absolute inset-0 bg-ink/40" onClick={close} />}
      <div className="slidein pointer-events-auto relative w-full max-w-md rounded-t-[30px] bg-surface px-5 pt-3 shadow-pop md:m-6 md:rounded-[28px] md:pt-5"
        style={{ paddingBottom: "calc(1.25rem + env(safe-area-inset-bottom))" }}>
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-mist md:hidden" aria-hidden />
        <button type="button" onClick={close} aria-label="Close" data-haptic="soft" className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-soft"><Icon name="x" size={20} /></button>

        <div className="flex items-center gap-3 pr-10">
          <span className="grid h-14 w-14 shrink-0 place-items-center rounded-[18px] bg-brand text-onbrand shadow-card"><HuddleMark size={34} /></span>
          <div className="min-w-0">
            <h2 id="install-title" className="font-display text-xl font-extrabold leading-tight tracking-tight">
              {env.kind === "inapp" ? "Open PsyHuddle in your browser" : "Get the PsyHuddle app"}
            </h2>
            <p className="text-[0.875rem] text-muted">
              {env.kind === "inapp"
                ? `${env.app ? `${env.app}'s` : "This app's"} built-in browser can't install apps or keep you signed in.`
                : "Free, quick to open from your home screen, with alerts for messages and rooms."}
            </p>
          </div>
        </div>

        {env.kind === "native" && (
          <div className="mt-5 flex gap-2">
            <button type="button" className="btn-primary flex-1" onClick={install} data-haptic="none"><Icon name="download" size={18} />Install app</button>
            <button type="button" className="btn-ghost" onClick={close} data-haptic="soft">Not now</button>
          </div>
        )}

        {env.kind === "ios" && (
          <>
            <ol className="mt-4 space-y-2.5">
              <Step n={1}>
                {iosBrowser() === "safari"
                  ? <>Tap <Key><Icon name="share" size={16} /> Share</Key> in Safari&apos;s bar. On newer iPhones it&apos;s under <Key>•••</Key>.</>
                  : <>Tap <Key><Icon name="share" size={16} /> Share</Key> next to the address bar.</>}
              </Step>
              <Step n={2}>Scroll down and tap <Key><AddIcon /> Add to Home Screen</Key>.</Step>
              <Step n={3}>Tap <Key>Add</Key>. PsyHuddle appears on your home screen.</Step>
            </ol>
            <button type="button" className="btn-ghost mt-4 w-full" onClick={close} data-haptic="soft">Got it</button>
          </>
        )}

        {env.kind === "android-menu" && (
          <>
            <ol className="mt-4 space-y-2.5">
              <Step n={1}>Tap the <Key>⋮</Key> menu at the top right. In Samsung Internet it&apos;s <Key>≡</Key> at the bottom.</Step>
              <Step n={2}>Tap <Key><AddIcon /> Add to Home screen</Key> or <Key><Icon name="download" size={16} /> Install app</Key>.</Step>
              <Step n={3}>Tap <Key>Install</Key>. PsyHuddle appears on your home screen.</Step>
            </ol>
            <p className="mt-3 text-[0.8125rem] text-muted">Already installed? Open PsyHuddle from your home screen or app drawer.</p>
            <button type="button" className="btn-ghost mt-4 w-full" onClick={close} data-haptic="soft">Got it</button>
          </>
        )}

        {env.kind === "desktop-menu" && (
          <>
            <ol className="mt-4 space-y-2.5">
              <Step n={1}>Click the <Key><Icon name="download" size={16} /></Key> install icon at the right end of the address bar.</Step>
              <Step n={2}>No icon? Open the <Key>⋮</Key> menu, then <Key>Cast, save and share</Key>, then <Key>Install page</Key>.</Step>
            </ol>
            <button type="button" className="btn-ghost mt-4 w-full" onClick={close} data-haptic="soft">Got it</button>
          </>
        )}

        {env.kind === "mac-safari" && (
          <>
            <ol className="mt-4 space-y-2.5">
              <Step n={1}>In the menu bar, click <Key>File</Key>.</Step>
              <Step n={2}>Click <Key>Add to Dock</Key>.</Step>
            </ol>
            <button type="button" className="btn-ghost mt-4 w-full" onClick={close} data-haptic="soft">Got it</button>
          </>
        )}

        {env.kind === "inapp" && (
          <>
            {env.android ? (
              <a href={chromeIntent(location.href)} className="btn-primary mt-5 w-full" data-haptic="join">Open in Chrome</a>
            ) : (
              <ol className="mt-4 space-y-2.5">
                <Step n={1}>Tap <Key>•••</Key> (or <Key><Icon name="share" size={16} /></Key>) at the top or bottom of the screen.</Step>
                <Step n={2}>Choose <Key>Open in Safari</Key> or <Key>Open in browser</Key>.</Step>
              </ol>
            )}
            <div className="mt-3 flex gap-2">
              <button type="button" className="btn-ghost flex-1" onClick={copy} data-haptic="none"><Icon name={copied ? "check" : "link"} size={18} />{copied ? "Link copied" : "Copy link"}</button>
              <button type="button" className="btn-ghost" onClick={close} data-haptic="soft">Stay here</button>
            </div>
            <p className="mt-3 text-[0.8125rem] text-muted">If copying, paste the link into {env.ios ? "Safari" : "Chrome"}, then install PsyHuddle from there.</p>
          </>
        )}

        {env.kind === "none" && (
          <>
            <p className="mt-4 text-[0.9375rem]">This browser can&apos;t install apps. Open this page in {env.ios ? "Safari" : "Chrome or Edge"} to add PsyHuddle to your home screen or desktop.</p>
            <button type="button" className="btn-ghost mt-4 w-full" onClick={close} data-haptic="soft">OK</button>
          </>
        )}

        {env.kind === "installed" && (
          <>
            <p className="mt-4 text-[0.9375rem]">You&apos;re already using the installed app. Nice!</p>
            <button type="button" className="btn-ghost mt-4 w-full" onClick={close} data-haptic="soft">OK</button>
          </>
        )}
      </div>
    </div>
  );
}

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3 text-[0.9375rem] leading-snug">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-[0.875rem] font-extrabold text-onbrand">{n}</span>
      <span className="pt-0.5">{children}</span>
    </li>
  );
}
function Key({ children }: { children: React.ReactNode }) {
  return <span className="mx-0.5 inline-flex items-center gap-1 whitespace-nowrap rounded-lg border-[1.5px] border-mist bg-soft px-1.5 py-px align-middle text-[0.875rem] font-bold">{children}</span>;
}
function AddIcon() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" aria-hidden>
      <rect x="3" y="3" width="18" height="18" rx="4" /><path d="M12 8v8M8 12h8" />
    </svg>
  );
}

/** A button that opens the install pop-up (used on the landing page). */
export function InstallButton({ className = "" }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event("psy:install"))}>
      <Icon name="download" size={18} />Install the app
    </button>
  );
}
