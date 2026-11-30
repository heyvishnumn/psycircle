// Shared lists for Mentorship and the Research board.
export const MENTOR_TOPICS = [
  "Career guidance", "Higher studies & admissions", "Clinical skills", "Research methods", "Statistics & data",
  "Thesis & dissertation", "Licensing & RCI", "Private practice", "Writing & publishing", "Interviews & job hunting",
  "Supervision & ethics", "Wellbeing & burnout",
];

export const RESEARCH_KINDS = {
  participants: { label: "Participants needed", short: "Participants", tone: "bg-accent/15 text-accentink" },
  coauthor: { label: "Co-author wanted", short: "Co-authors", tone: "bg-brand/25 text-ink" },
  supervisor: { label: "Looking for a supervisor", short: "Supervisors", tone: "bg-[#FFE7A3] text-[#5C4300]" },
  collaborator: { label: "Collaborator wanted", short: "Collaborators", tone: "bg-soft text-ink2" },
} as const;
export type ResearchKind = keyof typeof RESEARCH_KINDS;

export const RESEARCH_TOPICS = [
  "Clinical", "Counselling", "Child & adolescent", "Neuropsychology", "Cognitive", "Developmental",
  "Social", "Health", "Organisational", "Forensic", "Educational", "Other",
];

export const MODE_LABEL: Record<string, string> = { online: "Online", in_person: "In person", either: "Online or in person" };
