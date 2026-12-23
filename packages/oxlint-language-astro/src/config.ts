import { fileURLToPath } from "node:url";

type Tailwind = { entryPoint: string; ignore?: string[] };

const rules = {
  "astro/missing-client-only-directive-value": "error",
  "astro/no-conflict-set-directives": "error",
  "astro/no-deprecated-astro-canonicalurl": "error",
  "astro/no-deprecated-astro-fetchcontent": "error",
  "astro/no-deprecated-astro-resolve": "error",
  "astro/no-deprecated-getentrybyslug": "error",
  "astro/no-exports-from-components": "error",
  "astro/no-prerender-export-outside-pages": "error",
  "astro/no-unused-define-vars-in-style": "error",
  "typescript/no-floating-promises": "error",
  "typescript/no-misused-promises": "error",
} as const;

export function astroConfig({ tailwind }: { tailwind?: Tailwind } = {}) {
  const jsPlugins = ["eslint-plugin-astro"];
  const checks: Record<string, "error" | ["error", Tailwind]> = { ...rules };
  if (tailwind) {
    jsPlugins.push("eslint-plugin-better-tailwindcss");
    checks["better-tailwindcss/no-unknown-classes"] = ["error", tailwind];
  }
  return {
    languagePlugins: [fileURLToPath(new URL("./index.js", import.meta.url))],
    overrides: [{ files: ["**/*.astro"], jsPlugins, rules: checks }],
  };
}
