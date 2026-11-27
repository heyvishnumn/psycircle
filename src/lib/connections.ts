"use client";
import { sb } from "./supabase";
import type { Profile } from "./types";

export type Conn = { id: string; requester: string; addressee: string; status: string; note: string | null; created_at: string; req: Profile; addr: Profile };

export async function myConnections(meId: string) {
  const { data } = await sb().from("connections")
    .select("*, req:profiles!connections_requester_fkey(*), addr:profiles!connections_addressee_fkey(*)")
    .or(`requester.eq.${meId},addressee.eq.${meId}`);
  return (data || []) as Conn[];
}
export const other = (c: Conn, meId: string) => (c.requester === meId ? c.addr : c.req);

export async function openChat(otherId: string) {
  const { data, error } = await sb().rpc("start_direct_chat", { other: otherId });
  if (error) throw error;
  return data as string;
}
