# Astro language plugin for Oxlint

**Experimental.** This package runs on the [Phase 2 Oxlint prototype](https://github.com/magurotuna/oxc/tree/b55dfc03a6a7b7c34e095749ff010a79e2397c6a), not on published Oxlint. The [1.99.0 Astro loader](https://github.com/oxc-project/oxc/blob/oxlint_v1.99.0/crates/oxc_linter/src/loader/partial_loader/astro.rs) still extracts only frontmatter and scripts. Follow [upstream issue #30721](https://github.com/oxc-project/oxc/issues/30721) for `languagePlugins` support.

The [mapped example](#one-command-with-type-aware-checks) runs four kinds of checks in one Oxlint process:

- Oxlint’s native rules check frontmatter and client `<script>` blocks.
- JS rules visit the Astro syntax tree, including frontmatter, markup and embedded expressions. They report and fix the original source, not a TSX conversion.
- JS rules that don’t require type information also run on each client script as a separate program. Frontmatter is not linted twice by the same JS rules.
- With a TypeScript content mapper, TSRS checks types in frontmatter, template expressions and client scripts. It maps reports back to the original file.

The unpatched prototype only runs JS rules on the Astro tree, where client scripts are raw text. The mapped setup needs the first patch below, not the second. Neither patch is in the npm package.

- `patches/oxlint-script-ranges.patch` lets a language plugin identify raw script bodies by their UTF-16 ranges. Oxlint runs JS rules only on matching programs from its partial loader. The loader still decides which script types are JavaScript. Rules marked `meta.docs.requiresTypeChecking` stay on the Astro tree because the client programs have no TypeScript services. The same patch extends frontmatter block directives into the template. An HTML `eslint-enable` can end such a directive. Client scripts keep their own scope; HTML directives around scripts still work.
- `patches/oxlint-tailwindcss-class-list.patch` teaches `oxlint-tailwindcss@1.17.3` to read `class:list` as a namespaced attribute and treat object keys as classes, not the conditions. Use the patched build as a JS plugin, or use `eslint-plugin-better-tailwindcss`, which already understands `class:list`.

`src/index.ts` implements the prototype’s [language plugin interface](https://github.com/magurotuna/oxc/blob/b55dfc03a6a7b7c34e095749ff010a79e2397c6a/apps/oxlint/src-js/package/language_plugin.ts). It extends Oxlint’s ESTree traversal with six Astro node types. `astro-eslint-parser` and `@typescript-eslint/parser` supply the AST, tokens, scope manager and parser services. The adapter uses the host’s source buffer and does not invoke ESLint.

`src/markup.ts` also passes the host:

- Resolved references to frontmatter variables, including writes, type uses and Astro’s implicit `Props` reference. This lets `no-unused-vars` and `prefer-const` account for markup without counting shadowed names or client-script variables.
- HTML comments and JS comments in template expressions, with their original UTF-16 ranges. The host applies suppression directives and converts diagnostic ranges to UTF-8 bytes.
- The body ranges of raw `<script>` elements, without changing their AST nodes.

## One command with type-aware checks

Use this checkout, not the published `0.1.0`. [Build the adapter, host and TSRS](#run-the-tests), then run this from the package directory:

```sh
cd examples/mapped
node "$OXLINT_EXPERIMENTAL_CLI" --type-aware --run-external-code src
```

The example intentionally exits 1 with nine errors in `Card.astro`: three promise errors, four unknown classes, one `set:html` and one `debugger`. The two `save()` calls and the conditional use a return type imported from `api.ts`. Running without the two flags leaves six errors. Only use `--run-external-code` in projects whose mapper programs you trust.

To use the same setup in another project, install the locally built package along with `eslint-plugin-astro@3.2.3` and `@astrojs/ts-content-mapper@0.2.1`. For Tailwind, install `eslint-plugin-better-tailwindcss@4.6.0` and use the project's Tailwind CSS entry point. No patched Tailwind plugin is needed.

In `oxlint.config.ts`:

```ts
import { astroConfig } from "@hasparus/oxlint-language-astro/config";

export default astroConfig({
  tailwind: { entryPoint: "src/global-styles/base.css", ignore: ["^app-"] },
});
```

Omit `ignore` unless the project has known exceptions. Call `astroConfig()` without options to skip Tailwind. It returns `languagePlugins` and `overrides`; append both arrays to an existing config rather than replacing its plugins or overrides. The override enables the nine recommended Astro rules and two promise rules on `**/*.astro`. It does not turn off Oxlint defaults. [The example](examples/mapped/oxlint.config.ts) adds stricter rules and opt-in class sorting.

Add this top-level field to the project's `tsconfig.json`, keeping the existing compiler options and making sure `include` covers the source directory:

```json
{
  "contentMappers": [{ "package": "@astrojs/ts-content-mapper", "extensions": [".astro"] }]
}
```

Run the same command from the project root. Content mapping alone doesn't run JS rules on HTML attributes. The Astro parser alone doesn't give TSRS a TypeScript program. Don't also enable the same promise checks through the typed JS plugin below.

## Template-only npm setup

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

Plain `bun test` skips integrations without their builds. For the mapped suite, use Node 24.22.1, each repository's pinned Rust toolchain and the host's pinned pnpm version. From this package directory:

```sh
patches="$PWD/patches"
oxc=$(mktemp -d)
tsrs=$(mktemp -d)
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
  git -C "$tsrs" init -q
  git -C "$tsrs" fetch --depth 1 https://github.com/oxc-project/tsrs.git a7da536a9ce4560aed253d989fd2f1074447243d
  git -C "$tsrs" checkout --detach FETCH_HEAD
  cd "$tsrs"
  CARGO_PROFILE_DEV_DEBUG=0 cargo build --locked -p tsrs_lint --bin tsrs-lint
)
export OXLINT_EXPERIMENTAL_CLI="$oxc/apps/oxlint/dist/cli.js"
export OXLINT_TSGOLINT_PATH="$tsrs/target/debug/tsrs-lint"
bun run test:mapped
```

For the full suite, also build the optional `oxlint-tailwindcss` alternative:

```sh
tw=$(mktemp -d)
(
  set -e
  git clone --depth 1 --branch v1.17.3 https://github.com/sergioazoc/oxlint-tailwindcss.git "$tw"
  cd "$tw"
  git apply "$patches/oxlint-tailwindcss-class-list.patch"
  pnpm install --frozen-lockfile
  pnpm build
)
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

Run the site comparison with the two mapped builds above and local checkouts with dependencies installed and Astro types generated:

```sh
bun run test:sites ../../../loudmouth-looter ../../../homepage ../../../zaduma
```

The script lints temporary copies of tracked Astro files. It reads each project's ESLint settings, CSS, generated types and tsconfig, then compares Tailwind messages and UTF-8 ranges. It uses the projects' installed dependencies. Only run it on trusted checkouts.

| Site | Files | Seeded template classes matching ESLint | Client classes | Mapped promises |
| --- | ---: | ---: | ---: | ---: |
| Loudmouth Looter | 30 | 84 | 30 | 90 |
| Homepage | 22 | 66 | 22 | 66 |
| Zaduma | 14 | 42 | 14 | 42 |

Two Looter files disable unknown classes in frontmatter, so both linters skipped six template probes. The client and promise columns compare against expected byte offsets, not ESLint. The original files had no unknown classes. The new rules flagged two value exports in Homepage's `Image.astro` and the use of `grainSvg` instead of `grainSvg.src` in both sites' `GrainOverlay.astro`. These are additional checks, not disagreements on shared rules.

### Earlier comparisons

On copies of [Zaduma’s 14 Astro files](https://github.com/hasparus/zaduma/tree/6647fc0/src), Better Tailwind CSS reported no unknown classes with the site’s CSS and exceptions. After adding three invalid classes per file, the prototype and ESLint agreed on all 42 messages, files and byte ranges. This compares one rule, not the entire lint configuration.

With the two patches, `oxlint-tailwindcss/no-unknown-classes` found all 330 seeded classes in copies of 66 Astro files from Loudmouth Looter, Homepage and Zaduma. Each file had one probe in `class`, two in `class:list` (a conditional string and an object key), and one in each of two client scripts. Each probe was reported once at the expected UTF-8 byte offset. This test used a generic Tailwind entry point, not the sites’ design systems.

Keep the existing Astro lint pass until the host ships and the remaining rules have been checked. Native Rust rules still don’t visit JS inside markup. The client-script pass needs the patched host and does not provide typed JS rules. The parser also treats component-like text in `<textarea>` as markup and may count uses in compile-time-only directives. Don’t apply unused-variable fixes blindly.
