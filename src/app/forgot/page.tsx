"use client";
import Link from "next/link";
import { AuthCard } from "@/components/AuthCard";
import { OtpFlow } from "@/components/OtpFlow";
export default function Forgot() {
  return (
    <AuthCard title="Reset your password" sub="We'll email you a code to confirm it's you.">
      <OtpFlow mode="reset" />
      <p className="mt-4 text-center text-sm"><Link href="/login" className="underline">Back to sign in</Link></p>
    </AuthCard>
  );
}
