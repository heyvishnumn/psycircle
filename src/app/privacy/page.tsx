import { LegalPage } from "@/components/LegalPage";
import { CONTACT_EMAIL } from "@/lib/contact";
export default function Privacy() {
  return (
    <LegalPage title="Privacy notice">
      <p>PsyHuddle is a free community for people working in psychology. This notice explains what we collect and your rights under India&apos;s Digital Personal Data Protection Act, 2023.</p>
      <h2>What we collect</h2>
      <p>Your email, name, and the profile details you choose to add (photo, role, organisation, location, experience, licence details, specialisations, languages, work history). If you sign up with LinkedIn, we receive your name, email and profile photo from LinkedIn. We also store what you post, your messages, connections, referrals, reports and voice room participation (voice rooms are not recorded).</p>
      <h2>Why</h2>
      <p>Only to run the community: showing your profile to members, letting you connect, message, refer and moderate safely. We don&apos;t sell your data or show ads.</p>
      <h2>Feedback and usage counts</h2>
      <p>If you send feedback or report a problem, we keep your note, any screenshot you add, the page you were on and a short device summary (for example &quot;Android · Chrome · in browser&quot;), so the team can fix it. Only the PsyHuddle team sees it. To understand how the community is doing, admins see totals only, such as how many members signed up or opened the app each day. We record that you opened the app on a given day (no times or pages) and delete those records after 90 days. Admins never see message text through these totals.</p>
      <h2>Wellbeing check-in</h2>
      <p>Once a day, from your second day, Home may ask &quot;How are you doing?&quot; with five simple answers. It is optional and not a clinical tool. We store only the mood you pick, any reasons you tick from a fixed list (such as Work or Sleep, never your own words) and the time, so we can show you your own past moods and know when to ask again. You can change the same day&apos;s check-in. Only you can see your answers: other members and PsyHuddle admins cannot see them in the app, and they are never used for the usage counts, emails or notifications. Answers older than a year are deleted automatically. You can turn the check-in off, delete your answers or download them from Settings at any time.</p>
      <h2>Error reports</h2>
      <p>If something in the app crashes, we automatically record the technical error message, the page (without any search terms or links you opened), a short device summary such as &quot;Android · Chrome&quot;, the app version and whether you were signed in. We blank out anything that looks like an email address, phone number or ID before saving, and we never record your name, your messages or what you posted. Only the PsyHuddle team sees these reports, and they are used only to fix problems. Individual reports are deleted after 30 days.</p>
      <h2>Where it is stored</h2>
      <p>On Supabase servers in Mumbai, India. Voice audio passes through LiveKit servers in real time and is not stored. Emails are sent through Zoho ZeptoMail (earlier through Google Gmail).</p>
      <h2>Weekly digest email</h2>
      <p>Each Monday we email members a short round-up of new posts in the topics they follow, upcoming rooms, events and job openings, built only from what members can already see in the app. You can turn it off in Settings or with the unsubscribe link in every email.</p>
      <h2>Help finishing sign-up</h2>
      <p>If you start signing up but don&apos;t finish, we may email the address you gave us to help you complete it: one email about 3 hours later and at most one reminder 3 days after that. The email asks where you got stuck, and anything you tell us is used only to help you and to improve sign-up. Every email has a link to stop these emails and a link to delete your unfinished sign-up, which removes your email address and anything else you entered.</p>
      <h2>Client confidentiality</h2>
      <p>Never post or send information that could identify a client. Referrals are designed to carry only non-identifying details.</p>
      <h2>Your rights</h2>
      <p>You can see and correct your data in your profile, download all of it from Settings, withdraw consent for optional emails, and delete your account at any time from Settings. Deleting removes your data permanently.</p>
      <h2>Contact</h2>
      <p>For any privacy question, request about your data, or grievance, email <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. You can also use Settings &gt; Report a problem or give feedback, or reply to any email we send you. We aim to reply within 7 days.</p>
    </LegalPage>
  );
}
