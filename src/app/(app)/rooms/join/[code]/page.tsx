"use client";
import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { sb } from "@/lib/supabase";
export default function JoinRoom({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const router = useRouter();
  const [err, setErr] = useState("");
  useEffect(() => {
    sb().rpc("join_room_by_code", { code }).then(({ data, error }: { data: string; error: { message: string } | null }) => (error ? setErr(error.message) : router.replace(`/rooms/${data}`)));
  }, [code, router]);
  return <div className="card mx-auto max-w-md text-center">{err || "Joining room…"}</div>;
}
