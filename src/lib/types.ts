export type Role = "registered" | "unregistered" | "researcher" | "student";
export type Profile = {
  id: string; username: string; username_changed_at: string | null;
  salutation: string | null; full_name: string; headline: string | null; bio: string | null;
  role: Role; organisation: string | null; hide_organisation: boolean;
  country: string | null; city: string | null; avatar_url: string | null;
  experience_years: number; experience_months: number;
  licence_number: string | null; licence_body: string | null; not_registered: boolean;
  specialisations: string[]; languages: string[]; accepts_referrals: boolean; session_modes?: string[];
<<<<<<< HEAD
  consent_at: string | null; consent_marketing: boolean; email_notifications: boolean; show_last_seen?: boolean; email_digest?: boolean;
=======
  consent_at: string | null; guidelines_accepted_at?: string | null; consent_marketing: boolean; email_notifications: boolean; show_last_seen?: boolean;
>>>>>>> origin/main
  is_admin: boolean; status: "active" | "on_hold" | "suspended" | "waitlisted"; hold_reason: string | null;
  signup_method: string; created_at: string;
};
export const ROLE_LABEL: Record<Role, string> = {
  registered: "Registered psychologist",
  unregistered: "Psychology professional",
  researcher: "Researcher",
  student: "Student",
};
export const ROLE_BADGE: Record<Role, string> = {
  registered: "bg-brand text-onbrand border-brand",
  unregistered: "bg-[#E3EBC9] text-ink border-[#E3EBC9]",
  researcher: "bg-c2 text-[#7A2A14] border-c2",
  student: "bg-[#FFE7A3] text-[#5C4300] border-[#FFE7A3]",
};
export const REPORT_REASONS = [
  "Harassment or abuse", "Misinformation", "Impersonation or fake credentials",
  "Breach of client confidentiality", "Spam or promotion", "Unprofessional conduct", "Other",
];
export function displayName(p: Pick<Profile, "salutation" | "full_name">) {
  return [p.salutation, p.full_name].filter(Boolean).join(" ") || "Member";
}
export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
