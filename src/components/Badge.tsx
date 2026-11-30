import { ROLE_BADGE, ROLE_LABEL, type Role } from "@/lib/types";
export function Badge({ role }: { role: Role }) {
  return <span className={`inline-block whitespace-nowrap rounded-md border px-1.5 py-px text-[11px] font-semibold ${ROLE_BADGE[role]}`}>{ROLE_LABEL[role]}</span>;
}
