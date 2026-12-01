"use client";
import { useState } from "react";
import { sb } from "@/lib/supabase";
import { SearchSelect } from "./SearchSelect";
import { COUNTRIES, DIAL_OPTIONS, splitPhone } from "@/lib/countries";
import { ROLE_LABEL, type Profile, type Role } from "@/lib/types";
import { bodyLabel, bodySections, isListedBody, OTHER_BODY } from "@/lib/registrationBodies";

const SALUTATIONS = ["", "Dr.", "Mr.", "Ms.", "Mx.", "Prof."];
const SPECIALISATIONS = ["Anxiety", "Depression", "Trauma / PTSD", "Child and adolescent", "Couples and family", "Addiction", "OCD", "Grief", "Eating disorders", "Neurodevelopmental (ADHD, autism)", "Psychological assessment", "Neuropsychology", "Geriatric", "Workplace / organisational", "Health psychology", "Forensic", "Sports psychology", "School / educational", "Crisis intervention", "Sexuality and gender", "Research"];
const APPROACHES = ["CBT", "DBT", "ACT", "Psychodynamic", "EMDR", "Mindfulness-based", "Person-centred", "Family systems", "Solution-focused", "Narrative", "Schema therapy", "Play therapy"];
const SESSION_MODES = ["Online (video)", "In-person", "Phone", "Home visits", "Group sessions"];
const LANGUAGES = ["English", "Hindi", "Bengali", "Marathi", "Telugu", "Tamil", "Gujarati", "Urdu", "Kannada", "Odia", "Malayalam", "Punjabi", "Assamese", "Konkani", "Sindhi", "Kashmiri", "Nepali", "Arabic", "French", "German", "Spanish"];

export type ProfileDraft = Partial<Profile> & { phone?: string; hide_phone?: boolean; phone_code?: string };

export function ProfileFields({ v, set }: { v: ProfileDraft; set: (p: ProfileDraft) => void }) {
  const ph = phoneParts(v);
  const f = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => set({ ...v, [k]: e.target.value });
  return (
    <div className="space-y-4">
      <div>
        <label className="label">I am a</label>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(ROLE_LABEL) as Role[]).map((r) => (
            <button type="button" key={r} onClick={() => set({ ...v, role: r })}
              className={`rounded-xl border px-3 py-2 text-left text-sm ${v.role === r ? "border-brandink bg-brand text-onbrand" : "border-mist bg-surface"}`}>
              {ROLE_LABEL[r]}
            </button>
          ))}
        </div>
        <p className="mt-1 text-xs text-ink/50">Only registered psychologists can receive client referrals.</p>
      </div>
      <div className="grid grid-cols-[90px_1fr] gap-2">
        <div><label className="label">Title</label>
          <select className="input" value={v.salutation || ""} onChange={f("salutation")}>{SALUTATIONS.map((s) => <option key={s} value={s}>{s || "None"}</option>)}</select></div>
        <div><label className="label">Full name <span className="text-accentink">*</span></label><input className="input" required minLength={2} value={v.full_name || ""} onChange={f("full_name")} /></div>
      </div>
      <div><label className="label">Headline</label><input className="input" placeholder="e.g. Clinical psychologist, CBT & anxiety" value={v.headline || ""} onChange={f("headline")} /></div>
      <div>
        <label className="label">Phone number</label>
        <div className="grid grid-cols-[96px_1fr] gap-2">
          <SearchSelect ariaLabel="Country code" value={ph.option} options={DIAL_OPTIONS} menuClass="w-72 max-w-[85vw]" label={(o) => o.slice(o.lastIndexOf("+"))}
            onChange={(o) => set({ ...v, phone_code: o, phone: ph.local ? `${o.slice(o.lastIndexOf("+"))} ${ph.local}` : "" })} />
          <input className="input" type="tel" inputMode="tel" autoComplete="tel-national" placeholder="98765 43210" maxLength={16} value={ph.local}
            onChange={(e) => { const local = e.target.value.replace(/[^\d\s-]/g, ""); const code = ph.option.slice(ph.option.lastIndexOf("+")); set({ ...v, phone_code: ph.option, phone: local.trim() ? `${code} ${local.trim()}` : "" }); }} />
        </div>
        <label className="mt-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={v.hide_phone ?? true} onChange={(e) => set({ ...v, hide_phone: e.target.checked })} /> Hide my phone number from other members</label>
        <p className="mt-1 text-xs text-ink/50">You can also sign in with this number and your usual password. Hiding it does not affect sign-in.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <div><label className="label">City</label><input className="input" value={v.city || ""} onChange={f("city")} /></div>
        <div><label className="label">Country</label><SearchSelect value={v.country || ""} options={COUNTRIES} placeholder="Choose country" onChange={(c) => set({ ...v, country: c })} /></div>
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
          <label className="label">Licence / registration {v.role === "registered" && <span className="text-accentink">*</span>}</label>
          {v.role === "registered" && <p className="mb-2 text-xs text-ink/55">Required for registered psychologists.</p>}
          {v.role !== "registered" && <label className="mb-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={!!v.not_registered} onChange={(e) => set({ ...v, not_registered: e.target.checked, ...(e.target.checked ? { licence_number: "", licence_body: "" } : {}) })} /> Not registered with any body</label>}
          {(v.role === "registered" || !v.not_registered) && (
            <div className="space-y-2">
              <BodyPicker value={v.licence_body || ""} country={v.country} onChange={(b) => set({ ...v, licence_body: b })} />
              <input className="input" placeholder="Licence / registration number" required={v.role === "registered"} value={v.licence_number || ""} onChange={f("licence_number")} />
            </div>
          )}
        </div>
      )}
      {(v.role === "registered" || v.role === "unregistered") && (
        <div><label className="label">How you offer sessions (tap all that apply)</label>
          <ChipPicker groups={[["", SESSION_MODES]]} value={v.session_modes || []} onChange={(list) => set({ ...v, session_modes: list })} addLabel="Add another way" /></div>
      )}
      {v.role === "registered" && (
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={v.accepts_referrals ?? true} onChange={(e) => set({ ...v, accepts_referrals: e.target.checked })} /> I&apos;m accepting client referrals</label>
      )}
      <div><label className="label">Specialisations (tap all that apply)</label>
        <ChipPicker groups={[["Areas", SPECIALISATIONS], ["Approaches", APPROACHES]]} value={v.specialisations || []} onChange={(list) => set({ ...v, specialisations: list })} addLabel="Add another specialisation" /></div>
      <div><label className="label">Languages (tap all you work in)</label>
        <ChipPicker groups={[["", LANGUAGES]]} value={v.languages || []} onChange={(list) => set({ ...v, languages: list })} addLabel="Add another language" /></div>
      <div><label className="label">About</label><textarea className="input min-h-24" value={v.bio || ""} onChange={f("bio")} /></div>
    </div>
  );
}

/** Registering body: the member's country first, then international bodies, then "Other (type it)". */
function BodyPicker({ value, country, onChange }: { value: string; country?: string | null; onChange: (v: string) => void }) {
  const [picked, setTyping] = useState(false);
  // A saved body that isn't in the list (typed before, or loaded after the form opened) shows in the typing box.
  const typing = picked || (!!value && !isListedBody(value));
  const shown = typing ? OTHER_BODY : value ? bodyLabel(value) : "";
  return (
    <div className="space-y-2">
      <SearchSelect ariaLabel="Registering body" value={shown} sections={bodySections(country)} placeholder="Choose registering body" menuClass="w-full min-w-72 max-w-[85vw]"
        onChange={(b) => { if (b === OTHER_BODY) { setTyping(true); if (isListedBody(value)) onChange(""); } else { setTyping(false); onChange(b); } }} />
      {typing && <input className="input" autoFocus placeholder="Type the name of your registering body" maxLength={120} value={value === "Other" ? "" : value} onChange={(e) => onChange(e.target.value)} />}
      {!country && <p className="text-xs text-ink/50">Choose your country above to see the bodies there first.</p>}
    </div>
  );
}

/** Free-typed comma list: keeps what the person types (including commas) and saves it as a list. */
function ChipPicker({ groups, value, onChange, addLabel }: { groups: [string, string[]][]; value: string[]; onChange: (v: string[]) => void; addLabel: string }) {
  const [extra, setExtra] = useState("");
  const has = (x: string) => value.some((y) => y.toLowerCase() === x.toLowerCase());
  const toggle = (x: string) => onChange(has(x) ? value.filter((y) => y.toLowerCase() !== x.toLowerCase()) : [...value, x]);
  const known = groups.flatMap(([, o]) => o.map((x) => x.toLowerCase()));
  const custom = value.filter((x) => !known.includes(x.toLowerCase()));
  const add = () => { const x = extra.trim().slice(0, 40); if (x && !has(x)) onChange([...value, x]); setExtra(""); };
  const chip = (x: string) => {
    const on = has(x);
    return (
      <button type="button" key={x} onClick={() => toggle(x)} aria-pressed={on}
        className={`px-3 py-1.5 rounded-full text-sm border transition ${on ? "bg-brand text-onbrand border-brandink" : "bg-surface text-ink border-mist hover:border-brandink/40"}`}>
        {on ? "✓ " : ""}{x}
      </button>
    );
  };
  return (
    <div className="space-y-2">
      {groups.map(([title, opts]) => (
        <div key={title || "all"}>
          {title && <div className="text-xs text-ink/50 mb-1">{title}</div>}
          <div className="flex flex-wrap gap-2">{opts.map(chip)}</div>
        </div>
      ))}
      {custom.length > 0 && <div className="flex flex-wrap gap-2">{custom.map(chip)}</div>}
      <div className="flex gap-2">
        <input className="input flex-1" placeholder={addLabel} value={extra} maxLength={40}
          onChange={(e) => setExtra(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
        <button type="button" className="btn-ghost" onClick={add} disabled={!extra.trim()}>Add</button>
      </div>
    </div>
  );
}

// Shrinks any phone photo to a small square-ish JPEG so uploads are fast and always display.
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const max = 512, scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.85));
    if (out) return out;
  } catch { /* fall back to the original file */ }
  return file;
}

export async function uploadAvatar(userId: string, file: File) {
  if (!file.type.startsWith("image/")) throw new Error("Please choose a photo (JPG or PNG).");
  const blob = await shrink(file);
  if (blob.size > 5 * 1024 * 1024) throw new Error("That photo is too large. Please choose one under 5 MB.");
  const jpeg = blob.type === "image/jpeg";
  const path = `${userId}/avatar-${Date.now()}.${jpeg ? "jpg" : (file.name.split(".").pop() || "jpg").toLowerCase()}`;
  const { error } = await sb().storage.from("avatars").upload(path, blob, { contentType: blob.type || "image/jpeg", cacheControl: "31536000" });
  if (error) throw new Error("Photo upload failed: " + error.message);
  return sb().storage.from("avatars").getPublicUrl(path).data.publicUrl as string;
}

/** The country-code choice and local number for the phone field. */
function phoneParts(v: ProfileDraft) {
  const chosen = v.phone_code;
  if (chosen) {
    const code = chosen.slice(chosen.lastIndexOf("+"));
    const p = (v.phone || "").trim();
    if (!p) return { option: chosen, local: "" };
    if (p.startsWith(code + " ")) return { option: chosen, local: p.slice(code.length + 1) };
  }
  return splitPhone(v.phone || "", v.country || undefined);
}

export function cleanProfile(v: ProfileDraft) {
  const keys: (keyof Profile)[] = ["salutation", "full_name", "headline", "bio", "role", "organisation", "hide_organisation", "country", "city", "avatar_url",
    "experience_years", "experience_months", "licence_number", "licence_body", "not_registered", "specialisations", "languages", "accepts_referrals", "session_modes"];
  const out = Object.fromEntries(keys.filter((k) => k in v).map((k) => [k, k === "full_name" ? String(v[k] || "").trim() : k === "licence_number" || k === "licence_body" ? String(v[k] || "").trim() || null : v[k] === "" ? null : v[k]]));
  if (v.role === "registered") out.not_registered = false;
  return out;
}

/** Checks the fields every profile must have. Returns an error message, or "" if fine. */
export function checkProfile(v: ProfileDraft) {
  if ((v.full_name || "").trim().length < 2) return "Please enter your full name.";
  if (v.role === "registered" && (v.licence_number || "").trim().length < 2) return "Registered psychologists need to add their licence number.";
  if (v.role === "registered" && !(v.licence_body || "").trim()) return "Registered psychologists need to choose their registering body (or type it under Other).";
  const digits = (v.phone || "").replace(/\D/g, "");
  if (digits && (digits.length < 7 || digits.length > 15)) return "Please check your phone number (7 to 15 digits, with country code).";
  return "";
}

export async function loadPhone(userId: string) {
  const { data } = await sb().from("profile_phones").select("phone,hide").eq("user_id", userId).maybeSingle();
  return { phone: data?.phone || "", hide_phone: data ? data.hide : true };
}

export async function savePhone(userId: string, v: ProfileDraft) {
  const { error } = await sb().from("profile_phones").upsert({ user_id: userId, phone: (v.phone || "").trim(), hide: v.hide_phone ?? true });
  return error;
}

export function useDraft(initial: ProfileDraft) { return useState<ProfileDraft>(initial); }
