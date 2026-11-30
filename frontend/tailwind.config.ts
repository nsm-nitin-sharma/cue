import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/features/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        paper: {
          DEFAULT: "rgb(var(--c-paper) / <alpha-value>)",
          elevated: "rgb(var(--c-paper-elevated) / <alpha-value>)",
          subtle: "rgb(var(--c-paper-subtle) / <alpha-value>)",
          wash: "rgb(var(--c-paper-wash) / <alpha-value>)",
        },
        ink: {
          DEFAULT: "rgb(var(--c-ink) / <alpha-value>)",
          secondary: "rgb(var(--c-ink-secondary) / <alpha-value>)",
          muted: "rgb(var(--c-ink-muted) / <alpha-value>)",
          faint: "rgb(var(--c-ink-faint) / <alpha-value>)",
        },
        rule: {
          DEFAULT: "rgb(var(--c-rule) / <alpha-value>)",
          strong: "rgb(var(--c-rule-strong) / <alpha-value>)",
        },
        // Enterprise Precision Accent (Cobalt in Classic, Glacial Sky-Cyan in Obsidian Studio)
        vermilion: {
          DEFAULT: "rgb(var(--c-vermilion) / <alpha-value>)",
          hover: "rgb(var(--c-vermilion-hover) / <alpha-value>)",
          soft: "rgb(var(--c-vermilion-soft) / <alpha-value>)",
          ring: "var(--c-vermilion-ring)",
        },
        sage: {
          DEFAULT: "rgb(var(--c-sage) / <alpha-value>)",
          soft: "rgb(var(--c-sage-soft) / <alpha-value>)",
        },
        ochre: {
          DEFAULT: "rgb(var(--c-ochre) / <alpha-value>)",
          soft: "rgb(var(--c-ochre-soft) / <alpha-value>)",
        },
        crimson: {
          DEFAULT: "rgb(var(--c-crimson) / <alpha-value>)",
          soft: "rgb(var(--c-crimson-soft) / <alpha-value>)",
        },
      },
      fontFamily: {
        sans: [
          "var(--font-sans)",
          "var(--font-devanagari)",
          "system-ui",
          "sans-serif",
        ],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      boxShadow: {
        slip: "0 1px 2px rgba(16, 24, 40, 0.04), 0 4px 12px rgba(16, 24, 40, 0.03)",
        dock: "0 10px 30px rgba(16, 24, 40, 0.08), 0 1px 3px rgba(16, 24, 40, 0.05)",
        orb: "0 8px 24px rgba(15, 23, 42, 0.22)",
      },
      keyframes: {
        "halo-idle": {
          "0%, 100%": { transform: "scale(1)", opacity: "0.38" },
          "50%": { transform: "scale(1.14)", opacity: "0.12" },
        },
        "halo-outer": {
          "0%, 100%": { transform: "scale(1.04)", opacity: "0.22" },
          "50%": { transform: "scale(1.26)", opacity: "0.05" },
        },
        "slip-in": {
          "0%": { opacity: "0", transform: "translateY(6px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        "halo-idle": "halo-idle 4s ease-in-out infinite",
        "halo-outer": "halo-outer 5.2s ease-in-out infinite",
        "slip-in": "slip-in 0.22s cubic-bezier(0.22, 1, 0.36, 1) forwards",
      },
    },
  },
  plugins: [],
};

export default config;
