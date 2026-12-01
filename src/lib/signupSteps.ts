// The three sign-up steps and the "Where did you get stuck?" answers (fix 036). Shared by the help email,
// the public /signup-help page and Admin > Sign-ups, so the wording is the same everywhere.

export type SignupStep = "code" | "password" | "profile";

export const STEPS: { key: SignupStep; title: string; short: string; tips: string[] }[] = [
  {
    key: "code",
    title: "Verify your email",
    short: "Get a 6-digit code by email and type it in.",
    tips: [
      "Open the sign-up page, type the same email address and tap \"Send me a code\".",
      "The code can take a minute to arrive. Check Spam, Promotions and Updates too.",
      "Use the code from the newest email. Asking for a new code makes the older ones stop working.",
      "Codes expire after a while, so type it in soon after it arrives.",
    ],
  },
  {
    key: "password",
    title: "Add your name and a password",
    short: "Type your full name and choose a password.",
    tips: [
      "If you closed the page at this step, just sign up again with the same email. You'll get a fresh code and land back here.",
      "Type your full name, then a password of at least 8 characters, twice.",
      "From then on you sign in with your email (or phone number) and this password.",
    ],
  },
  {
    key: "profile",
    title: "Set up your profile",
    short: "A few details so others know who you are, then tick two boxes.",
    tips: [
      "Sign in with your email and password. You'll land on \"Set up your profile\".",
      "Pick what fits you best: registered psychologist, psychology professional, researcher or student.",
      "Registered psychologists also add their licence number and registering body. Everything else can wait.",
      "Tick \"I'll follow the Community guidelines\" and the Terms and Privacy box, then tap \"Enter PsyHuddle\".",
      "Forgot your password? Tap \"Forgot password?\" on the sign-in page and we'll email you a code.",
    ],
  },
];

export const STEP_LABEL: Record<SignupStep, string> = { code: "Email code", password: "Name and password", profile: "Profile" };

export const REASONS: { key: string; label: string; step?: SignupStep }[] = [
  { key: "no_code", label: "I didn't get the code", step: "code" },
  { key: "code_failed", label: "The code didn't work", step: "code" },
  { key: "password", label: "I couldn't set my name or password", step: "password" },
  { key: "profile", label: "The profile form was confusing", step: "profile" },
  { key: "not_sure", label: "I wasn't sure PsyHuddle is for me" },
  { key: "other", label: "Something else" },
];
export const REASON_LABEL: Record<string, string> = Object.fromEntries(REASONS.map((r) => [r.key, r.label]));

/** Where the main button in the email and on the help page takes them for their step. */
export const stepLink = (step: SignupStep) => (step === "profile" ? "/login?next=%2Fonboarding" : "/signup");
export const stepButton = (step: SignupStep) => (step === "code" ? "Get a new code" : step === "password" ? "Finish signing up" : "Sign in and finish");
