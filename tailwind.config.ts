import type { Config } from "tailwindcss";
export default {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: { extend: {
    colors: { ink: "#0b0b0a", panel: "#1a1917", raised: "#26241f", line: "#322f29", bone: "#f4f1e8", mute: "#a09b8e", gold: "#ffd500", warn: "#ff9466" },
    fontFamily: { sans: ['"DM Sans Variable"', "system-ui", "sans-serif"], display: ['"Bricolage Grotesque Variable"', "system-ui", "sans-serif"] },
  } },
  plugins: [],
} satisfies Config;
