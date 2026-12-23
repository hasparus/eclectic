import { createRequire } from "node:module";
import { resolve } from "node:path";
import typescriptParser from "@typescript-eslint/parser";
import { parseForESLint as parseAstro } from "astro-eslint-parser";

export function parseForESLint(
  sourceText: string,
  {
    filePath = "input.astro",
    project = false,
  }: { filePath?: string; project?: boolean | string } = {},
): ReturnType<typeof parseAstro> {
  if (typeof project !== "boolean" && !(typeof project === "string" && project.trim())) {
    throw new TypeError("Astro project must be a boolean or a tsconfig path");
  }
  if (project) {
    const require = createRequire(resolve("package.json"));
    const { version } = require("typescript");
    if (!/^[56]\./.test(version)) throw new Error("Astro project mode needs TypeScript 5 or 6");
  }
  return parseAstro(sourceText, {
    filePath,
    parser: typescriptParser,
    project,
    projectService: false,
    sourceType: "module",
    loc: true,
    range: true,
    tokens: true,
    comment: true,
  });
}
