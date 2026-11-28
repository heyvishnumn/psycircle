import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { RoomServiceClient } from "livekit-server-sdk";

/** The host ends a room: mark it ended, then close it on the voice server so everyone is removed at once. */
export async function POST(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace("Bearer ", "");
  const { roomId } = await req.json();
  if (!jwt || !roomId) return NextResponse.json({ error: "Missing details" }, { status: 400 });
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });
  const { data: room } = await db.from("rooms").select("id,host").eq("id", roomId).single();
  if (!room || room.host !== u.user.id) return NextResponse.json({ error: "Only the host can end this room." }, { status: 403 });
  const { error } = await db.from("rooms").update({ live: false, ended_at: new Date().toISOString() }).eq("id", roomId);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });

  const url = process.env.LIVEKIT_URL || process.env.NEXT_PUBLIC_LIVEKIT_URL;
  if (url && process.env.LIVEKIT_API_KEY && process.env.LIVEKIT_API_SECRET) {
    try {
      await new RoomServiceClient(url.replace(/^ws/, "http"), process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET).deleteRoom(roomId);
    } catch { /* room may already be empty and gone */ }
  }
  return NextResponse.json({ ok: true });
}
