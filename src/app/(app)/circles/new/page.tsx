"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { CircleForm } from "@/components/Circles";

export default function NewCircle() {
  const router = useRouter();
  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center gap-2">
        <Link href="/circles" aria-label="Back" className="grid h-11 w-11 place-items-center rounded-full bg-surface"><Icon name="back" /></Link>
        <h1 className="h1">New circle</h1>
      </div>
      <CircleForm onDone={(id) => router.replace(`/circles/${id}`)} />
    </div>
  );
}
