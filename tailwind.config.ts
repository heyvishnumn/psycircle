import type { Config } from "tailwindcss";
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Colours come from the theme in globals.css, so the whole palette can be swapped in one place.
      colors: {
        brand: v("brand"), brand2: v("brand2"), brandink: v("brandink"), onbrand: v("onbrand"),
        accent: v("accent"), accentink: v("accentink"), onaccent: v("onaccent"),
        ink: v("ink"), ink2: v("ink2"), muted: v("muted"), coral: v("accent"), peach: v("accent"),
        cream: v("bg"), surface: v("surface"), soft: v("soft"), mist: v("line"), nav: v("nav"),
        c1: v("c1"), c2: v("c2"), ok: v("ok"), danger: v("danger"),
      },
      fontFamily: {
        sans: ["var(--font-body)", "system-ui", "sans-serif"],
        serif: ["var(--font-body)", "system-ui", "sans-serif"],
        display: ["var(--font-display)", "var(--font-body)", "sans-serif"],
      },
      boxShadow: { card: "0 1px 0 rgb(15 61 46 / 0.06)", pop: "0 18px 40px -12px rgb(15 61 46 / 0.35)" },
    },
  },
  plugins: [],
} satisfies Config;
