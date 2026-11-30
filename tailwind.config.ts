import type { Config } from "tailwindcss";
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Colours come from the theme in globals.css, so the whole palette can be swapped in one place.
      colors: {
        brand: v("brand"), brand2: v("brand2"), onbrand: v("onbrand"), accent: v("accent"), onaccent: v("onaccent"),
        ink: v("ink"), ink2: v("ink2"), muted: v("muted"), coral: v("accent"), peach: v("accent"),
        cream: v("bg"), surface: v("surface"), soft: v("soft"), mist: v("line"), nav: v("nav"),
        c1: v("c1"), c2: v("c2"), ok: v("ok"), danger: v("danger"),
      },
      fontFamily: { serif: ["var(--font-figtree)", "sans-serif"], sans: ["var(--font-figtree)", "sans-serif"] },
      boxShadow: { card: "0 1px 2px rgb(0 0 0 / 0.2)", pop: "0 16px 48px rgb(0 0 0 / 0.45)" },
    },
  },
  plugins: [],
} satisfies Config;
