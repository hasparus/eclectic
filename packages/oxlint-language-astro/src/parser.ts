import typescriptParser from "@typescript-eslint/parser";
import { parseForESLint as parseAstro } from "astro-eslint-parser";

export function parseForESLint(
  sourceText: string,
  { filePath = "input.astro" }: { filePath?: string } = {},
): ReturnType<typeof parseAstro> {
  return parseAstro(sourceText, {
    filePath,
    parser: typescriptParser,
    project: false,
    projectService: false,
    sourceType: "module",
    loc: true,
    range: true,
    tokens: true,
    comment: true,
  });
}
