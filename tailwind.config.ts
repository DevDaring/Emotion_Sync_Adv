import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: {
          950: "#070912",
          900: "#0b0f1a",
          800: "#121829",
          700: "#1b2236",
          600: "#2a3350",
        },
        brand: {
          400: "#7c9bff",
          500: "#5b78f6",
          600: "#4860e0",
        },
        accent: {
          400: "#36e0c8",
          500: "#19c2a8",
        },
      },
      fontFamily: {
        sans: ["var(--font-sans)", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(124,155,255,0.15), 0 18px 50px -12px rgba(91,120,246,0.35)",
      },
    },
  },
  plugins: [],
};

export default config;
