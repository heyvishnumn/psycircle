"use client";
import { sb } from "./supabase";

/** Someone who joined from an invite link sends a connection request to the person who invited them.
 *  Kept until the member is actually in, so people on the pilot waiting list keep their invite. */
export async function redeemInvite(meId: string) {
  const invite = localStorage.getItem("psy_invite");
  if (!invite) return;
  const { data: inv } = await sb().from("invites").select("inviter").eq("code", invite).single();
  if (inv) await sb().from("connections").insert({ requester: meId, addressee: inv.inviter, note: "Joined from your invite" });
  localStorage.removeItem("psy_invite");
}
