/** Small date helpers for the Messages screens (Indian English formats). */
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
const daysAgo = (iso: string) => Math.round((startOfDay(new Date()) - startOfDay(new Date(iso))) / 86400000);

/** "2:05 pm" */
export function clockTime(iso: string) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
}

/** For the chat list: time today, then "Yesterday", the weekday this week, then "2 Dec". */
export function listTime(iso: string) {
  const n = daysAgo(iso);
  if (n <= 0) return clockTime(iso);
  if (n === 1) return "Yesterday";
  if (n < 7) return new Date(iso).toLocaleDateString("en-IN", { weekday: "short" });
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", ...(new Date(iso).getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

/** Divider between days in a conversation: "Today", "Yesterday", "Monday, 30 November". */
export function dayLabel(iso: string) {
  const n = daysAgo(iso);
  if (n <= 0) return "Today";
  if (n === 1) return "Yesterday";
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", ...(d.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) });
}

export const sameDay = (a: string, b: string) => startOfDay(new Date(a)) === startOfDay(new Date(b));

/** Emoji for the composer's picker: everyday, warm, and suitable for a professional community. */
export const EMOJI = [
  "😊", "😄", "🙂", "😅", "🤗", "🙏", "👍", "👏", "🙌", "💪", "🤝", "👋",
  "❤️", "💚", "🧡", "✨", "🌱", "🌿", "🌻", "☀️", "🎉", "🥳", "💡", "📚",
  "🧠", "💬", "📝", "📅", "⏰", "☕", "🍵", "🫶", "😌", "🤔", "😮", "😢",
  "✅", "👀", "🔥", "⭐", "🙈", "😂",
];

/** One-tap openers on an empty chat. */
export const STARTERS_DIRECT = ["Hi! 👋", "Thanks for connecting 🙂", "Would love to hear about your work", "Free for a quick chat this week?"];
export const STARTERS_GROUP = ["Hi everyone! 👋", "Welcome to the group 🌱", "Shall we set a time to meet?"];
