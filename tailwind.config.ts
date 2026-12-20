import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: { extend: {
    colors: { ink: "#0e0e10", panel: "#232327", raised: "#3e3e45", line: "#3e3e45", bone: "#f2f2f5", silver: "#c9c9d2", mute: "#9a9aa6", warn: "#ff9d8a" },
    fontFamily: { sans: ['"DM Sans Variable"', "system-ui", "sans-serif"], display: ['"Bricolage Grotesque Variable"', "system-ui", "sans-serif"] },
  } },
  plugins: [],
} satisfies Config;
