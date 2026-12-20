import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: { extend: {
    colors: { ink: "#0e1012", panel: "#16191d", line: "#262b31", bone: "#ece9e2", mute: "#8a9199", ice: "#8fe3ff", warn: "#f2b35e" },
    fontFamily: { sans: ['"DM Sans Variable"', "system-ui", "sans-serif"], display: ['"Bricolage Grotesque Variable"', "system-ui", "sans-serif"] },
  } },
  plugins: [],
} satisfies Config;
