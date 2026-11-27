import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { AccessToken } from "livekit-server-sdk";

/** Gives a signed-in member a short-lived ticket to join a voice room. Speakers get microphone rights. */
export async function POST(req: NextRequest) {
  const jwt = req.headers.get("authorization")?.replace("Bearer ", "");
  const { roomId } = await req.json();
  if (!jwt || !roomId) return NextResponse.json({ error: "Missing details" }, { status: 400 });
  if (!process.env.LIVEKIT_API_KEY || !process.env.LIVEKIT_API_SECRET || !(process.env.LIVEKIT_URL || process.env.NEXT_PUBLIC_LIVEKIT_URL))
    return NextResponse.json({ error: "Voice rooms aren't switched on yet (LiveKit keys missing)." }, { status: 503 });

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!, {
    global: { headers: { Authorization: `Bearer ${jwt}` } },
  });
  const { data: u } = await db.auth.getUser(jwt);
  if (!u.user) return NextResponse.json({ error: "Please sign in again" }, { status: 401 });

  // Row-level security means this only returns the room if the member may see it.
  const { data: room } = await db.from("rooms").select("id,is_private,live,host").eq("id", roomId).single();
  if (!room || !room.live) return NextResponse.json({ error: "This room has ended or you don't have access." }, { status: 404 });
  const { data: me } = await db.from("profiles").select("full_name,status").eq("id", u.user.id).single();
  if (me?.status !== "active") return NextResponse.json({ error: "Your account is on hold." }, { status: 403 });
  const { data: part } = await db.from("room_participants").select("role").eq("room_id", roomId).eq("user_id", u.user.id).maybeSingle();

  const canSpeak = room.is_private || room.host === u.user.id || ["host", "moderator", "speaker"].includes(part?.role || "");
  const at = new AccessToken(process.env.LIVEKIT_API_KEY, process.env.LIVEKIT_API_SECRET, {
    identity: u.user.id, name: me?.full_name || "Member", ttl: "4h",
  });
  at.addGrant({ room: roomId, roomJoin: true, canPublish: canSpeak, canSubscribe: true, canPublishData: true });
  return NextResponse.json({ token: await at.toJwt(), url: process.env.LIVEKIT_URL || process.env.NEXT_PUBLIC_LIVEKIT_URL, canSpeak });
}
