import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../examples/mapped/", import.meta.url));
const cli = process.env.OXLINT_EXPERIMENTAL_CLI;
const mapped = test.skipIf(!cli || !process.env.OXLINT_TSGOLINT_PATH);

type Diagnostic = {
  code?: string;
  message: string;
  labels: { span: { offset: number; length: number; line: number } }[];
};

function lint(file: string, { fix = false, typed = true, config = "" } = {}) {
  if (!cli) throw new Error("Missing Oxlint build");
  const result = spawnSync(
    process.env.OXLINT_NODE ?? "node",
    [
      cli,
      ...(typed ? ["--type-aware", "--run-external-code"] : []),
      "--report-unused-disable-directives",
      "-f",
      "json",
      ...(config ? ["-c", config] : []),
      ...(fix ? ["--fix"] : []),
      file,
    ],
    { cwd: root, encoding: "utf8", timeout: 25_000 },
  );
  if (result.error) throw result.error;
  expect(result.stderr).toBe("");
  const report = JSON.parse(result.stdout) as {
    diagnostics: Diagnostic[];
    number_of_files: number;
  };
  expect(report.number_of_files).toBe(1);
  expect(result.status, result.stdout).toBe(report.diagnostics.length ? 1 : 0);
  const bytes = readFileSync(join(root, file));
  return report.diagnostics
    .map(({ code, labels, message }) => {
      const { line, offset, length } = labels[0]!.span;
      return {
        line,
        offset,
        code: code ?? message,
        text: bytes.subarray(offset, offset + length).toString(),
      };
    })
    .sort((a, b) => a.offset - b.offset)
    .map(({ line, code, text }) => [line, code, text]);
}

function withFile(source: string, run: (file: string) => void) {
  const temp = mkdtempSync(join(root, "src", "test-"));
  const file = join(temp, "Test.astro");
  try {
    writeFileSync(file, source);
    run(relative(root, file));
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const unknown = "better-tailwindcss(no-unknown-classes)";
const floating = "typescript(no-floating-promises)";
const misused = "typescript(no-misused-promises)";

mapped(
  "one run checks imported types, markup, Tailwind and native client rules",
  () => {
    const reports = lint("src/Card.astro");
    expect(reports).toEqual([
      [5, floating, "save()"],
      [7, unknown, "invalid-template"],
      [8, unknown, "invalid-list"],
      [8, unknown, "invalid-key"],
      [9, misused, "save()"],
      [10, "astro(no-set-html-directive)", "set:html"],
      [13, floating, "save()"],
      [14, unknown, "invalid-client"],
      [15, "eslint(no-debugger)", "debugger;"],
    ]);
    expect(lint("src/Card.astro", { typed: false })).toEqual(
      reports.filter(([, code]) => code !== misused && code !== floating),
    );
  },
  30_000,
);

mapped(
  "native, Astro and Tailwind fixes leave mapped byte spans and CRLF intact",
  () => {
    const source = [
      "---",
      'let title = "🌵";',
      'cn("p-4 flex");',
      "---",
      '<p class="p-2 grid"><span set:text={title}/></p>',
      '<script>cn("p-6 block");</script>',
      "",
    ].join("\r\n");
    withFile(source, (file) => {
      const order = "better-tailwindcss(enforce-consistent-class-order)";
      expect(lint(file).map(([line, code]) => [line, code])).toEqual([
        [2, "eslint(prefer-const)"],
        [3, order],
        [5, order],
        [5, "astro(no-set-text-directive)"],
        [6, order],
      ]);
      const fixed = source
        .replace("let title", "const title")
        .replace("p-4 flex", "flex p-4")
        .replace("p-2 grid", "grid p-2")
        .replace("p-6 block", "block p-6")
        .replace("set:text={title}/>", ">{title}</span>");
      for (let pass = 0; pass < 2; pass++) {
        expect(lint(file, { fix: true })).toEqual([]);
        expect(readFileSync(join(root, file), "utf8")).toBe(fixed);
      }
    });
  },
  30_000,
);

mapped(
  "ordinary JS plugins still check client scripts and TypeScript files",
  () => {
    const source = [
      "---",
      'localStorage.getItem("server");',
      "---",
      '<p>{localStorage.getItem("template")}</p>',
      '<script>localStorage.getItem("browser");</script>',
    ].join("\n");
    withFile(source, (file) => {
      const dir = dirname(file);
      const config = join(dir, "oxlint.config.ts");
      writeFileSync(
        join(root, dir, "probe.mjs"),
        `
      export default {
        meta: { name: "probe" },
        rules: { "no-storage": {
          create(context) {
            return { Identifier(node) {
              if (node.name === "localStorage") context.report({ node, message: "Storage access" });
            } };
          },
        } },
      };
    `,
      );
      writeFileSync(
        join(root, config),
        `
      import base from "../../oxlint.config.ts";
      export default {
        ...base,
        jsPlugins: ["./probe.mjs"],
        rules: { "probe/no-storage": "error", "typescript/no-floating-promises": "error" },
      };
    `,
      );
      const control = join(dir, "Control.ts");
      writeFileSync(join(root, control), 'localStorage.getItem("control");\nPromise.resolve(1);');
      const storage = ["probe(no-storage)", "localStorage"];
      expect(lint(file, { config })).toEqual([
        [2, ...storage],
        [4, ...storage],
        [5, ...storage],
      ]);
      expect(lint(control, { config })).toEqual([
        [1, ...storage],
        [2, floating, "Promise.resolve(1)"],
      ]);
    });
  },
  30_000,
);

mapped(
  "frontmatter block directives cover markup but not independent client scripts",
  () => {
    withFile(
      [
        "---",
        "/* eslint-disable better-tailwindcss/no-unknown-classes, typescript/no-misused-promises, no-debugger */",
        "const title = '🌵'; debugger;",
        "---",
        '<p class="ignored-template">{Promise.resolve(title) ? title : null}</p>',
        '<script>cn("invalid-client"); debugger; if (Promise.resolve(1)) alert(1);</script>',
        '<p class:list={["ignored-list"]} />',
        "<!-- eslint-enable better-tailwindcss/no-unknown-classes, typescript/no-misused-promises -->",
        '<p class="invalid-template">{Promise.resolve(title) ? title : null}</p>',
      ].join("\r\n"),
      (file) => {
        expect(lint(file)).toEqual([
          [6, unknown, "invalid-client"],
          [6, "eslint(no-debugger)", "debugger;"],
          [6, misused, "Promise.resolve(1)"],
          [9, unknown, "invalid-template"],
          [9, misused, "Promise.resolve(title)"],
        ]);
      },
    );
  },
  30_000,
);
