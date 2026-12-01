// Pick-lists shared by the profile form and the referral directory filters.
export const SPECIALISATIONS = ["Anxiety", "Depression", "Trauma / PTSD", "Child and adolescent", "Couples and family", "Addiction", "OCD", "Grief", "Eating disorders", "Neurodevelopmental (ADHD, autism)", "Psychological assessment", "Neuropsychology", "Geriatric", "Workplace / organisational", "Health psychology", "Forensic", "Sports psychology", "School / educational", "Crisis intervention", "Sexuality and gender", "Research"];
export const APPROACHES = ["CBT", "DBT", "ACT", "Psychodynamic", "EMDR", "Mindfulness-based", "Person-centred", "Family systems", "Solution-focused", "Narrative", "Schema therapy", "Play therapy"];
export const SESSION_MODES = ["Online (video)", "In-person", "Phone", "Home visits", "Group sessions"];
export const LANGUAGES = ["English", "Hindi", "Bengali", "Marathi", "Telugu", "Tamil", "Gujarati", "Urdu", "Kannada", "Odia", "Malayalam", "Punjabi", "Assamese", "Konkani", "Sindhi", "Kashmiri", "Nepali", "Arabic", "French", "German", "Spanish"];

// Session-mode filter in the referral directory. Each maps to the profile session_modes that count as a match.
export const MODE_MATCH: Record<string, string[]> = {
  online: ["Online (video)", "Phone"],
  in_person: ["In-person", "Home visits"],
};
