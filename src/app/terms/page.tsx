import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { CONTACT_EMAIL } from "@/lib/contact";
export default function Terms() {
  return (
    <LegalPage title="Community terms">
      <p>PsyHuddle is free. By joining you agree to these community rules.</p>
      <h2>Be who you say you are</h2><p>Use your real name and describe your role honestly. Licence details are self-reported. Misrepresenting credentials leads to removal.</p>
      <h2>Protect clients</h2><p>No case posting. Never share names, contact details or identifying information about clients anywhere on PsyHuddle.</p>
      <h2>Be professional</h2><p>No harassment, spam, or misleading health claims. PsyHuddle is not for emergencies or for providing therapy. Follow the <Link href="/guidelines" className="underline">Community guidelines</Link>; abusive words are blocked or checked by an admin.</p>
      <h2>Reports and holds</h2><p>Anyone can report a member with a reason. If 3 different members who have been here at least 7 days report the same account, it is put on hold automatically. You will see the reasons and can appeal once. An admin decides within 48 hours.</p>
      <h2>Changes</h2><p>PsyHuddle is still growing, so features may change. If we change these terms in a way that matters, we&apos;ll tell members in the app first. Send feedback or report a problem from Settings &gt; Report a problem or give feedback.</p>
      <h2>Contact</h2><p>Questions about these terms, an appeal or anything else: email <a className="underline" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>.</p>
    </LegalPage>
  );
}
