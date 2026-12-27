/** @type {import('tailwindcss').Config} */
const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // theme-flipping tokens (driven by CSS vars in index.css)
        paper: v("paper"), // canvas
        card: v("card"), // sheets
        snow: v("snow"), // hover wash / inline code
        ink: v("ink"), // primary text + line source
        slate: v("slate"), // secondary text
        faint: v("faint"), // tertiary / captions
        accent: v("accent"), // brand violet: actions, links, leader lines
        signal: v("signal"), // a call in progress on the contract drawing
        // constant tokens for the code surfaces, dark in both themes
        ink2: "#0F0D28", // the surface
        bone: "#ECEBFA", // primary text
        mist: "#A09CC8", // secondary text
        green: "#3FB950", // "ok" status, as in the CLI
        grape: "#A78BFA", // brand (the CLI's accent)
      },
      fontFamily: {
        display: ["Barlow Semi Condensed", "Barlow", "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ["Barlow", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      keyframes: {
        blink: { "0%,100%": { opacity: 1 }, "50%": { opacity: 0 } },
      },
      animation: {
        blink: "blink 1.05s step-end infinite",
      },
    },
  },
  plugins: [],
};
