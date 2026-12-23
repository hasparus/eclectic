import { accessSync } from "node:fs";
import "./require-builds.js";

const path = process.env.OXLINT_TAILWINDCSS;
if (!path) throw new Error("Set OXLINT_TAILWINDCSS to the patched build. See README.md.");
accessSync(path);
