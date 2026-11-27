"use client";
import Link from "next/link";
import { useEffect } from "react";
import { AuthCard, Divider, LinkedInButton } from "@/components/AuthCard";
import { OtpFlow } from "@/components/OtpFlow";

export default function Signup() {
  useEffect(() => {
    const code = new URLSearchParams(location.search).get("invite");
    if (code) localStorage.setItem("psy_invite", code);
  }, []);
  return (
    <AuthCard title="Join PsyCircle" sub="Free for psychologists, psychology professionals, researchers and students.">
      {process.env.NEXT_PUBLIC_LINKEDIN_ENABLED === "true" && <><LinkedInButton label="Sign up with LinkedIn" />
      <Divider /></>}
      <OtpFlow mode="signup" />
      <p className="mt-4 text-center text-sm">Already a member? <Link href="/login" className="font-semibold underline">Sign in</Link></p>
    </AuthCard>
  );
}
