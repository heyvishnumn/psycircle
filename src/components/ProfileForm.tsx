"use client";
import { useState } from "react";
import { sb } from "@/lib/supabase";
import { ROLE_LABEL, type Profile, type Role } from "@/lib/types";

const SALUTATIONS = ["", "Dr.", "Mr.", "Ms.", "Mx.", "Prof."];
const BODIES = ["RCI (Rehabilitation Council of India)", "BPS", "APA", "HCPC", "APS", "Other"];

export type ProfileDraft = Partial<Profile>;

export function ProfileFields({ v, set }: { v: ProfileDraft; set: (p: ProfileDraft) => void }) {
  const f = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set({ ...v, [k]: e.target.value });
  return (
    <div className="space-y-4">
      <div>
        <label className="label">I am a</label>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <button type="button" key={r} onClick={() => set({ ...v, role: r })}
              className={`rounded-xl border px-3 py-2 text-left text-sm ${v.role === r ? "border-ink bg-ink text-cream" : "border-mist bg-white"}`}>
              {ROLE_LABEL[r]}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-ink/50">Only registered psychologists can receive client referrals.</p>
      </div>
      <div className="grid grid-cols-[90px_1fr] gap-2">
        <div><label className="label">Title</label>
          <select className="input" value={v.salutation || ""} onChange={f("salutation")}>{SALUTATIONS.map((s) => <option key={s} value={s}>{s || "None"}</option>)}</select></div>
        <div><label className="label">Full name</label><input className="input" required value={v.full_name || ""} onChange={f("full_name")} /></div>
      </div>
      <div><label className="label">Headline</label><input className="input" placeholder="e.g. Clinical psychologist, CBT & anxiety" value={v.headline || ""} onChange={f("headline")} /></div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className="label">City</label><input className="input" value={v.city || ""} onChange={f("city")} /></div>
        <div><label className="label">Country</label><input className="input" value={v.country || ""} onChange={f("country")} /></div>
      </div>
      <div>
        <label className="label">Current role and organisation</label>
        <input className="input" placeholder="e.g. Consultant, NIMHANS" value={v.organisation || ""} onChange={f("organisation")} />
        <label className="mt-1 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!v.hide_organisation} onChange={(e) => set({ ...v, hide_organisation: e.target.checked })} /> Hide my organisation from others</label>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className="label">Experience (years)</label><input className="input" type="number" min={0} max={70} value={v.experience_years ?? 0} onChange={(e) => set({ ...v, experience_years: +e.target.value })} /></div>
        <div><label className="label">and months</label><input className="input" type="number" min={0} max={11} value={v.experience_months ?? 0} onChange={(e) => set({ ...v, experience_months: +e.target.value })} /></div>
      </div>
      {(v.role === "registered" || v.role === "unregistered") && (
        <div className="rounded-xl bg-cream p-3">
          <label className="label">Licence / registration</label>
          <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!v.not_registered} onChange={(e) => set({ ...v, not_registered: e.target.checked, ...(e.target.checked ? { licence_number: "", licence_body: "" } : {}) })} /> Not registered with any body</label>
          {!v.not_registered && (
            <div className="grid grid-cols-2 gap-2">
              <input className="input" placeholder="Licence number" value={v.licence_number || ""} onChange={f("licence_number")} />
              <select className="input" value={v.licence_body || ""} onChange={f("licence_body")}><option value="">Registering body</option>{BODIES.map((b) => <option key={b}>{b}</option>)}</select>
            </div>
          )}
        </div>
      )}
      <div><label className="label">Specialisations (comma separated)</label>
        <ListInput placeholder="CBT, Child, Trauma" value={v.specialisations || []} onChange={(list) => set({ ...v, specialisations: list })} /></div>
      <div><label className="label">Languages (comma separated)</label>
        <ListInput placeholder="English, Hindi, Tamil" value={v.languages || []} onChange={(list) => set({ ...v, languages: list })} /></div>
      <div><label className="label">About</label><textarea className="input min-h-24" value={v.bio || ""} onChange={f("bio")} /></div>
    </div>
  );
}

/** Free-typed comma list: keeps what the person types (including commas) and saves it as a list. */
function ListInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <input className="input" placeholder={placeholder} value={text}
      onChange={(e) => { setText(e.target.value); onChange(e.target.value.split(",").map((x) => x.trim()).filter(Boolean)); }} />
  );
}

export async function uploadAvatar(userId: string, file: File) {
  const path = `${userId}/avatar-${Date.now()}.${file.name.split(".").pop() || "jpg"}`;
  const { error } = await sb().storage.from("avatars").upload(path, file, { upsert: true });
  if (error) throw error;
  return sb().storage.from("avatars").getPublicUrl(path).data.publicUrl as string;
}

export function cleanProfile(v: ProfileDraft) {
  const keys: (keyof Profile)[] = ["salutation", "full_name", "headline", "bio", "role", "organisation", "hide_organisation", "country", "city", "avatar_url",
    "experience_years", "experience_months", "licence_number", "licence_body", "not_registered", "specialisations", "languages", "accepts_referrals"];
  return Object.fromEntries(keys.filter((k) => k in v).map((k) => [k, v[k] === "" ? null : v[k]]));
}

export function useDraft(initial: ProfileDraft) { return useState<ProfileDraft>(initial); }
