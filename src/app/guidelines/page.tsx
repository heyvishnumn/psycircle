import { LegalPage } from "@/components/LegalPage";
import { GuidelinesBody } from "@/components/Guidelines";

export const metadata = { title: "Community guidelines · PsyHuddle" };

export default function Guidelines() {
  return (
    <LegalPage title="Community guidelines">
      <GuidelinesBody />
    </LegalPage>
  );
}
