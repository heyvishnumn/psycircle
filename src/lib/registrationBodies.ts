// Licensing and registration bodies for psychologists, grouped by country.
// Members still self-report their licence; nothing here is verified.
// A body the list misses can always be typed in with "Other (type it)".

const MIDDLE_EAST = "MEPA (Middle East Psychological Association)";

export const BODIES_BY_COUNTRY: Record<string, string[]> = {
  "India": ["RCI (Rehabilitation Council of India)", "IACP (Indian Association of Clinical Psychologists)", "NAOP (National Academy of Psychology, India)"],
  "United Arab Emirates": ["DHA (Dubai Health Authority)", "DOH (Department of Health, Abu Dhabi)", "MOHAP (Ministry of Health and Prevention, UAE)", "EHS (Emirates Health Services)", "DHCA (Dubai Healthcare City Authority)", "Emirates Psychological Association", MIDDLE_EAST],
  "Qatar": ["MOPH Qatar (Department of Healthcare Professions, formerly QCHP)", MIDDLE_EAST],
  "Saudi Arabia": ["SCFHS (Saudi Commission for Health Specialties)", MIDDLE_EAST],
  "Bahrain": ["NHRA (National Health Regulatory Authority, Bahrain)", MIDDLE_EAST],
  "Oman": ["MOH Oman (Ministry of Health)", MIDDLE_EAST],
  "Kuwait": ["MOH Kuwait (Ministry of Health)", MIDDLE_EAST],
  "Jordan": [MIDDLE_EAST],
  "Lebanon": [MIDDLE_EAST],
  "Egypt": [MIDDLE_EAST],
  "United Kingdom": ["HCPC (Health and Care Professions Council)", "BPS (British Psychological Society)", "UKCP (UK Council for Psychotherapy)", "BACP (British Association for Counselling and Psychotherapy)"],
  "Ireland": ["PSI (Psychological Society of Ireland)", "CORU (Health and Social Care Professionals Council)"],
  "United States": ["State board of psychology (US)", "APA (American Psychological Association)", "ABPP (American Board of Professional Psychology)", "ASPPB (Association of State and Provincial Psychology Boards)"],
  "Canada": ["Provincial college of psychologists (Canada)", "CPA (Canadian Psychological Association)", "ASPPB (Association of State and Provincial Psychology Boards)"],
  "Australia": ["AHPRA / PsyBA (Psychology Board of Australia)", "APS (Australian Psychological Society)"],
  "New Zealand": ["NZPB (New Zealand Psychologists Board)", "NZPsS (New Zealand Psychological Society)"],
  "South Africa": ["HPCSA (Health Professions Council of South Africa)", "PsySSA (Psychological Society of South Africa)"],
  "Singapore": ["SPS (Singapore Psychological Society)", "SRP (Singapore Register of Psychologists)"],
  "Hong Kong SAR China": ["HKPS (Hong Kong Psychological Society)"],
  "Malaysia": ["MAHPC (Malaysian Allied Health Professions Council)", "LKM (Board of Counsellors Malaysia)", "MSCP (Malaysian Society of Clinical Psychology)"],
  "Philippines": ["PRC Board of Psychology (Philippines)", "PAP (Psychological Association of the Philippines)"],
  "Nepal": ["NHPC (Nepal Health Professional Council)"],
  "Pakistan": ["PPA (Pakistan Psychological Association)"],
  "Bangladesh": ["BCPS (Bangladesh Clinical Psychology Society)"],
  "Kenya": ["CPB (Counsellors and Psychologists Board, Kenya)", "KPA (Kenya Psychological Association)"],
  "Nigeria": ["NPA (Nigerian Psychological Association)"],
  "Germany": ["Psychotherapeutenkammer (Chamber of Psychotherapists)", "BDP (Berufsverband Deutscher Psychologinnen und Psychologen)", "EuroPsy (EFPA)"],
  "Netherlands": ["BIG-register", "NIP (Netherlands Institute of Psychologists)", "EuroPsy (EFPA)"],
};

/** Shown to everyone, whatever their country, because members often hold these from abroad. */
export const INTERNATIONAL_BODIES = [
  "APA (American Psychological Association)",
  "BPS (British Psychological Society)",
  "HCPC (Health and Care Professions Council)",
  "EuroPsy (EFPA)",
  "DHA (Dubai Health Authority)",
  MIDDLE_EAST,
];

export const OTHER_BODY = "Other (type it)";

/** Short names saved by the first version of the form, mapped to today's labels. */
const LEGACY: Record<string, string> = {
  "BPS": "BPS (British Psychological Society)",
  "APA": "APA (American Psychological Association)",
  "HCPC": "HCPC (Health and Care Professions Council)",
  "APS": "APS (Australian Psychological Society)",
};

const ALL_BODIES = Array.from(new Set(Object.values(BODIES_BY_COUNTRY).flat().concat(INTERNATIONAL_BODIES)));

/** Matches a saved value to a listed label, or returns it as it was (a body the member typed). */
export function bodyLabel(saved: string) {
  return LEGACY[saved] || saved;
}

export function isListedBody(saved: string) {
  return ALL_BODIES.includes(bodyLabel(saved));
}

/** Drop-down sections: the member's country first, then international, then everything else. */
export function bodySections(country?: string | null): [string, string[]][] {
  const own = (country && BODIES_BY_COUNTRY[country]) || [];
  const intl = INTERNATIONAL_BODIES.filter((b) => !own.includes(b));
  const rest = ALL_BODIES.filter((b) => !own.includes(b) && !intl.includes(b)).sort((a, b) => a.localeCompare(b));
  const out: [string, string[]][] = [];
  if (own.length) out.push([`In ${country}`, own]);
  out.push(["International", intl]);
  out.push(["Other countries", rest]);
  out.push(["", [OTHER_BODY]]);
  return out;
}
