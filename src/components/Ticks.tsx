/** Message ticks, like WhatsApp: one tick = sent, two ticks = delivered, two coral ticks = read.
 *  In a group, "delivered" and "read" mean everyone else in the group has it. */
export type Receipt = { delivered_upto: string | null; read_upto: string | null; others: number };
export type TickState = "sent" | "delivered" | "read";

export function tickState(createdAt: string, r: Receipt | null | undefined): TickState | null {
  if (!r) return null; // the receipts aren't available (database update 038 not run yet)
  if (r.others === 0) return "sent";
  const t = Date.parse(createdAt);
  if (r.read_upto && Date.parse(r.read_upto) >= t) return "read";
  if (r.delivered_upto && Date.parse(r.delivered_upto) >= t) return "delivered";
  return "sent";
}

const LABEL: Record<TickState, string> = { sent: "Sent", delivered: "Delivered", read: "Read" };

export function Ticks({ state, group = false, tone = "" }: { state: TickState | null; group?: boolean; tone?: string }) {
  if (!state) return null;
  const label = state === "sent" ? LABEL.sent : group ? `${LABEL[state]} by everyone` : LABEL[state];
  const colour = state === "read" ? "text-accentink" : `opacity-60 ${tone}`; // tone: colour for sent/delivered
  return (
    <svg width={state === "sent" ? 13 : 18} height={12} viewBox={state === "sent" ? "0 0 13 12" : "0 0 18 12"} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round"
      className={`inline-block shrink-0 align-[-1px] ${colour}`} role="img" aria-label={label}>
      <title>{label}</title>
      <path d="M1.5 6.5 4.8 9.8 11.5 2.2" />
      {state !== "sent" && <path d="M7.7 8.9l.9.9 7.9-7.6" />}
    </svg>
  );
}
