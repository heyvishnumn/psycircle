"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { guidelinesError } from "@/lib/guidelines";
import { sb } from "@/lib/supabase";
import { useAuth } from "@/components/Auth";
import { Avatar } from "@/components/Avatar";
import { ProfileMeter } from "@/components/ProfileMeter";
import { profileCompleteness } from "@/lib/completeness";
import { checkProfile, cleanProfile, loadPhone, ProfileFields, savePhone, uploadAvatar, useDraft } from "@/components/ProfileForm";

type Job = { id?: string; title: string; organisation: string; start_date: string; end_date: string };

export default function EditProfile() {
  const { me, reload } = useAuth();
  const router = useRouter();
  const [v, set] = useDraft({ ...me! });
  const [username, setUsername] = useState(me!.username);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [newJob, setNewJob] = useState<Job | null>(null);
  const [msg, setMsg] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoMsg, setPhotoMsg] = useState("");

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadPhone(me!.id).then((ph) => set((d) => ({ ...d, ...ph }))); }, [me]);
  useEffect(() => { sb().from("work_history").select("*").eq("user_id", me!.id).order("start_date", { ascending: false }).then(({ data }: { data: Job[] | null }) => setJobs(data || [])); }, [me]);

  const nextChange = me!.username_changed_at ? new Date(new Date(me!.username_changed_at).getTime() + 14 * 864e5) : null;
  const locked = nextChange && nextChange > new Date();

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="h1">Edit profile</h1>
      <ProfileMeter c={profileCompleteness(v, { workCount: jobs.length })} />
      <div className="card space-y-4">
        <div className="flex items-center gap-3">
          <Avatar p={{ full_name: v.full_name || "", avatar_url: v.avatar_url || null }} size={64} />
          <label className={`btn-ghost cursor-pointer ${photoBusy ? "pointer-events-none opacity-50" : ""}`}>{photoBusy ? "Uploading…" : "Change photo"}<input type="file" accept="image/*" className="hidden" onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = ""; if (!f) return;
            setPhotoBusy(true); setPhotoMsg("");
            try {
              const url = await uploadAvatar(me!.id, f);
              const { error } = await sb().from("profiles").update({ avatar_url: url }).eq("id", me!.id);
              if (error) throw error;
              set({ ...v, avatar_url: url }); setPhotoMsg("Photo updated.");
            } catch (x) { setPhotoMsg((x as Error).message); }
            setPhotoBusy(false);
          }} /></label>
        </div>
        {photoMsg && <p className="text-sm text-ink/70">{photoMsg}</p>}
        <div>
          <label className="label">Username</label>
          <div className="flex items-center gap-1"><span className="text-ink/50">@</span><input className="input" disabled={!!locked} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase())} /></div>
          <p className="mt-1 text-xs text-ink/50">{locked ? `You can change it again on ${nextChange!.toLocaleDateString("en-IN")}.` : "You can change your username once every 14 days."}</p>
        </div>
        <ProfileFields v={v} set={set} />
      </div>
      <div className="card space-y-3">
        <div className="flex items-center"><div className="label mb-0">Work history</div><button className="ml-auto text-sm underline" onClick={() => setNewJob({ title: "", organisation: "", start_date: "", end_date: "" })}>+ Add job</button></div>
        {jobs.map((j) => (
          <div key={j.id} className="flex items-center gap-2 text-sm"><div className="flex-1"><b>{j.title}</b> · {j.organisation} <span className="text-ink/50">{j.start_date?.slice(0, 7)} to {j.end_date?.slice(0, 7) || "present"}</span></div>
            <button className="text-xs text-danger" onClick={async () => { await sb().from("work_history").delete().eq("id", j.id); setJobs(jobs.filter((x) => x.id !== j.id)); }}>Remove</button></div>
        ))}
        {newJob && (
          <div className="space-y-2 rounded-xl bg-cream p-3">
            <input className="input" placeholder="Job title" value={newJob.title} onChange={(e) => setNewJob({ ...newJob, title: e.target.value })} />
            <input className="input" placeholder="Organisation" value={newJob.organisation} onChange={(e) => setNewJob({ ...newJob, organisation: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <div><label className="label">Start</label><input className="input" type="date" value={newJob.start_date} onChange={(e) => setNewJob({ ...newJob, start_date: e.target.value })} /></div>
              <div><label className="label">End (blank = current)</label><input className="input" type="date" value={newJob.end_date} onChange={(e) => setNewJob({ ...newJob, end_date: e.target.value })} /></div>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" id="mk" defaultChecked /> Make this my current role on my profile</label>
            <button className="btn-primary" disabled={!newJob.title} onClick={async () => {
              const { data } = await sb().from("work_history").insert({ user_id: me!.id, title: newJob.title, organisation: newJob.organisation || null, start_date: newJob.start_date || null, end_date: newJob.end_date || null }).select().single();
              if ((document.getElementById("mk") as HTMLInputElement)?.checked && !newJob.end_date) set({ ...v, organisation: [newJob.title, newJob.organisation].filter(Boolean).join(", ") });
              if (data) setJobs([data, ...jobs]); setNewJob(null);
            }}>Save job</button>
          </div>
        )}
      </div>
      {me!.verified_at && (v.role !== me!.role || (v.licence_number || null) !== (me!.licence_number || null) || (v.licence_body || null) !== (me!.licence_body || null)) && (
        <p className="rounded-2xl bg-accent/15 px-4 py-3 text-sm text-accentink">Changing your role or registration details removes your verified tick until an admin checks them again.</p>
      )}
      <button className="btn-coral w-full py-3" onClick={async () => {
        setMsg("");
        const bad = checkProfile(v); if (bad) return setMsg(bad);
        const perr = await savePhone(me!.id, v); if (perr) return setMsg("Couldn't save phone: " + perr.message);
        const patch: Record<string, unknown> = cleanProfile(v);
        if (username !== me!.username) patch.username = username;
        const { error } = await sb().from("profiles").update(patch).eq("id", me!.id);
        if (error) setMsg(guidelinesError(error) || (error.message.includes("duplicate") ? "That username is taken." : error.message));
        else { await reload(); router.push(`/u/${username}`); }
      }}>Save profile</button>
      {msg && <p className="text-sm text-danger">{msg}</p>}
    </div>
  );
}
