"use client";
import { ChatDoodle } from "@/components/ChatList";

/** Desktop only (phones show the list from the layout): the empty right-hand pane before a chat is opened. */
export default function Messages() {
  return (
    <div className="chat-wall hidden h-full flex-col items-center justify-center rounded-3xl border border-mist px-8 text-center md:flex">
      <div className="rounded-[26px] bg-surface/90 px-10 py-9 shadow-card backdrop-blur">
        <ChatDoodle className="mx-auto h-28 w-44" />
        <h2 className="mt-3 font-display text-2xl font-extrabold">Pick a chat to start</h2>
        <p className="mx-auto mt-1 max-w-xs text-sm text-muted">Your conversations with connections and groups show up on the left. Messages are only between people who are connected.</p>
      </div>
    </div>
  );
}
