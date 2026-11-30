import { ROLE_BADGE, ROLE_LABEL, type Role } from "@/lib/types";
export function Badge({ role }: { role: Role }) {
  return <span className={`inline-block max-w-full truncate align-middle whitespace-nowrap rounded-full border px-2 py-px text-xs font-bold ${ROLE_BADGE[role]}`}>{ROLE_LABEL[role]}</span>;
}
