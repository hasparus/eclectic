import { deepStrictEqual } from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import current from "./dist/index.js";

const directory = resolve(process.argv[2] ?? "examples");
const files = readdirSync(directory, { recursive: true })
  .filter((name) => name.endsWith(".astro"))
  .sort()
  .map((name) => {
    const path = join(directory, name);
    const text = readFileSync(path, "utf8");
    return { path, text, parsed: current.parse(path, text) };
  });
if (!files.length) throw new Error(`No Astro files in ${directory}`);

const variants = [{ name: "current", plugin: current }];
if (process.argv[3]) {
  const { default: baseline } = await import(pathToFileURL(resolve(process.argv[3])));
  variants.push({ name: "baseline", plugin: baseline });
  for (const { path, text, parsed } of files) {
    const before = baseline.load(path, baseline.parse(path, text), text);
    const after = current.load(path, parsed, text);
    deepStrictEqual(after.markupComments, before.markupComments, path);
    deepStrictEqual(after.markupReferences, before.markupReferences, path);
  }
}

let checksum = 0;
for (const phase of ["load", "parse + load"]) {
  const repeats = phase === "load" ? 100 : 1;
  const samples = new Map(variants.map(({ name }) => [name, []]));
  for (let round = 0; round < 26; round++) {
    for (const { name, plugin } of variants.reverse()) {
      const start = performance.now();
      for (let i = 0; i < repeats; i++) {
        for (const { path, text, parsed } of files) {
          const input = phase === "load" ? parsed : plugin.parse(path, text);
          const result = plugin.load(path, input, text);
          checksum += result.markupComments.length + (result.markupReferences?.length ?? 0);
        }
      }
      const elapsed = performance.now() - start;
      if (round >= 5) samples.get(name).push((elapsed * 1000) / repeats / files.length);
    }
  }
  for (const [name, times] of samples) {
    const median = times.sort((a, b) => a - b)[Math.floor(times.length / 2)];
    console.log(`${phase} (${name}): ${median.toFixed(2)} µs/file`);
  }
}
console.log(`${files.length} files, checksum ${checksum}`);
