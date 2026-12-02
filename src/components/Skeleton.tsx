import Link from "next/link";
import { Icon } from "./Icon";

/*
 * Grey placeholder shapes shown while a page waits for the network, so screens keep their layout
 * instead of sitting blank. The shimmer is a CSS animation (.sk in globals.css) and stops when motion is off.
 */

/** One placeholder bar or block. Size it with Tailwind classes. */
export function Sk({ className = "" }: { className?: string }) {
  return <span aria-hidden className={`sk block rounded-full ${className}`} />;
}

/** Screen-reader label for a group of placeholders. */
function Busy({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return <div role="status" aria-busy="true" aria-label={label} className={className}>{children}</div>;
}

/** A post card: avatar, name, two lines of text, the action row. */
export function PostSkeleton() {
  return (
    <div className="card space-y-3.5">
      <div className="flex items-center gap-3">
        <Sk className="h-11 w-11 shrink-0" />
        <div className="flex-1 space-y-2"><Sk className="h-3.5 w-2/5" /><Sk className="h-3 w-1/4" /></div>
      </div>
      <div className="space-y-2"><Sk className="h-3.5 w-full" /><Sk className="h-3.5 w-11/12" /><Sk className="h-3.5 w-3/5" /></div>
      <div className="flex gap-2"><Sk className="h-10 w-16" /><Sk className="h-10 w-24" /><Sk className="h-10 w-12" /></div>
    </div>
  );
}

/** A list row: avatar plus two lines, optionally a button on the right. */
export function RowSkeleton({ button = true }: { button?: boolean }) {
  return (
    <div className="flex items-center gap-3 py-2">
      <Sk className="h-11 w-11 shrink-0" />
      <div className="flex-1 space-y-2"><Sk className="h-3.5 w-1/2" /><Sk className="h-3 w-1/3" /></div>
      {button && <Sk className="h-10 w-20 shrink-0" />}
    </div>
  );
}

/** A plain card with a tile, a title and two lines (jobs, events, rooms, circles, library items). */
export function TileSkeleton() {
  return (
    <div className="card flex gap-3.5">
      <Sk className="h-16 w-14 shrink-0 !rounded-2xl" />
      <div className="flex-1 space-y-2.5 pt-1"><Sk className="h-4 w-3/5" /><Sk className="h-3 w-4/5" /><Sk className="h-3 w-2/5" /></div>
    </div>
  );
}

export function PostsLoading({ n = 3 }: { n?: number }) {
  return <Busy label="Loading posts" className="space-y-3">{Array.from({ length: n }, (_, i) => <PostSkeleton key={i} />)}</Busy>;
}
export function RowsLoading({ n = 4, card = true, button = true, label = "Loading" }: { n?: number; card?: boolean; button?: boolean; label?: string }) {
  return <Busy label={label} className={card ? "card !py-2" : ""}>{Array.from({ length: n }, (_, i) => <RowSkeleton key={i} button={button} />)}</Busy>;
}
export function TilesLoading({ n = 3, label = "Loading" }: { n?: number; label?: string }) {
  return <Busy label={label} className="space-y-3">{Array.from({ length: n }, (_, i) => <TileSkeleton key={i} />)}</Busy>;
}

/** A detail page (a post, a job, an event, a profile): header block then a body card. */
export function DetailLoading({ label = "Loading" }: { label?: string }) {
  return (
    <Busy label={label} className="space-y-3">
      <div className="card space-y-3">
        <div className="flex items-center gap-3"><Sk className="h-16 w-16 shrink-0" /><div className="flex-1 space-y-2"><Sk className="h-5 w-1/2" /><Sk className="h-3.5 w-1/3" /></div></div>
        <Sk className="h-3.5 w-full" /><Sk className="h-3.5 w-4/5" />
      </div>
      <div className="card space-y-2.5"><Sk className="h-3.5 w-full" /><Sk className="h-3.5 w-11/12" /><Sk className="h-3.5 w-2/3" /></div>
    </Busy>
  );
}

/** First load of the signed-in app: the shell's outline with placeholder posts, instead of a line of text. */
export function AppLoading() {
  return (
    <Busy label="Loading PsyHuddle" className="mx-auto min-h-screen max-w-7xl md:grid md:grid-cols-[84px_1fr] lg:grid-cols-[250px_1fr]">
      <aside className="hidden flex-col gap-3 border-r border-mist px-3 py-5 md:flex">
        <Sk className="mb-4 h-10 w-10 !rounded-xl lg:w-40" />
        {Array.from({ length: 8 }, (_, i) => <Sk key={i} className="h-11 w-11 lg:w-full" />)}
      </aside>
      <div className="min-w-0">
        <div className="flex items-center gap-2 px-4 py-2 md:hidden"><Sk className="h-8 w-8 !rounded-xl" /><Sk className="ml-auto h-11 w-24 !rounded-2xl" /><Sk className="h-11 w-11 !rounded-2xl" /><Sk className="h-11 w-11 !rounded-2xl" /><Sk className="h-10 w-10" /></div>
        <div className="mx-auto max-w-2xl space-y-3 px-4 py-3 sm:px-5 md:py-5">
          <div className="card flex items-center gap-3"><Sk className="h-10 w-10 shrink-0" /><Sk className="h-11 flex-1" /></div>
          <PostSkeleton /><PostSkeleton />
        </div>
      </div>
    </Busy>
  );
}

type Action = { label: string; href?: string; onClick?: () => void; icon?: string };

/**
 * An empty screen with one clear next step. Keeps the "card py-10 text-center" classes so it gets the
 * doodle corners from globals.css.
 */
export function EmptyState({ icon, title, text, action, more, tone = "brand", className = "" }: {
  icon: string; title: React.ReactNode; text?: React.ReactNode; action?: Action; more?: Action; tone?: "brand" | "soft" | "coral"; className?: string;
}) {
  const tint = tone === "coral" ? "bg-accent text-onaccent" : tone === "soft" ? "bg-soft text-brandink" : "bg-brand text-onbrand";
  const btn = (a: Action, primary: boolean) => {
    const cls = `${primary ? "btn-primary" : "btn-ghost"} px-6`;
    const inner = <>{a.icon && <Icon name={a.icon} size={18} />}{a.label}</>;
    return a.href ? <Link href={a.href} data-haptic="tick" className={cls}>{inner}</Link> : <button type="button" data-haptic="tick" className={cls} onClick={a.onClick}>{inner}</button>;
  };
  return (
    <div className={`card py-10 text-center ${className}`}>
      <div className={`mx-auto mb-3 grid h-14 w-14 place-items-center rounded-full ${tint}`}><Icon name={icon} size={26} /></div>
      <div className="font-bold">{title}</div>
      {text && <p className="muted mx-auto mt-1 max-w-sm">{text}</p>}
      {(action || more) && <div className="mt-4 flex flex-wrap justify-center gap-2">{action && btn(action, true)}{more && btn(more, false)}</div>}
    </div>
  );
}
