import type { Config } from "tailwindcss";
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Colours come from the active theme in globals.css, so the whole palette can be swapped in one place.
      colors: { brand: v("brand"), brand2: v("brand2"), accent: v("accent"), onaccent: v("onaccent"), ink: v("ink"), coral: v("accent"), cream: v("bg"), mist: v("line"), soft: v("soft") },
      fontFamily: { serif: ["var(--font-jakarta)", "sans-serif"], sans: ["var(--font-jakarta)", "sans-serif"] },
      boxShadow: { card: "0 1px 2px rgb(var(--ink) / 0.04), 0 4px 16px rgb(var(--ink) / 0.06)", pop: "0 12px 40px rgb(var(--ink) / 0.18)" },
    },
  },
  plugins: [],
} satisfies Config;
