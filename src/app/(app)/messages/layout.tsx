"use client";
import { usePathname } from "next/navigation";
import { ChatList } from "@/components/ChatList";

/** Phone: the chat list, or one open chat. Desktop: the list on the left and the open chat beside it. */
export default function MessagesLayout({ children }: { children: React.ReactNode }) {
  const inChat = usePathname() !== "/messages";
  return (
    <div className="md:grid md:h-[calc(100dvh-40px)] md:grid-cols-[minmax(280px,340px)_1fr] md:gap-4">
      <aside className={`${inChat ? "hidden md:flex" : "flex"} -mx-4 min-h-0 flex-col sm:-mx-5 md:mx-0 md:overflow-hidden md:rounded-3xl md:border md:border-mist md:bg-cream/70 md:backdrop-blur`}>
        <ChatList />
      </aside>
      <section className={`${inChat ? "flex" : "hidden md:flex"} min-h-0 min-w-0 flex-col`}>{children}</section>
    </div>
  );
}
