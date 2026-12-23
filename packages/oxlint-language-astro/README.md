# Astro language plugin for Oxlint

**Experimental.** This package runs on the [Phase 2 Oxlint prototype](https://github.com/magurotuna/oxc/tree/b55dfc03a6a7b7c34e095749ff010a79e2397c6a), not on published Oxlint. The [1.99.0 Astro loader](https://github.com/oxc-project/oxc/blob/oxlint_v1.99.0/crates/oxc_linter/src/loader/partial_loader/astro.rs) still extracts only frontmatter and scripts. Follow [upstream issue #30721](https://github.com/oxc-project/oxc/issues/30721) for `languagePlugins` support.

With the [local source patches](#run-the-tests), one invocation covers three regions:

- Oxlint’s native rules check frontmatter and client `<script>` blocks.
- JS rules visit the Astro syntax tree, including frontmatter, markup and embedded expressions. They report and fix the original source, not a TSX conversion.
- JS rules that don’t require type information also run on each client script as a separate program. Frontmatter is not linted twice by the same JS rules.

The unpatched prototype only runs JS rules on the Astro tree, where client scripts are raw text. This checkout supplies two patches, not a new binary or npm release:

- `patches/oxlint-script-ranges.patch` lets a language plugin identify raw script bodies by their UTF-16 ranges. Oxlint runs JS rules only on matching programs from its partial loader. The loader still decides which script types are JavaScript. Rules marked `meta.docs.requiresTypeChecking` stay on the Astro tree because the client programs have no TypeScript services.
- `patches/oxlint-tailwindcss-class-list.patch` teaches `oxlint-tailwindcss@1.17.3` to read `class:list` as a namespaced attribute and treat object keys as classes, not the conditions. Use the patched build as a JS plugin, or use `eslint-plugin-better-tailwindcss`, which already understands `class:list`.

`src/index.ts` implements the prototype’s [language plugin interface](https://github.com/magurotuna/oxc/blob/b55dfc03a6a7b7c34e095749ff010a79e2397c6a/apps/oxlint/src-js/package/language_plugin.ts). It extends Oxlint’s ESTree traversal with six Astro node types. `astro-eslint-parser` and `@typescript-eslint/parser` supply the AST, tokens, scope manager and parser services. The adapter uses the host’s source buffer and does not invoke ESLint.

`src/markup.ts` also passes the host:

- Resolved references to frontmatter variables, including writes, type uses and Astro’s implicit `Props` reference. This lets `no-unused-vars` and `prefer-const` account for markup without counting shadowed names or client-script variables.
- HTML comments and JS comments in template expressions, with their original UTF-16 ranges. The host applies suppression directives and converts diagnostic ranges to UTF-8 bytes.
- The body ranges of raw `<script>` elements, without changing their AST nodes.

## Installation

For client-script coverage, [build the adapter and patched prototype](#run-the-tests) and point `languagePlugins` at the absolute path to this checkout’s `dist/index.js`. To use the patched Tailwind plugin, add the path in `$OXLINT_TAILWINDCSS` to `jsPlugins`.

The npm setup below runs JS rules on frontmatter and templates, not client scripts. It still requires the prototype host.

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

`save()` returns `Promise<boolean>` from another file. Expect a misused promise in the conditional and a floating promise in the callback, but no report for `ready()` returning `boolean`. Native `no-debugger` and Astro’s `set:html` rule also run. The patched host reports `invalid-typed-client` in the script via Better Tailwind CSS.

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

Plain `bun test` skips integrations without their builds. Use `bun run test:integration` to require both. From this package directory, with Node 24.22.1, Rust 1.99.1 and each repository’s pinned pnpm version:

```sh
patches="$PWD/patches"
oxc=$(mktemp -d)
tw=$(mktemp -d)
(
  set -e
  git -C "$oxc" init -q
  git -C "$oxc" fetch --depth 1 https://github.com/magurotuna/oxc.git b55dfc03a6a7b7c34e095749ff010a79e2397c6a
  git -C "$oxc" checkout --detach FETCH_HEAD
  cd "$oxc"
  git apply "$patches/oxlint-script-ranges.patch"
  pnpm install --frozen-lockfile
  CARGO_PROFILE_DEV_DEBUG=0 pnpm --filter oxlint-app build-dev
)
(
  set -e
  git clone --depth 1 --branch v1.17.3 https://github.com/sergioazoc/oxlint-tailwindcss.git "$tw"
  cd "$tw"
  git apply "$patches/oxlint-tailwindcss-class-list.patch"
  pnpm install --frozen-lockfile
  pnpm build
)
export OXLINT_EXPERIMENTAL_CLI="$oxc/apps/oxlint/dist/cli.js"
export OXLINT_TAILWINDCSS="$tw/packages/oxlint-tailwindcss/dist/index.mjs"
bun run test:integration
```

The integration tests use both Tailwind plugins. The `oxlint-tailwindcss` case checks frontmatter, plain classes, conditional lists, object keys and two client scripts in one file. It checks the fixed bytes after Unicode and CRLF, then runs the fixer again to make sure nothing changes.

Set `OXLINT_NODE` if the supported Node binary isn’t on `PATH`. To inspect the diagnostics directly (exit 1 is expected):

```sh
node "$OXLINT_EXPERIMENTAL_CLI" -c examples/experimental-oxlint.json examples/*.astro
```

`examples/Mixed.astro` should report three `debugger` statements, one unused binding and one unsuppressed `set:html`. The other fixtures check scriptless markup and unknown Tailwind classes in `class`, `class:list` and a nested expression. A temporary fixture checks that a native fix and an Astro fix together match ESLint’s output byte for byte, including Unicode and CRLF.

## Benchmark

After building, run `node bench.mjs path/to/astro/src [path/to/baseline/dist/index.js]`. The optional baseline must produce the same references and comments for the supplied corpus. The benchmark alternates versions and reports medians over 21 measured rounds after five warmups. `load` measures only the adapter on parsed input. `parse + load` includes the parsers. Neither measures rule execution or CLI startup.

## Migration status

On copies of [Zaduma’s 14 Astro files](https://github.com/hasparus/zaduma/tree/6647fc0/src), Better Tailwind CSS reported no unknown classes with the site’s CSS and exceptions. After adding three invalid classes per file, the prototype and ESLint agreed on all 42 messages, files and byte ranges. This compares one rule, not the entire lint configuration.

With the two patches, `oxlint-tailwindcss/no-unknown-classes` found all 330 seeded classes in copies of 66 Astro files from Loudmouth Looter, Homepage and Zaduma. Each file had one probe in `class`, two in `class:list` (a conditional string and an object key), and one in each of two client scripts. Each probe was reported once at the expected UTF-8 byte offset. This test used a generic Tailwind entry point, not the sites’ design systems.

Keep the existing Astro lint pass until the host ships and the remaining rules have been checked. Native Rust rules still don’t visit JS inside markup. The client-script pass needs the patched host and does not provide typed JS rules. The parser also treats component-like text in `<textarea>` as markup and may count uses in compile-time-only directives. Don’t apply unused-variable fixes blindly.
