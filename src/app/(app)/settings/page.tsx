"use client";
import { setTextPref, setThemePref, textPref, themePref, type TextPref, type ThemePref } from "@/lib/appearance";
import { TOUR_EVENT } from "@/components/Tour";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { enablePush, disablePush, pushStatus } from "@/lib/push";
import { buzz, canVibrate, hapticsOn, isIOS, setHaptics, setMotion } from "@/lib/haptics";
import { isStandalone, openInstall } from "@/lib/install";
import { useAuth } from "@/components/Auth";
import { PersonRow } from "@/components/PersonRow";
import { Icon } from "@/components/Icon";
import type { Profile } from "@/lib/types";

export default function Settings() {
  const { me, reload } = useAuth();
  const [blocked, setBlocked] = useState<Profile[]>([]);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const loadBlocks = () => sb().from("blocks").select("p:profiles!blocks_blocked_fkey(*)").eq("blocker", me!.id).then(({ data }: { data: { p: Profile }[] | null }) => setBlocked((data || []).map((b) => b.p)));
  useEffect(() => { loadBlocks(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const [alerts, setAlerts] = useState("");
  const [sample, setSample] = useState("");
  const sendSample = async () => {
    setSample("Sending…");
    const { data: { session } } = await sb().auth.getSession();
    const res = await fetch("/api/email-digest/sample", { method: "POST", headers: { authorization: `Bearer ${session?.access_token || ""}` } }).catch(() => null);
    const j = res ? await res.json().catch(() => ({})) : {};
    setSample(res?.ok ? `Sent to ${j.email}. It can take a minute, and may land in spam the first time.` : j.error || "Couldn't send it. Please try again.");
  };
  useEffect(() => { pushStatus().then((st) => setAlerts(st === "on" ? "On" : "")); }, []);
  // Feel and motion are saved on this device only.
  const [vibe, setVibe] = useState(true);
  const [motion, setMotionState] = useState(true);
  const [vibeOk, setVibeOk] = useState(true);
  const [iphone, setIphone] = useState(false);
  const [installed, setInstalled] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [theme, setTheme] = useState<ThemePref>("light");
  const [text, setText] = useState<TextPref>("m");
  useEffect(() => {
    setTheme(themePref()); setText(textPref());
    setVibe(hapticsOn()); setVibeOk(canVibrate()); setIphone(isIOS()); setInstalled(isStandalone());
    try { setMotionState(localStorage.getItem("psy_motion") !== "off"); } catch { /* ignore */ }
    setReduced(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false);
  }, []);
  const toggle = async (k: "email_notifications" | "consent_marketing" | "show_last_seen" | "email_digest", val: boolean) => { await sb().from("profiles").update({ [k]: val }).eq("id", me!.id); reload(); };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="h1">Settings</h1>
      <Link href="/feedback?from=/settings" className="card flex items-center gap-3 hover:brightness-[0.98]">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand text-onbrand"><Icon name="flag" size={20} /></span>
        <span className="min-w-0 flex-1"><span className="block font-bold">Report a problem or give feedback</span><span className="block text-[0.8125rem] text-muted">Goes straight to the PsyHuddle team during the pilot.</span></span>
        <Icon name="back" size={18} className="rotate-180 text-muted" />
      </Link>
      {!installed && (
        <button type="button" onClick={openInstall} className="card flex w-full items-center gap-3 text-left hover:brightness-[0.98]">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-accent text-onaccent"><Icon name="download" size={20} /></span>
          <span className="min-w-0 flex-1"><span className="block font-bold">Install the PsyHuddle app</span><span className="block text-[0.8125rem] text-muted">Open it from your home screen and get alerts like any other app.</span></span>
          <Icon name="back" size={18} className="rotate-180 text-muted" />
        </button>
      )}
      <div className="card space-y-3">
        <div className="label">Notifications</div>
        <label className="flex items-center justify-between gap-3 text-[0.9375rem]"><span>Email me about connection requests, referrals and invites <span className="text-[0.8125rem] text-muted">(coming soon, in-app notifications work now)</span></span><input type="checkbox" role="switch" checked={me!.email_notifications} onChange={(e) => toggle("email_notifications", e.target.checked)} /></label>
        <label className="flex items-center justify-between gap-3 text-[0.9375rem]"><span>Show when I&apos;m online and last seen <span className="block text-[0.8125rem] text-muted">Only your connections see it. If you turn it off, you won&apos;t see theirs either.</span></span><input type="checkbox" role="switch" checked={me!.show_last_seen ?? true} onChange={(e) => toggle("show_last_seen", e.target.checked)} /></label>
        <div className="flex items-center justify-between gap-3 text-[0.9375rem]"><span>Push notifications on this device <span className="block text-[0.8125rem] text-muted">New messages, connection requests, referrals, room invites and comments, even when the app is closed.</span></span>
          {alerts === "On"
            ? <button type="button" className="btn-ghost shrink-0 !py-1.5 text-xs" onClick={async () => { await disablePush(); setAlerts(""); }}>On · turn off</button>
            : <button type="button" className="btn-primary shrink-0 !py-1.5 text-xs" onClick={async () => setAlerts(await enablePush(me!.id))}>Turn on</button>}</div>
        {alerts && alerts !== "On" && <p className="text-xs text-danger">{alerts}</p>}
        <label className="flex items-center justify-between gap-3 text-[0.9375rem]"><span>Weekly email digest <span className="block text-[0.8125rem] text-muted">Every Monday morning: new posts in topics you follow, upcoming rooms, events and new openings. Skipped when there&apos;s nothing new.</span></span><input type="checkbox" role="switch" checked={me!.email_digest ?? true} onChange={(e) => toggle("email_digest", e.target.checked)} /></label>
        {(me!.email_digest ?? true) && <div className="-mt-1 text-[0.8125rem]"><button type="button" className="font-semibold text-brandink underline" onClick={sendSample}>Email me a sample now</button>{sample && <span className="block text-muted">{sample}</span>}</div>}
        <label className="flex items-center justify-between gap-3 text-[0.9375rem]">Occasional community event emails<input type="checkbox" role="switch" checked={me!.consent_marketing} onChange={(e) => toggle("consent_marketing", e.target.checked)} /></label>
      </div>
      <Link href="/wellbeing" className="card flex items-center gap-3 hover:brightness-[0.98]">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-c2 text-[#7A2A14]"><Icon name="heart" size={20} /></span>
        <span className="min-w-0 flex-1"><span className="block font-bold">Your wellbeing</span><span className="block text-[0.8125rem] text-muted">Private daily check-in, peer support and helplines. Turn the check-in on or off here.</span></span>
        <Icon name="back" size={18} className="rotate-180 text-muted" />
      </Link>
      <div className="card space-y-4">
        <div className="label">Appearance</div>
        <fieldset>
          <legend className="text-[0.9375rem]">Theme <span className="block text-[0.8125rem] text-muted">Bright is the default. Dark is easier on the eyes late at night.</span></legend>
          <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label="Theme">
            {([["light", "Bright", "sun"], ["dark", "Dark", "moon"], ["system", "Match my device", "phone"]] as [ThemePref, string, string][]).map(([k, l, ic]) => (
              <button key={k} type="button" role="radio" aria-checked={theme === k} data-haptic="tick" onClick={() => { setThemePref(k); setTheme(k); }} className={`${theme === k ? "chip-on" : "chip-off"} gap-1.5`}>
                {ic === "phone" ? <Icon name="settings" size={17} /> : <Icon name={ic} size={17} />}{l}
              </button>
            ))}
          </div>
        </fieldset>
        <fieldset>
          <legend className="text-[0.9375rem]">Text size <span className="block text-[0.8125rem] text-muted">Makes words bigger on every page of the app, on this device.</span></legend>
          <div className="mt-2 flex flex-wrap items-end gap-2" role="radiogroup" aria-label="Text size">
            {([["m", "Standard", "1rem"], ["l", "Large", "1.125rem"], ["xl", "Larger", "1.25rem"]] as [TextPref, string, string][]).map(([k, l, fs]) => (
              <button key={k} type="button" role="radio" aria-checked={text === k} data-haptic="tick" onClick={() => { setTextPref(k); setText(k); }} className={`${text === k ? "chip-on" : "chip-off"} gap-1.5`}>
                <span aria-hidden className="font-display font-extrabold leading-none" style={{ fontSize: fs }}>Aa</span>{l}
              </button>
            ))}
          </div>
        </fieldset>
      </div>
      <div className="card space-y-3">
        <div className="label">Feel and motion</div>
        <label className="flex items-center justify-between gap-3 text-[0.9375rem]"><span>Vibrate on taps <span className="block text-[0.8125rem] text-muted">{vibeOk ? "A short buzz when you like, send, join a room or raise your hand." : iphone ? "A light tap on iPhones with iOS 18 or newer, plus a small glow on the button." : "This phone or browser can't vibrate, so buttons give a small glow instead."}</span></span>
          <input type="checkbox" role="switch" checked={vibe} onChange={(e) => { setHaptics(e.target.checked); setVibe(e.target.checked); if (e.target.checked) buzz("tick", e.target); }} /></label>
        <label className="flex items-center justify-between gap-3 text-[0.9375rem]"><span>Animations <span className="block text-[0.8125rem] text-muted">{reduced ? "Your device is set to reduce motion, so animations stay off." : "Moving and bouncing effects. Turn off for a calmer, still screen."}</span></span>
          <input type="checkbox" role="switch" checked={motion && !reduced} disabled={reduced} onChange={(e) => { setMotion(e.target.checked); setMotionState(e.target.checked); }} /></label>
      </div>
      <button type="button" onClick={() => window.dispatchEvent(new Event(TOUR_EVENT))} className="card flex w-full items-center gap-3 text-left hover:brightness-[0.98]">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-2xl bg-brand text-onbrand"><Icon name="compass" size={20} /></span>
        <span className="min-w-0 flex-1"><span className="block font-bold">Take the welcome tour again</span><span className="block text-[0.8125rem] text-muted">Three quick cards on Rooms, Referrals and Circles.</span></span>
        <Icon name="back" size={18} className="rotate-180 text-muted" />
      </button>
      <div className="card space-y-3">
        <div className="label">Password</div>
        <div className="flex gap-2"><input className="input" type="password" placeholder="New password (8+ characters)" value={pw} onChange={(e) => setPw(e.target.value)} />
          <button className="btn-primary" disabled={pw.length < 8} onClick={async () => { const { error } = await sb().auth.updateUser({ password: pw }); setMsg(error ? error.message : "Password updated."); setPw(""); }}>Update</button></div>
        {msg && <p className="text-sm">{msg}</p>}
      </div>
      <div className="card">
        <div className="label">Blocked members</div>
        {blocked.length === 0 && <p className="muted">You haven&apos;t blocked anyone.</p>}
        {blocked.map((p) => <PersonRow key={p.id} p={p} right={<button className="btn-ghost" onClick={async () => { await sb().from("blocks").delete().match({ blocker: me!.id, blocked: p.id }); loadBlocks(); }}>Unblock</button>} />)}
      </div>
      <div className="card space-y-3">
        <div className="label">Your data</div>
        <p className="text-sm">You agreed to our terms on {me!.consent_at ? new Date(me!.consent_at).toLocaleDateString("en-IN") : "—"}. Read the <Link href="/privacy" className="underline">privacy notice</Link> and <Link href="/guidelines" className="underline">Community guidelines</Link>.</p>
        <button className="btn-ghost" onClick={async () => {
          const { data } = await sb().rpc("export_my_data");
          // Private wellbeing check-ins (fix 033) live in their own tables only you can read: add them here.
          const [wbPrefs, wbCheckins] = await Promise.all([
            sb().from("wellbeing_prefs").select("prompts_on, snoozed_until, updated_at").eq("user_id", me!.id).maybeSingle(),
            sb().from("wellbeing_checkins").select("*").eq("user_id", me!.id).order("created_at", { ascending: false }),
          ]);
          const out = { ...(data || {}), ...(wbCheckins.error ? {} : { wellbeing: { settings: wbPrefs.data, checkins: wbCheckins.data } }) };
          const a = document.createElement("a");
          a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: "application/json" }));
          a.download = `psyhuddle-${me!.username}.json`; a.click();
        }}>Download my data</button>
        <button className="btn-ghost text-danger" onClick={async () => {
          if (prompt('This permanently deletes your account, posts, messages and connections. Type DELETE to confirm.') !== "DELETE") return;
          const { error } = await sb().rpc("delete_my_account");
          if (error) return alert(error.message);
          await sb().auth.signOut(); location.href = "/";
        }}>Delete my account</button>
      </div>
      <button className="btn-ghost w-full" onClick={async () => { await sb().auth.signOut(); location.href = "/"; }}>Sign out</button>
    </div>
  );
}
