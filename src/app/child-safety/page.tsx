import Link from "next/link";
import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";
import { CONTACT_EMAIL } from "@/lib/contact";

export const metadata: Metadata = { title: "Child safety standards" };

// Public child safety standards (CSAE policy). Google Play requires a public link to this for social apps.
export default function ChildSafety() {
  return (
    <LegalPage title="Child safety standards">
      <p>PsyHuddle is a professional community for adults who work or study in psychology. These standards explain how we prevent and respond to child sexual abuse and exploitation (CSAE). They apply to everything on PsyHuddle: the website, the Android app, posts, comments, messages, group chats, voice rooms, profiles, events, jobs and the library.</p>
      <h2>Adults only</h2>
      <p>PsyHuddle is only for people aged 18 and over. Children may not create an account. If we learn that an account belongs to someone under 18, we close it.</p>
      <h2>Zero tolerance</h2>
      <p>We do not allow any content or behaviour that sexually exploits or endangers children. This includes child sexual abuse material (CSAM), sexualised images or descriptions of minors, grooming, sextortion, trafficking, and any attempt to contact, meet or solicit a child. We also never allow sharing information that could identify a child or any client. There are no exceptions, including for &quot;research&quot;, &quot;case discussion&quot; or &quot;education&quot;.</p>
      <h2>How to report</h2>
      <ol className="list-decimal space-y-1 pl-5">
        <li>In the app: tap <strong>Report</strong> on the post or room chat message, or on the personIn the app: tap <strong>Report</strong> on the post or room chat message, or on the person&apos;s profile (for something sent in a chat), and choose <strong>Child safety concern</strong>.apos;s profile (for something sent in a chat), and choose <strong>Child safety concern</strong>.</li>
        <li>By email: write to <a className="underline" href={`mailto:${CONTACT_EMAIL}?subject=Child%20safety%20report`}>{CONTACT_EMAIL}</a> with &quot;Child safety report&quot; in the subject. You don&apos;t need an account to report.</li>
        <li>If a child is in immediate danger, call the police on 112 (India) or your local emergency number first. In India you can also call Childline on 1098 or report at <a className="underline" href="https://cybercrime.gov.in">cybercrime.gov.in</a>.</li>
      </ol>
      <h2>What we do</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>We review child safety reports first, as soon as we see them.</li>
        <li>We remove the content and permanently ban the accounts involved.</li>
        <li>We report CSAM and child exploitation to the authorities as the law requires, including the police and the National Cybercrime Reporting Portal in India under the POCSO Act and the IT Act, and to the National Center for Missing &amp; Exploited Children (NCMEC) where it applies. We keep the evidence the authorities need and work with them.</li>
        <li>Our word filter and admin review help catch harmful content, along with member reports.</li>
      </ul>
      <h2>Laws we follow</h2>
      <p>We comply with child safety laws, including India&apos;s Protection of Children from Sexual Offences (POCSO) Act, 2012, the Information Technology Act, 2000 and its rules, and the laws of other countries where PsyHuddle is used.</p>
      <h2>Contact</h2>
      <p>Child safety contact: PsyHuddle safety team, <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>. See also our <Link href="/guidelines" className="underline">Community guidelines</Link>, <Link href="/terms" className="underline">Terms</Link> and <Link href="/privacy" className="underline">Privacy notice</Link>.</p>
    </LegalPage>
  );
}
