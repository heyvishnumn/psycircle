import type { Config } from "tailwindcss";
export default {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { ink: "#0F2A2E", coral: "#F59E7B", cream: "#F4F1EC", mist: "#E6E1D8" },
      fontFamily: { serif: ["var(--font-fraunces)", "serif"], sans: ["var(--font-jakarta)", "sans-serif"] },
    },
  },
  plugins: [],
} satisfies Config;
