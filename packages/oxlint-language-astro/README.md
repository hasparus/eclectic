# Astro language plugin for Oxlint

**Experimental.** This package runs on the [Phase 2 Oxlint prototype](https://github.com/magurotuna/oxc/tree/b55dfc03a6a7b7c34e095749ff010a79e2397c6a), not on published Oxlint. The [1.99.0 Astro loader](https://github.com/oxc-project/oxc/blob/oxlint_v1.99.0/crates/oxc_linter/src/loader/partial_loader/astro.rs) still extracts only frontmatter and scripts. Follow [upstream issue #30721](https://github.com/oxc-project/oxc/issues/30721) for `languagePlugins` support.

The prototype runs two passes in one invocation:

- Oxlint’s native rules check frontmatter and client `<script>` blocks.
- JS rules from `eslint-plugin-astro` and `eslint-plugin-better-tailwindcss` visit the whole Astro syntax tree, including markup and embedded expressions. They report and fix the original source, not a TSX conversion.

`src/index.ts` implements the prototype’s [language plugin interface](https://github.com/magurotuna/oxc/blob/b55dfc03a6a7b7c34e095749ff010a79e2397c6a/apps/oxlint/src-js/package/language_plugin.ts). It extends Oxlint’s ESTree traversal with six Astro node types. `astro-eslint-parser` and `@typescript-eslint/parser` supply the AST, tokens, scope manager and parser services. The adapter uses the host’s source buffer and does not invoke ESLint.

`src/markup.ts` passes two more things to the host:

- Resolved references to frontmatter variables, including writes, type uses and Astro’s implicit `Props` reference. This lets `no-unused-vars` and `prefer-const` account for markup without counting shadowed names or client-script variables.
- HTML comments and JS comments in template expressions, with their original UTF-16 ranges. The host applies suppression directives and converts diagnostic ranges to UTF-8 bytes.

## Installation

Build the Oxlint prototype as shown below. Installing this plugin alone does not add `languagePlugins` to released Oxlint.

```sh
npm install -D @hasparus/oxlint-language-astro eslint-plugin-astro@3.2.3
```

In `.oxlintrc.json`:

```json
{
  "languagePlugins": ["@hasparus/oxlint-language-astro"],
  "overrides": [
    {
      "files": ["**/*.astro"],
      "jsPlugins": ["eslint-plugin-astro"],
      "rules": { "astro/no-set-html-directive": "error", "no-debugger": "error" }
    }
  ]
}
```

Run `node "$OXLINT_EXPERIMENTAL_CLI" src` with the prototype CLI, not `npx oxlint`.

## Type-aware rules (source checkout, not in 0.1.0)

By default, the plugin does not create a TypeScript program. To let JS rules ask for types in frontmatter and template expressions, set `options.project` to `true` for the nearest `tsconfig.json` or to a config path relative to the working directory. Include the `.astro` files in that project. The parser needs TypeScript 5 or 6 installed in the working directory; this example uses 5.9.3.

```json
{
  "languagePlugins": [
    { "name": "@hasparus/oxlint-language-astro", "options": { "project": true } }
  ],
  "overrides": [
    {
      "files": ["**/*.astro"],
      "jsPlugins": [{ "name": "typed", "specifier": "@typescript-eslint/eslint-plugin" }],
      "rules": { "typed/no-misused-promises": "error", "typed/no-floating-promises": "error" }
    }
  ]
}
```

This uses `@typescript-eslint/eslint-plugin` and the parser’s node maps, not Oxlint’s `--type-aware` backend. It costs a TypeScript program per project. To try it from this directory after building the host and adapter:

```sh
node "$OXLINT_EXPERIMENTAL_CLI" -c examples/typed/experimental-oxlint.json examples/typed/Typed.astro
```

`save()` returns `Promise<boolean>` from another file. Expect a misused promise in the conditional and a floating promise in the callback, but no report for `ready()` returning `boolean`. Native `no-debugger` and Astro’s `set:html` rule also run.

The separate [content-mapper route](https://github.com/oxc-project/oxc/discussions/29142) uses `tsrs-lint` and works without `project`. With the Phase 2 host, `@astrojs/ts-content-mapper@0.2.1` and a build of [tsrs#1257](https://github.com/oxc-project/tsrs/pull/1257), `--type-aware --run-external-code` also produced mapped template reports. The same test with `tsrs@7.1.0-rc.5` produced type errors under `--type-check` but no Astro lint reports from TSRS. Avoid enabling the same rule in both engines.

## Run the tests

From the [Eclectic repository](https://github.com/hasparus/eclectic/tree/main/packages/oxlint-language-astro) root:

```sh
bun install --frozen-lockfile
cd packages/oxlint-language-astro
bun run build
bun run lint
bun test
```

The CLI tests skip unless `OXLINT_EXPERIMENTAL_CLI` points to the built prototype. To reproduce the tested setup, use Node 24.22.1, Rust 1.99.1 and pnpm 12.7.0. From this package directory:

```sh
oxc=$(mktemp -d)
git clone --single-branch -b content-mapper-phase2 https://github.com/magurotuna/oxc.git "$oxc"
(
  cd "$oxc" &&
  git checkout --detach b55dfc03a6a7b7c34e095749ff010a79e2397c6a &&
  pnpm install --frozen-lockfile &&
  CARGO_PROFILE_DEV_DEBUG=0 pnpm --filter oxlint-app build-dev
)
export OXLINT_EXPERIMENTAL_CLI="$oxc/apps/oxlint/dist/cli.js"
bun test
```

Set `OXLINT_NODE` if the supported Node binary isn’t on `PATH`. To inspect the diagnostics directly (exit 1 is expected):

```sh
node "$OXLINT_EXPERIMENTAL_CLI" -c examples/experimental-oxlint.json examples/*.astro
```

`examples/Mixed.astro` should report three `debugger` statements, one unused binding and one unsuppressed `set:html`. The other fixtures check scriptless markup and unknown Tailwind classes in `class`, `class:list` and a nested expression. A temporary fixture checks that a native fix and an Astro fix together match ESLint’s output byte for byte, including Unicode and CRLF.

## Benchmark

After building, run `node bench.mjs path/to/astro/src [path/to/baseline/dist/index.js]`. The optional baseline must produce the same references and comments for the supplied corpus. The benchmark alternates versions and reports medians over 21 measured rounds after five warmups. `load` measures only the adapter on parsed input. `parse + load` includes the parsers. Neither measures rule execution or CLI startup.

## Migration status

On copies of [Zaduma’s 14 Astro files](https://github.com/hasparus/zaduma/tree/6647fc0/src), Better Tailwind CSS reported no unknown classes with the site’s CSS and exceptions. After adding three invalid classes per file, the prototype and ESLint agreed on all 42 messages, files and byte ranges. This compares one rule, not the entire lint configuration.

Keep the existing Astro lint pass until the host ships and the remaining rules have been checked. Native Rust rules still don’t visit JS inside markup. On the prototype, JS plugins see client `<script>` bodies as raw text instead of separate programs. Native script rules still run. The parser also treats component-like text in `<textarea>` as markup and may count uses in compile-time-only directives. Don’t apply unused-variable fixes blindly.
