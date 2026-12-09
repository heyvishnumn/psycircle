import Link from "next/link";
import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { CONTACT_EMAIL } from "@/lib/contact";

export const metadata: Metadata = { title: "Delete your PsyHuddle account" };

// Public page that app stores (Google Play) link to: how to delete a PsyHuddle account and its data.
export default function DeleteAccount() {
  return (
    <LegalPage title="Delete your PsyHuddle account">
      <p>You can delete your PsyHuddle account at any time, from the app, the Android app or the website. It is the same account everywhere.</p>
      <h2>Delete it yourself</h2>
      <ol className="list-decimal space-y-1 pl-5">
        <li>Sign in at <Link href="/login" className="underline">psyhuddle.com</Link> or open the PsyHuddle app.</li>
        <li>Open your <strong>Profile</strong>, then <strong>Settings</strong>.</li>
        <li>Under <strong>Your data</strong>, tap <strong>Delete my account</strong> and type DELETE to confirm.</li>
      </ol>
      <p>Before deleting, you can tap <strong>Download my data</strong> in the same place to keep a copy.</p>
      <h2>Can&apos;t sign in?</h2>
      <p>Email <a className="underline" href={`mailto:${CONTACT_EMAIL}?subject=Delete%20my%20PsyHuddle%20account`}>{CONTACT_EMAIL}</a> from the address you signed up with and ask us to delete your account. We reply within 7 days and delete it within 30 days.</p>
      <h2>What is deleted</h2>
      <p>Your profile, photo, posts, comments, messages, connections, referrals, wellbeing check-ins, room history and settings are deleted permanently. Nothing is kept for advertising, and we don&apos;t sell data.</p>
      <h2>What may stay for a short time</h2>
      <p>Crash reports (with names, emails and phone numbers removed) are deleted within 30 days, and daily app-open counts within 90 days. See the <Link href="/privacy" className="underline">privacy notice</Link> for details.</p>
    </LegalPage>
  );
}
