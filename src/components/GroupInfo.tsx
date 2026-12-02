"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { sb } from "@/lib/supabase";
import { guidelinesError } from "@/lib/guidelines";
import { Avatar } from "./Avatar";
import { Badge } from "./Badge";
import { Icon } from "./Icon";
import { displayName, type Profile } from "@/lib/types";

export type GroupMember = { user_id: string; is_admin: boolean; profiles: Profile };
export type GroupConv = { id: string; is_group: boolean; title: string | null; description?: string | null; members_visible?: boolean };

/** Group info: name, optional description, who's in the group. Admins can rename, edit the description,
 *  hide the member list from members, and remove people. Everyone can leave. */
export function GroupInfo({ conv, members, meId, total, circleId, onClose, onChanged, onLeave }: {
  conv: GroupConv; members: GroupMember[]; meId: string; total: number | null; circleId: string | null;
  onClose: () => void; onChanged: () => void; onLeave: () => void;
}) {
  const iAmAdmin = members.some((m) => m.user_id === meId && m.is_admin);
  const visible = conv.members_visible !== false;
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(conv.title || "");
  const [about, setAbout] = useState(conv.description || "");
  const [show, setShow] = useState(visible);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [removing, setRemoving] = useState<GroupMember | null>(null);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const save = async (next: { title: string; about: string; show: boolean }) => {
    setBusy(true); setErr("");
    const { error } = await sb().rpc("update_group", { conv: conv.id, p_title: next.title, p_description: next.about, p_members_visible: next.show });
    setBusy(false);
    if (error) { setErr(guidelinesError(error) || (error.message.includes("function") ? "Group settings aren't switched on yet. Please try again later." : error.message)); return false; }
    onChanged(); return true;
  };

  const sorted = [...members].sort((a, b) => Number(b.is_admin) - Number(a.is_admin) || (a.user_id === meId ? -1 : b.user_id === meId ? 1 : 0) || a.profiles.full_name.localeCompare(b.profiles.full_name));
  const count = total ?? members.length;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div role="dialog" aria-label="Group info" className="flex max-h-[88dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-surface shadow-lg sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center border-b border-mist px-5 py-3">
          <h2 className="font-bold">Group info</h2>
          <button className="ml-auto grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-cream hover:text-ink" aria-label="Close" onClick={onClose}><Icon name="x" size={20} /></button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {!editing ? (
            <div className="px-5 pb-4 pt-5 text-center">
              <div className="mx-auto grid h-20 w-20 place-items-center rounded-[26px] bg-c2 text-3xl font-extrabold text-ink">{(conv.title || "G")[0]}</div>
              <h3 className="mt-3 font-display text-2xl font-extrabold tracking-tight">{conv.title || "Group"}</h3>
              <p className="text-sm text-muted">Group · {count} {count === 1 ? "member" : "members"}</p>
              {conv.description ? <p className="mx-auto mt-3 max-w-sm whitespace-pre-wrap rounded-2xl bg-soft px-4 py-3 text-left text-[0.9375rem] leading-snug">{conv.description}</p>
                : iAmAdmin && !circleId ? <button className="mt-3 text-sm font-bold text-brandink" onClick={() => setEditing(true)}>+ Add a group description</button> : null}
              {iAmAdmin && !circleId && <button className="btn-ghost mt-4 min-h-10 py-2 text-sm" onClick={() => setEditing(true)}><Icon name="edit" size={16} /> Edit group info</button>}
              {circleId && <p className="mx-auto mt-3 max-w-sm rounded-2xl bg-soft px-4 py-3 text-left text-sm text-muted">This is a supervision circle&apos;s chat. Rename it and manage members from the <Link href={`/circles/${circleId}`} className="font-bold text-brandink">circle page</Link>.</p>}
            </div>
          ) : (
            <form className="space-y-4 px-5 py-5" onSubmit={async (e) => { e.preventDefault(); if (await save({ title, about, show })) setEditing(false); }}>
              <div>
                <label className="label" htmlFor="g-name">Group name</label>
                <input id="g-name" className="input" maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
              </div>
              <div>
                <label className="label" htmlFor="g-about">Description <span className="font-semibold normal-case tracking-normal">(optional)</span></label>
                <textarea id="g-about" className="input min-h-[96px] resize-y" maxLength={500} placeholder="What is this group for? Any ground rules?" value={about} onChange={(e) => setAbout(e.target.value)} />
                <div className="mt-1 text-right text-xs text-muted">{about.length}/500</div>
              </div>
              <div className="flex gap-2">
                <button type="button" className="btn-ghost flex-1" onClick={() => { setEditing(false); setTitle(conv.title || ""); setAbout(conv.description || ""); setErr(""); }}>Cancel</button>
                <button className="btn-primary flex-1" disabled={busy || !title.trim()}>{busy ? "Saving…" : "Save"}</button>
              </div>
            </form>
          )}
          {err && <p className="px-5 pb-2 text-sm text-danger">{err}</p>}

          {iAmAdmin && (
            <label className="mx-4 mb-2 flex items-center justify-between gap-3 rounded-2xl bg-soft px-4 py-3 text-[0.9375rem]">
              <span><span className="font-bold">Members can see who&apos;s in the group</span><span className="block text-[0.8125rem] text-muted">When off, members see only you and other admins. Names still show on messages.</span></span>
              <input type="checkbox" role="switch" checked={show} disabled={busy} onChange={async (e) => {
                const v = e.target.checked; setShow(v);
                if (!(await save({ title: conv.title || "", about: conv.description || "", show: v }))) setShow(!v);
              }} />
            </label>
          )}

          <div className="px-5 pb-1 pt-3 text-[0.8125rem] font-bold uppercase tracking-wide text-muted">{visible || iAmAdmin ? `${count} members` : "Members"}</div>
          {!visible && !iAmAdmin && <p className="mx-5 mb-2 rounded-2xl bg-soft px-4 py-3 text-sm text-muted">The group admin has hidden the member list. You can see yourself and the admins.</p>}
          <div className="divide-y divide-mist/70 px-2 pb-2">
            {sorted.map((m) => (
              <div key={m.user_id} className="flex items-center gap-3 rounded-2xl px-3 py-2.5">
                <Link href={`/u/${m.profiles.username}`} className="flex min-w-0 flex-1 items-center gap-3" onClick={onClose}>
                  <Avatar p={m.profiles} size={40} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 truncate text-sm font-semibold">{m.user_id === meId ? "You" : displayName(m.profiles)} <Badge role={m.profiles.role} team={m.profiles.team_title} /></div>
                    {m.profiles.headline && <div className="truncate text-xs text-muted">{m.profiles.headline}</div>}
                  </div>
                </Link>
                {m.is_admin && <span className="shrink-0 rounded-full bg-soft px-2.5 py-1 text-xs font-bold text-brandink">Admin</span>}
                {iAmAdmin && !circleId && m.user_id !== meId && (
                  <button className="shrink-0 rounded-full px-3 py-1.5 text-xs font-bold text-accentink hover:bg-c2" onClick={() => setRemoving(m)}>Remove</button>
                )}
              </div>
            ))}
          </div>
          <div className="border-t border-mist p-4">
            <button className="btn w-full text-accentink hover:bg-c2" onClick={onLeave}>Leave group</button>
          </div>
        </div>
      </div>

      {removing && (
        <div className="fixed inset-0 z-[60] grid place-items-center bg-black/40 p-6" onClick={(e) => { e.stopPropagation(); setRemoving(null); }}>
          <div role="alertdialog" aria-label="Remove member" className="w-full max-w-xs rounded-3xl bg-surface p-5 text-center shadow-lg" onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-center"><Avatar p={removing.profiles} size={56} /></div>
            <p className="mt-3 font-bold">Remove {displayName(removing.profiles)} from &ldquo;{conv.title}&rdquo;?</p>
            <p className="mt-1 text-sm text-muted">They&apos;ll get a notification and won&apos;t see this chat any more.</p>
            <div className="mt-4 flex gap-2">
              <button className="btn-ghost flex-1" onClick={() => setRemoving(null)}>Cancel</button>
              <button className="btn-coral flex-1" disabled={busy} onClick={async () => {
                setBusy(true); setErr("");
                const { error } = await sb().rpc("remove_group_member", { conv: conv.id, uid: removing.user_id });
                setBusy(false); setRemoving(null);
                if (error) setErr(error.message.includes("function") ? "Removing people isn't switched on yet. Please try again later." : error.message); else onChanged();
              }}>Remove</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
