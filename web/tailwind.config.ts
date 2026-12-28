import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{js,ts,jsx,tsx}", "./components/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          50: "#EDF2FF",
          100: "#DBE4FF",
          500: "#4C6EF5",
          600: "#3B5BDB",
          700: "#364FC7",
        },
      },
    },
  },
  plugins: [],
};

export default config;
