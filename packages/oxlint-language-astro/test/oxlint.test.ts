import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Linter } from "eslint";
import astro from "eslint-plugin-astro";

import * as parser from "../src/parser.js";

const cli = process.env.OXLINT_EXPERIMENTAL_CLI;
const root = fileURLToPath(new URL("../", import.meta.url));
const integration = test.skipIf(!cli);

type Diagnostic = {
  filename: string;
  code: string;
  labels: [{ span: { offset: number; length: number; line: number } }];
};

function lint(files: string[], { fix = false, config = "examples/experimental-oxlint.json" } = {}) {
  if (!cli) throw new Error("Set OXLINT_EXPERIMENTAL_CLI to the built CLI");
  const result = spawnSync(
    process.env.OXLINT_NODE ?? "node",
    [
      cli,
      "-c",
      config,
      "--format",
      "json",
      "--report-unused-disable-directives",
      ...(fix ? ["--fix"] : []),
      ...files,
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (result.error) throw result.error;
  expect(result.status, result.stderr + result.stdout).toBe(fix ? 0 : 1);
  const report = JSON.parse(result.stdout) as {
    number_of_files: number;
    diagnostics: Diagnostic[];
  };
  expect(report.number_of_files).toBe(files.length);
  return report.diagnostics.map(({ filename, code, labels }) => {
    const { offset, length, line } = labels[0].span;
    const original = readFileSync(join(root, filename));
    return { filename, line, code, text: original.subarray(offset, offset + length).toString() };
  });
}

integration("Astro and Tailwind rules report the original UTF-8 byte spans", () => {
  const example = "examples/Example.astro";
  const filename = "examples/Tailwind.astro";
  const reports = lint([example, filename]);
  const code = "better-tailwindcss(no-unknown-classes)";
  expect(reports.sort((a, b) => a.line - b.line)).toEqual([
    { filename: example, line: 1, code: "astro(no-set-html-directive)", text: "set:html" },
    { filename, line: 4, code, text: "invalid-template-utility-probe" },
    { filename, line: 5, code, text: "invalid-list-utility-probe" },
    { filename, line: 6, code, text: "invalid-nested-class-probe" },
  ]);
});

integration("one pass checks frontmatter, unsuppressed markup and both client scripts", () => {
  const filename = "examples/Mixed.astro";
  const reports = lint([filename]);
  const debuggerRule = { filename, code: "eslint(no-debugger)", text: "debugger;" };
  expect(reports.sort((a, b) => a.line - b.line)).toEqual([
    { filename, line: 5, code: "eslint(no-unused-vars)", text: "unused" },
    { ...debuggerRule, line: 6 },
    { filename, line: 10, code: "astro(no-set-html-directive)", text: "set:html" },
    { ...debuggerRule, line: 13 },
    { ...debuggerRule, line: 16 },
  ]);
});

integration(
  "type-aware JS rules resolve imports inside Astro template expressions",
  () => {
    const filename = "examples/typed/Typed.astro";
    const reports = lint([filename], { config: "examples/typed/experimental-oxlint.json" });
    expect(reports.sort((a, b) => a.line - b.line)).toEqual([
      { filename, line: 3, code: "eslint(no-debugger)", text: "debugger;" },
      { filename, line: 5, code: "typed(no-misused-promises)", text: "save()" },
      { filename, line: 7, code: "typed(no-floating-promises)", text: "save();" },
      { filename, line: 8, code: "astro(no-set-html-directive)", text: "set:html" },
      { filename, line: 9, code: "eslint(no-debugger)", text: "debugger;" },
      {
        filename,
        line: 10,
        code: "better-tailwindcss(no-unknown-classes)",
        text: "invalid-typed-client",
      },
    ]);
  },
  30_000,
);

integration(
  "JS rules see separate client programs, not JSON, with local and markup directives",
  () => {
    const directory = mkdtempSync(join(root, "client-test-"));
    try {
      const file = join(directory, "Client.astro");
      const filename = relative(root, file);
      writeFileSync(
        file,
        [
          "<p>🌵</p>",
          "<script>",
          "  // eslint-disable-next-line better-tailwindcss/no-unknown-classes",
          "  cn('ignore-this-one');",
          "  cn('invalid-first-client');",
          "</script>",
          '<script type="application/json">{"text":"not-a-class"}</script>',
          '<script type="text/plain">cn("not-js")</script>',
          "<!-- eslint-disable better-tailwindcss/no-unknown-classes -->",
          "<script>cn('also-ignored');</script>",
          "<!-- eslint-enable better-tailwindcss/no-unknown-classes -->",
          "<script is:inline>cn('invalid-last-client');</script>",
        ].join("\r\n"),
      );
      const code = "better-tailwindcss(no-unknown-classes)";
      expect(lint([filename]).sort((a, b) => a.line - b.line)).toEqual([
        { filename, line: 5, code, text: "invalid-first-client" },
        { filename, line: 12, code, text: "invalid-last-client" },
      ]);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
);

const tailwind = process.env.OXLINT_TAILWINDCSS;
test.skipIf(!cli || !tailwind)(
  "oxlint-tailwindcss checks and fixes all three Astro regions once",
  () => {
    const directory = mkdtempSync(join(root, "tailwind-test-"));
    try {
      const file = join(directory, "Card.astro");
      const filename = relative(root, file);
      const config = relative(root, join(directory, "config.json"));
      const options = {
        categories: { correctness: "off" },
        languagePlugins: ["../dist/index.js"],
        jsPlugins: [tailwind],
        settings: { tailwindcss: { entryPoint: "examples/tailwind.css" } },
        rules: {
          "tailwindcss/no-duplicate-classes": "error",
          "tailwindcss/no-unknown-classes": "error",
          "tailwindcss/enforce-sort-order": "error",
        },
      };
      writeFileSync(join(root, config), JSON.stringify(options));
      const source = [
        "---",
        "const x = cn('flex flex');",
        "---",
        '<p title="Título 🌵" class="grid grid">Hi</p>',
        "<div class:list={['p-4', x && 'itms-center']} />",
        "<div class:list={{'p-2 p-2': x, 'invalid-key': x}} />",
        '<div data:list="not-a-class" />',
        "<script>",
        "  const x = cn('p-4 flex');",
        "</script>",
        "<script is:inline>cn('block block')</script>",
        "<div class:list={{flxe: x, [x]: 'not-a-class'}} />",
      ].join("\r\n");
      writeFileSync(file, source);
      const duplicate = "tailwindcss(no-duplicate-classes)";
      const unknown = "tailwindcss(no-unknown-classes)";
      expect(
        lint([filename], { config }).sort(
          (a, b) => a.line - b.line || a.text.localeCompare(b.text),
        ),
      ).toEqual([
        { filename, line: 2, code: duplicate, text: "'flex flex'" },
        { filename, line: 4, code: duplicate, text: '"grid grid"' },
        { filename, line: 5, code: unknown, text: "'itms-center'" },
        { filename, line: 6, code: unknown, text: "'invalid-key'" },
        { filename, line: 6, code: duplicate, text: "'p-2 p-2'" },
        { filename, line: 9, code: "tailwindcss(enforce-sort-order)", text: "'p-4 flex'" },
        { filename, line: 11, code: duplicate, text: "'block block'" },
        { filename, line: 12, code: unknown, text: "flxe" },
      ]);
      const valid = source
        .replace("itms-center", "items-center")
        .replace("invalid-key", "hidden")
        .replace("flxe", "flex");
      writeFileSync(file, valid);
      expect(lint([filename], { config, fix: true })).toEqual([]);
      const fixed = valid
        .replace("flex flex", "flex")
        .replace("grid grid", "grid")
        .replace("p-2 p-2", "p-2")
        .replace("p-4 flex", "flex p-4")
        .replace("block block", "block");
      expect(readFileSync(file, "utf8")).toBe(fixed);
      expect(lint([filename], { config, fix: true })).toEqual([]);
      expect(readFileSync(file, "utf8")).toBe(fixed);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  },
  30_000,
);

integration("native and Astro fixes compose without changing Unicode or line endings", () => {
  const directory = mkdtempSync(join(root, "fix-test-"));
  try {
    const file = join(directory, "Fix.astro");
    const source = '---\r\nlet name = "🌵";\r\n---\r\n<p set:text={name} />\r\n';
    writeFileSync(file, source);
    expect(lint([relative(root, file)], { fix: true })).toEqual([]);
    const baseline = new Linter().verifyAndFix(
      source,
      [
        {
          files: ["**/*.astro"],
          languageOptions: { parser },
          plugins: { astro },
          rules: { "prefer-const": "error", "astro/no-set-text-directive": "error" },
        },
      ],
      { filename: "Fix.astro" },
    );
    expect(baseline.messages).toEqual([]);
    expect(baseline.output).toContain('const name = "🌵";\r\n');
    expect(baseline.output).toContain("{name}</p>\r\n");
    expect(readFileSync(file, "utf8")).toBe(baseline.output);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
