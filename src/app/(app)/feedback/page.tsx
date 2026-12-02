"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { sb } from "@/lib/supabase";
import { friendlyError, toast } from "@/lib/toast";
import { useAuth } from "@/components/Auth";
import { Icon } from "@/components/Icon";
import { deviceSummary, FEEDBACK_CATEGORIES, FEEDBACK_LABEL, type Feedback, type FeedbackCategory } from "@/lib/feedback";
import { timeAgo } from "@/lib/types";

const STATUS_TEXT: Record<Feedback["status"], string> = { new: "Sent", seen: "Seen by the team", resolved: "Resolved" };

function FeedbackForm() {
  const { me } = useAuth();
  const params = useSearchParams();
  const [page, setPage] = useState("");
  const [device, setDevice] = useState("");
  const [category, setCategory] = useState<FeedbackCategory>("problem");
  const [message, setMessage] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [mine, setMine] = useState<Feedback[]>([]);

  useEffect(() => {
    // The page they came from: passed by the menu link, or the previous page in this app.
    const from = params.get("from");
    let ref = "";
    try { if (document.referrer && new URL(document.referrer).origin === location.origin) ref = new URL(document.referrer).pathname; } catch { /* ignore */ }
    setPage((from && from.startsWith("/") ? from : ref).slice(0, 300));
    setDevice(deviceSummary());
  }, [params]);

  const loadMine = () => sb().from("feedback").select("*").eq("user_id", me!.id).order("created_at", { ascending: false }).limit(20)
    .then(({ data }: { data: Feedback[] | null }) => setMine(data || []));
  useEffect(() => { loadMine(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (f: File | null) => {
    setError("");
    if (f && !f.type.startsWith("image/")) { setError("Please choose an image (a screenshot)."); return; }
    if (f && f.size > 5 * 1024 * 1024) { setError("That image is over 5 MB. Please crop it or pick a smaller one."); return; }
    setFile(f);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(f ? URL.createObjectURL(f) : "");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setError("");
    let screenshot_path: string | null = null;
    if (file) {
      const ext = (file.name.split(".").pop() || "png").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "png";
      const path = `${me!.id}/${crypto.randomUUID()}.${ext}`;
      const { error: upErr } = await sb().storage.from("feedback").upload(path, file, { contentType: file.type || "image/png" });
      if (upErr) { setBusy(false); setError(`The screenshot couldn't be uploaded (${upErr.message}). You can send without it.`); return; }
      screenshot_path = path;
    }
    const { error: err } = await sb().from("feedback").insert({ user_id: me!.id, category, message: message.trim(), screenshot_path, page: page || null, device: device || null });
    setBusy(false);
    if (err) { const m = friendlyError(err, "send your feedback"); setError(m); toast.error(m); return; }
    toast.ok("Thanks, your feedback was sent");
    setSent(true); setMessage(""); pick(null); loadMine();
  };

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="h1">Report a problem or give feedback</h1>
      {sent ? (
        <div className="card space-y-3">
          <div className="flex items-center gap-2 font-bold"><span className="grid h-8 w-8 place-items-center rounded-full bg-brand text-onbrand"><Icon name="check" size={18} /></span>Thank you, it reached the PsyHuddle team.</div>
          <p className="muted">We read every note during the pilot. You&apos;ll see below when it has been seen or fixed.</p>
          <div className="flex gap-2"><button className="btn-ghost flex-1" onClick={() => setSent(false)}>Send another</button>{page && <Link href={page} className="btn-primary flex-1">Back to where I was</Link>}</div>
        </div>
      ) : (
        <form className="card space-y-4" onSubmit={submit}>
          <p className="muted">Tell us what went wrong or what would make PsyHuddle better. Please don&apos;t include anything that could identify a client.</p>
          <div>
            <div className="label">What is it about?</div>
            <div className="flex flex-wrap gap-2">
              {FEEDBACK_CATEGORIES.map(([k, l]) => (
                <button type="button" key={k} aria-pressed={category === k} onClick={() => setCategory(k)} className={category === k ? "chip-on" : "chip-off"}>{l}</button>
              ))}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="fb-msg">{category === "problem" ? "What happened, and what did you expect?" : "Tell us more"}</label>
            <textarea id="fb-msg" required minLength={5} maxLength={4000} className="input min-h-32" value={message} onChange={(e) => setMessage(e.target.value)}
              placeholder={category === "problem" ? "For example: I tapped Raise hand in a room and nothing happened." : "A sentence or two is plenty."} />
          </div>
          <div>
            <div className="label">Screenshot (optional)</div>
            {preview ? (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={preview} alt="Your screenshot" className="h-24 w-auto max-w-[50%] rounded-xl border border-mist object-cover" />
                <button type="button" className="btn-ghost !py-1.5 text-sm" onClick={() => pick(null)}>Remove</button>
              </div>
            ) : (
              <label className="btn-ghost cursor-pointer"><Icon name="camera" size={18} />Add a screenshot
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => pick(e.target.files?.[0] || null)} /></label>
            )}
            <p className="mt-1.5 text-[0.8125rem] text-muted">Only the PsyHuddle team can see it.</p>
          </div>
          <details className="rounded-2xl bg-soft px-4 py-3 text-[0.8125rem] text-muted">
            <summary className="cursor-pointer font-semibold text-ink">Sent along automatically</summary>
            <div className="mt-2 space-y-1"><div>Page: {page || "not known"}</div><div>Device: {device || "not known"}</div>
              <div>Plus your name, so we can follow up. Nothing else from your account is attached.</div></div>
          </details>
          {error && <p className="text-sm text-danger">{error}</p>}
          <button className="btn-primary w-full" data-haptic="send" disabled={busy || message.trim().length < 5}>{busy ? "Sending…" : "Send to the team"}</button>
        </form>
      )}
      {mine.length > 0 && (
        <div className="space-y-2">
          <div className="sec">Your earlier notes</div>
          {mine.map((f) => (
            <div key={f.id} className="card space-y-1 py-3">
              <div className="flex flex-wrap items-center gap-2 text-[0.8125rem] text-muted"><b className="text-ink">{FEEDBACK_LABEL[f.category]}</b> · {timeAgo(f.created_at)}
                <span className={`ml-auto rounded-full px-2.5 py-0.5 text-xs font-bold ${f.status === "resolved" ? "bg-brand text-onbrand" : f.status === "seen" ? "bg-c2 text-ink" : "bg-soft text-ink"}`}>{STATUS_TEXT[f.status]}</span></div>
              <p className="line-clamp-3 whitespace-pre-wrap text-sm">{f.message}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function FeedbackPage() {
  return <Suspense fallback={null}><FeedbackForm /></Suspense>;
}
