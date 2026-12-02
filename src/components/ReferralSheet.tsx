"use client";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { Icon } from "./Icon";
import { friendlyError, toast } from "@/lib/toast";
import { displayName, type Profile } from "@/lib/types";

export type SheetMode = "accepted" | "declined" | "completed" | "thanks";

export const DECLINE_REASONS: [string, string][] = [
  ["not_taking_clients", "Not taking new clients right now"],
  ["outside_expertise", "Outside my area of practice"],
  ["location_or_mode", "Location or session mode doesn't fit"],
  ["language", "Language doesn't fit"],
  ["other", "Other reason"],
];
export const declineReason = (k: string | null) => DECLINE_REASONS.find(([v]) => v === k)?.[1] || null;

const MAX = 300;
const IDEAS: Record<SheetMode, string[]> = {
  accepted: ["Thank you for thinking of me!", "Happy to help. Please share my details with the client."],
  declined: ["Sorry I can't take this one.", "You could try the referral directory for someone nearby."],
  completed: ["Thanks again for the referral.", "It was good working on this together."],
  thanks: ["Thank you for taking this on!", "Grateful for your help with this referral.", "Thanks, the client was relieved to hear back."],
};
const TEXT: Record<SheetMode, { title: string; label: string; button: string; done: string }> = {
  accepted: { title: "Accept referral", label: "Note to the referrer (optional)", button: "Accept referral", done: "Referral accepted" },
  declined: { title: "Decline referral", label: "Add a note (optional)", button: "Decline referral", done: "Referral declined" },
  completed: { title: "Mark completed", label: "Note to the referrer (optional)", button: "Mark completed", done: "Marked completed" },
  thanks: { title: "Say thanks", label: "Your thank-you note", button: "Send thank-you", done: "Thank-you sent" },
};

// Our own database messages ("You've already sent a thank-you…") are written for members, so show them as they are.
const errorText = (e: { message?: string; code?: string }, what: string) =>
  e.code === "P0001" && !e.message?.startsWith("PH_GUIDELINES") ? e.message! : friendlyError(e, what);

/** Bottom sheet for answering a referral (psychologist) or thanking for one (referrer). */
export function ReferralSheet({ id, mode, other, onClose, onDone }: { id: string; mode: SheetMode; other: Profile; onClose: () => void; onDone: () => void }) {
  const t = TEXT[mode];
  const [reason, setReason] = useState(mode === "declined" ? "" : "none");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const ready = !busy && reason !== "" && (mode !== "thanks" || note.trim() !== "");
  const send = async () => {
    setBusy(true); setErr("");
    const { error } = mode === "thanks"
      ? await sb().rpc("thank_referral", { ref_id: id, note })
      : await sb().rpc("respond_referral", { ref_id: id, new_status: mode, reason: mode === "declined" ? reason : null, note });
    setBusy(false);
    if (error) { const m = errorText(error, mode === "thanks" ? "send your thank-you" : "save your answer"); setErr(m); toast.error(m); return; }
    toast.ok(t.done, mode === "thanks" ? `${displayName(other)} will see your note.` : `${displayName(other)} has been told.`);
    onDone(); onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label={t.title} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-3xl bg-surface shadow-lg sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-mist px-5 py-3">
          <h2 className="font-bold">{t.title}</h2>
          <button className="ml-auto grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink" aria-label="Close" onClick={onClose}><Icon name="x" size={20} /></button>
        </div>
        <div className="space-y-4 p-5">
          {mode === "thanks"
            ? <p className="muted">{displayName(other)} accepted your referral. Send them a short thank-you. You can do this once.</p>
            : <p className="muted">{displayName(other)} will be notified{mode === "declined" ? " with the reason you pick" : ""}.</p>}
          {mode === "declined" && (
            <div>
              <div className="label">Reason</div>
              <div className="flex flex-wrap gap-2">
                {DECLINE_REASONS.map(([k, l]) => (
                  <button key={k} type="button" aria-pressed={reason === k} className={reason === k ? "chip-on" : "chip-off"} onClick={() => setReason(k)}>{l}</button>
                ))}
              </div>
            </div>
          )}
          <div>
            <label className="label" htmlFor="ref-note">{t.label}</label>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {IDEAS[mode].map((x) => (
                <button key={x} type="button" className="rounded-2xl bg-soft px-3 py-1 text-left text-[0.8125rem] font-semibold text-ink2 hover:brightness-95" onClick={() => setNote(x)}>{x}</button>
              ))}
            </div>
            <textarea id="ref-note" className="input min-h-20" maxLength={MAX} value={note} onChange={(e) => setNote(e.target.value)}
              placeholder={mode === "thanks" ? "Write a short thank-you" : "Write a short note"} />
            <div className="mt-1 flex justify-between text-xs text-muted"><span>No client names or contact details here.</span><span>{note.length}/{MAX}</span></div>
          </div>
          {err && <p className="text-sm text-danger">{err}</p>}
          <div className="flex gap-2">
            <button type="button" className="btn-ghost flex-1" onClick={onClose}>Cancel</button>
            <button type="button" data-haptic={mode === "declined" ? undefined : "send"} className="btn-primary flex-1" disabled={!ready} onClick={send}>{busy ? "Saving…" : t.button}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
