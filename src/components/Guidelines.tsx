import Link from "next/link";
import { CONTACT_EMAIL } from "@/lib/contact";

/** The five points members see at sign-up, before they tick "I'll follow the Community guidelines". */
export const GUIDELINE_POINTS: [string, string][] = [
  ["Respect everyone", "Disagree with ideas, never attack people. No abuse, slurs, harassment or hate, in any language."],
  ["Protect clients", "Never share anything that could identify a client. No case posting."],
  ["Clinical topics are welcome", "Suicide, abuse, trauma and sexual violence can be discussed professionally. Add a content note and skip graphic detail."],
  ["Be honest about who you are", "Use your real name and describe your training and registration truthfully."],
  ["Keep it safe and genuine", "No spam, fake jobs, fees from applicants, or misleading health claims. PsyHuddle is not a crisis service."],
];

/** Short version, for sign-up and the one-time "please agree" screen. */
export function GuidelinesSummary() {
  return (
    <ol className="space-y-3">
      {GUIDELINE_POINTS.map(([title, body], i) => (
        <li key={title} className="flex gap-3">
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-sm font-bold text-onbrand">{i + 1}</span>
          <span className="text-sm leading-relaxed"><b className="block text-[0.9375rem]">{title}</b>{body}</span>
        </li>
      ))}
    </ol>
  );
}

/** The full guidelines, shown at /guidelines. */
export function GuidelinesBody() {
  return (
    <>
      <p>PsyHuddle is a trusted circle for the psychology community: registered and unregistered professionals, researchers and students. These guidelines keep it a place where people feel safe to ask, share and learn. They apply to posts, comments, messages, group chats, voice rooms, jobs, events, the library and your profile.</p>

      <h2>1. Respect everyone</h2>
      <p>Debate ideas, theories and evidence as hard as you like, but never attack the person. No abusive language, slurs, threats, bullying or harassment, in English, Hindi or any other language. No hate or discrimination based on caste, religion, race, gender, sexuality, disability, age, region or language. Be patient with students and people early in their careers.</p>

      <h2>2. Protect client confidentiality</h2>
      <p>Never share names, photos, contact details, recordings or any detail that could identify a client, even in private messages or rooms. Case posting is not allowed. If you want input on your work, ask a general question or take it to supervision, and change or leave out anything identifying.</p>

      <h2>3. Clinical topics are welcome</h2>
      <p>This is a professional space, so suicide, self-harm, abuse, sexual violence, addiction and trauma can and should be discussed. Use professional language, add a content note at the top of difficult posts, and skip graphic detail that isn&apos;t needed. Our word filter is built so that clinical words like these are never blocked.</p>

      <h2>4. Be honest about who you are</h2>
      <p>Use your real name and photo. Describe your role, training and registration truthfully. Licence details are self-reported for now, and misrepresenting credentials leads to removal. Only registered psychologists receive referrals.</p>

      <h2>5. Share responsibly</h2>
      <p>Base clinical claims on evidence and say when something is your opinion. No promotion of harmful practices such as conversion therapy. Credit other people&apos;s work and respect copyright in the library.</p>

      <h2>6. Keep it genuine</h2>
      <p>No spam, chain messages or repeated self-promotion. Job and internship posts must be real and must never ask applicants for money. Events must say clearly if they cost anything.</p>

      <h2>7. Respect privacy in rooms and messages</h2>
      <p>Voice rooms are not recorded. Don&apos;t record them yourself or share screenshots of private messages, group chats or private rooms without everyone&apos;s permission.</p>

      <h2>8. PsyHuddle is not a crisis service</h2>
      <p>Don&apos;t offer or ask for therapy here, and don&apos;t use PsyHuddle for emergencies. If someone seems to be in crisis, point them to local help. In India, Tele-MANAS is free and open 24 hours on 14416 or 1-800-891-4416.</p>

      <h2>How we keep to this</h2>
      <p><b>Word filter.</b> PsyHuddle checks posts, comments, room chat, jobs, events, research posts, library items, messages and profiles for abusive words in English and Hindi (including Hinglish). Some words are blocked, and you&apos;ll be asked to rephrase before anything is posted. Others are posted but sent to an admin to check, because they can be used innocently. Private and group messages are only ever blocked, never sent to admins.</p>
      <p><b>Reports.</b> Anyone can report a member, post, job or event and give a reason. If 3 different members who have been here at least 7 days report the same account, it is put on hold automatically. You&apos;ll see the reasons and can appeal once, and an admin decides within 48 hours.</p>
      <p><b>Admins.</b> Admins can remove content that breaks these guidelines and will tell you when they do. Serious or repeated breaches can lead to your account being suspended.</p>
      <p>See also our <Link href="/terms" className="underline">Terms</Link>, <Link href="/privacy" className="underline">Privacy notice</Link> and <Link href="/child-safety" className="underline">Child safety standards</Link>. Questions or something we missed? Use Report a problem in the app, or email <a href={`mailto:${CONTACT_EMAIL}`} className="underline">{CONTACT_EMAIL}</a>.</p>
    </>
  );
}
