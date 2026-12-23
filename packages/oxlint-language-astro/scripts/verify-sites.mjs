import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  cpSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { astroConfig } from "../dist/config.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const cli = process.env.OXLINT_EXPERIMENTAL_CLI;
const eslint = "node_modules/eslint/bin/eslint.js";
const unknown = "better-tailwindcss/no-unknown-classes";
const sites = process.argv.slice(2);
assert(
  cli && process.env.OXLINT_TSGOLINT_PATH && sites.length,
  "Set both builds and pass site paths",
);

function run(cwd, ...args) {
  const start = performance.now();
  const { status, error, stdout, stderr } = spawnSync(process.execPath, args, {
    cwd,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: 90_000,
  });
  if (error) throw error;
  assert(status === 0 || status === 1, stderr || stdout);
  if (args[0] === cli) assert.equal(stderr, "");
  return { report: JSON.parse(stdout), ms: Math.round(performance.now() - start) };
}

function compare(cwd, files) {
  const es = run(cwd, eslint, "--format", "json", ...files);
  const ox = run(cwd, cli, "--type-aware", "--run-external-code", "-f", "json", ...files);
  assert.equal(es.report.length, files.length);
  assert.equal(ox.report.number_of_files, files.length);
  const expected = [];
  for (const { filePath, messages } of es.report) {
    const source = readFileSync(filePath, "utf8");
    const lines = source.split("\n");
    const byte = (line, column) =>
      Buffer.byteLength(
        [...lines.slice(0, line - 1), lines[line - 1].slice(0, column - 1)].join("\n"),
      );
    for (const m of messages) {
      assert(!m.fatal, `${filePath}: ${m.message}`);
      if (m.ruleId === unknown)
        expected.push([filePath, byte(m.line, m.column), byte(m.endLine, m.endColumn), m.message]);
    }
  }
  const actual = [];
  const extra = [];
  const mapped = [];
  for (const { filename, code, labels, message } of ox.report.diagnostics) {
    assert(code, `${filename}: ${message}`);
    const { offset, length, line } = labels[0].span;
    const path = resolve(cwd, filename);
    if (code === "better-tailwindcss(no-unknown-classes)") {
      const report = [path, offset, offset + length, message];
      if (message.endsWith("invalid-probe-client")) mapped.push([filename, code, offset, length]);
      else actual.push(report);
    } else if (
      code === "typescript(no-floating-promises)" ||
      code === "typescript(no-misused-promises)"
    ) {
      mapped.push([filename, code, offset, length]);
    } else extra.push([filename, line, code]);
  }
  assert.deepEqual(actual.sort(), expected.sort());
  return {
    es: es.ms,
    ox: ox.ms,
    eslintReports: es.report.flatMap((r) => r.messages).length,
    shared: actual.length,
    extra,
    mapped,
  };
}

function seed(cwd, files) {
  const expected = [];
  for (const file of files) {
    const path = join(cwd, file);
    assert(lstatSync(path).isFile());
    const source = readFileSync(path, "utf8");
    const server = "Promise.resolve('probe-server');\n";
    const body = /^---\r?\n/.test(source)
      ? source.replace(/^---\r?\n/, `$&${server}`)
      : `---\n${server}---\n${source}`;
    const seeded = `${body}\n<p title="🌵" class="invalid-probe-class" />
<div class:list={[true && 'invalid-probe-list', { 'invalid-probe-key': true }]} />
{Promise.resolve('probe-template') ? 'a' : 'b'}
<script>cn('invalid-probe-client'); Promise.resolve('probe-client');</script>\n`;
    writeFileSync(path, seeded);
    for (const [code, text] of [
      ["typescript(no-floating-promises)", "Promise.resolve('probe-server')"],
      ["typescript(no-misused-promises)", "Promise.resolve('probe-template')"],
      ["typescript(no-floating-promises)", "Promise.resolve('probe-client')"],
      ["better-tailwindcss(no-unknown-classes)", "invalid-probe-client"],
    ])
      expected.push([file, code, Buffer.from(seeded).indexOf(text), Buffer.byteLength(text)]);
  }
  return expected;
}

function checkSite(site) {
  const cwd = mkdtempSync(join(root, "site-test-"));
  try {
    const files = execFileSync("git", ["ls-files", "-z", "src/*.astro"], {
      cwd: site,
      encoding: "utf8",
    })
      .split("\0")
      .filter(Boolean);
    assert(files.length);
    for (const dir of ["src", ".astro"])
      cpSync(join(site, dir), join(cwd, dir), { recursive: true });
    symlinkSync(join(site, "node_modules"), join(cwd, "node_modules"), "dir");
    for (const file of ["package.json", "eslint.config.js", "tsconfig.json"])
      copyFileSync(join(site, file), join(cwd, file));
    const { settings, rules } = run(cwd, eslint, "--print-config", files[0]).report;
    const tailwind = { ...settings["better-tailwindcss"], ...rules[unknown][1] };
    assert(tailwind.entryPoint);
    const tsconfig = JSON.parse(readFileSync(join(cwd, "tsconfig.json"), "utf8"));
    tsconfig.contentMappers = [{ package: "@astrojs/ts-content-mapper", extensions: [".astro"] }];
    writeFileSync(join(cwd, "tsconfig.json"), JSON.stringify(tsconfig));
    const config = astroConfig({ tailwind });
    for (const override of config.overrides) {
      override.jsPlugins = override.jsPlugins.map((name) =>
        fileURLToPath(import.meta.resolve(name)),
      );
    }
    writeFileSync(join(cwd, ".oxlintrc.json"), JSON.stringify(config));
    const original = compare(cwd, files);
    console.log(basename(site), files.length, original);
    const expected = seed(cwd, files);
    const seeded = compare(cwd, files);
    assert.deepEqual(seeded.mapped.sort(), expected.sort());
    const disabled = files.filter((file) =>
      readFileSync(join(cwd, file), "utf8").includes(`/* eslint-disable ${unknown} */`),
    );
    assert.equal(seeded.shared - original.shared, 3 * (files.length - disabled.length));
    console.log({
      template: seeded.shared - original.shared,
      clientAndPromises: seeded.mapped.length,
    });
  } finally {
    rmSync(cwd, { force: true, recursive: true });
  }
}

for (const site of sites) checkSite(resolve(site));
