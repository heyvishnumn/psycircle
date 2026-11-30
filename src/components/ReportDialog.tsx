"use client";
import { useState } from "react";
import { sb } from "@/lib/supabase";
import { REPORT_REASONS } from "@/lib/types";
import { useAuth } from "./Auth";

export function ReportDialog({ userId, postId, initialText = "", onClose }: { userId: string; postId?: string; initialText?: string; onClose: () => void }) {
  const { me } = useAuth();
  const [reason, setReason] = useState(REPORT_REASONS[0]);
  const [desc, setDesc] = useState(initialText);
  const [block, setBlock] = useState(false);
  const [msg, setMsg] = useState("");
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 backdrop-blur-sm p-4" onClick={onClose}>
      <div className="card w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        {msg ? (
          <><p>{msg}</p><button className="btn-primary mt-4 w-full" onClick={onClose}>Close</button></>
        ) : (
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault();
            const { error } = await sb().from("reports").insert({ reporter: me!.id, reported: userId, reason, description: desc, post_id: postId || null });
            if (block) await sb().from("blocks").insert({ blocker: me!.id, blocked: userId });
            setMsg(error ? (error.code === "23505" ? "You've already reported this member. Our team is reviewing it." : error.message) : "Thanks. Your report was sent to the PsyHuddle team. The member won't see who reported them.");
          }}>
            <h2 className="font-serif text-xl font-semibold">Report member</h2>
            <div><label className="label">Reason</label><select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>{REPORT_REASONS.map((r) => <option key={r}>{r}</option>)}</select></div>
            <div><label className="label">What happened?</label><textarea required minLength={10} className="input min-h-24" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="Please describe it in a sentence or two" /></div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={block} onChange={(e) => setBlock(e.target.checked)} /> Also block this member</label>
            <div className="flex gap-2"><button type="button" className="btn-ghost flex-1" onClick={onClose}>Cancel</button><button className="btn-primary flex-1">Send report</button></div>
          </form>
        )}
      </div>
    </div>
  );
}
