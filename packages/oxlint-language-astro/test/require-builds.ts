import { accessSync } from "node:fs";

for (const name of ["OXLINT_EXPERIMENTAL_CLI", "OXLINT_TSGOLINT_PATH"]) {
  const path = process.env[name];
  if (!path) throw new Error(`Set ${name} to the experimental build. See README.md.`);
  accessSync(path);
}
