import { astroConfig } from "@hasparus/oxlint-language-astro/config";

const astro = astroConfig({ tailwind: { entryPoint: "../tailwind.css" } });

export default {
  ...astro,
  overrides: [
    ...astro.overrides,
    {
      files: ["**/*.astro"],
      rules: {
        "no-debugger": "error",
        "no-unused-vars": "error",
        "prefer-const": "error",
        "astro/no-set-html-directive": "error",
        "astro/no-set-text-directive": "error",
        "better-tailwindcss/enforce-consistent-class-order": [
          "error",
          { entryPoint: "../tailwind.css" },
        ],
      },
    },
  ],
};
