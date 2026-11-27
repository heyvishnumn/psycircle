"use client";
import { use, useEffect } from "react";
import { useRouter } from "next/navigation";
export default function Invite({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const router = useRouter();
  useEffect(() => { localStorage.setItem("psy_invite", code); router.replace("/signup"); }, [code, router]);
  return <div className="grid h-screen place-items-center muted">Opening your invite…</div>;
}
