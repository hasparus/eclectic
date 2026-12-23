import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { VisitorKeys } from "astro-eslint-parser";

import astro from "../src/index.js";

function load(source: string) {
  const file = "card.astro";
  return astro.load(file, astro.parse(file, source), source);
}

test("the language plugin extends ESTree with the parser's Astro nodes", () => {
  const source = '<p title="café 🌵" set:html={"raw"} />';
  const parsed = astro.parse("card.astro", source);
  const loaded = astro.load("card.astro", parsed, source);
  expect(astro.defaultFiles).toEqual([".astro"]);
  expect(loaded.languageId).toBe("astro");
  expect(loaded.isESTree).toBe(true);
  expect(loaded.transform).toBeNull();
  expect(parsed.ast).toBe(loaded.ast);
  expect(loaded.ast.range).toEqual([0, source.length]);
  expect(loaded.ast.body[0]?.type).toBe("AstroFragment");
  expect(loaded.ast.tokens.find((token) => token.value === "set")?.range[0]).toBe(
    source.indexOf("set:html"),
  );
  expect(loaded.parserServices.isAstro).toBe(true);
  expect(loaded.parserServices.program).toBeNull();
  expect(loaded.parserServices.getAstroAst()).toBe(loaded.parserServices.getAstroResult().ast);
  const moduleScope = loaded.scopeManager.scopes.find((scope) => scope.type === "module");
  expect(Object.is(moduleScope?.block, loaded.ast)).toBe(true);
  const fields = Object.fromEntries(
    Object.entries(astro.visitorKeys.nodes).map(([name, keys]) => [name, Object.keys(keys)]),
  );
  expect(fields).toEqual(
    Object.fromEntries(Object.entries(VisitorKeys).filter(([name]) => name.startsWith("Astro"))),
  );
});

test("only resolved frontmatter bindings cross into the template, including nested scopes", () => {
  const source = [
    "---",
    "import Card from './Card.astro';",
    "interface Props { label: string }",
    "type Size = string;",
    "const { label } = Astro.props;",
    "const hidden = label;",
    "let count = 0;",
    "---",
    "<!-- 🌵 -->",
    "<Card {label}>",
    "  {[label].map(hidden => <span title=`Size ${hidden as Size}`>{count++}</span>)}",
    "  {count = 0}",
    "</Card>",
    "<script>console.log(hidden)</script>",
  ].join("\r\n");
  const { markupReferences } = load(source);
  expect(
    markupReferences?.map(({ name, kind, range }) => {
      expect(source.slice(...range)).toBe(name);
      return [name, kind];
    }),
  ).toEqual([
    ["Props", "type"],
    ["Card", "read"],
    ["label", "read"],
    ["label", "read"],
    ["Size", "type"],
    ["count", "read-write"],
    ["count", "write"],
    ["Card", "read"],
  ]);
});

test("only raw script bodies are candidates for separate client programs", () => {
  const source = [
    "---",
    "const markup = '<script>not a program</script>';",
    "---",
    "<style>.café { display: flex }</style>",
    "<!-- <script>ignored()</script> -->",
    "<p is:raw>🌵</p>",
    "<script>first()</script>",
    '<div><script is:inline>\r\n  second("🌵")\r\n</script></div>',
    '<script src="/other.js"></script>',
  ].join("\r\n");
  expect(load(source).scriptRanges.map((range) => source.slice(...range))).toEqual([
    "first()",
    '\r\n  second("🌵")\r\n',
  ]);
  expect(load("<div />").scriptRanges).toEqual([]);
});

test("markup comments exclude native script directives and raw text", () => {
  const source = [
    "---",
    "// eslint-disable-next-line no-debugger",
    "debugger;",
    "---",
    '<p title="🌵"><!-- eslint-disable -->{/* inside */}<!-- eslint-enable --></p>',
    '<script>const text = "<!-- not a comment -->";</script>',
  ].join("\r\n");
  const { markupComments, markupReferences } = load(source);
  expect(markupReferences).toEqual([]);
  expect(markupComments.map(({ text, range }) => [text, source.slice(...range)])).toEqual([
    [" eslint-disable ", "<!-- eslint-disable -->"],
    [" inside ", "/* inside */"],
    [" eslint-enable ", "<!-- eslint-enable -->"],
  ]);
});

test("text, raw scripts and shadowed names cannot create implicit Props references", () => {
  for (const markup of [
    "<p>Astro</p>",
    "<script>void Astro</script>",
    "{[1].map(Astro => Astro)}",
  ]) {
    expect(load(`---\ntype Props = {};\n---\n${markup}`).markupReferences).toEqual([]);
  }
  expect(load("---\nconst Props = 1;\n---\n{Astro.props.x}").markupReferences).toEqual([]);
});

test("client:only still needs the import if a callback shadows the component name", () => {
  const source = [
    "---",
    "import Card from './Card';",
    "import * as UI from './ui';",
    "import Local from './Local';",
    "import type TypeOnly from './TypeOnly';",
    "---",
    '{rows.map(Card => <Card client:only="react" />)}',
    '{rows.map(UI => <UI.Button client:only="solid-js" />)}',
    "{rows.map(Local => <Local />)}",
    '{rows.map(TypeOnly => <TypeOnly client:only="react" />)}',
  ].join("\n");
  const references = load(source).markupReferences;
  expect(references?.map(({ range }) => source.slice(...range))).toEqual(["Card", "UI"]);
  expect(references?.[0]?.range[0]).toBe(source.indexOf("<Card") + 1);
  expect(
    load('---\nimport Card from "./Card";\n---\n<Card client:only="react" />').markupReferences,
  ).toHaveLength(1);
});

test("only actual markup comment tokens carry directives", () => {
  const source = [
    '<div title="<!-- not a directive -->" />',
    "<p is:raw><!-- ignored --></p>",
    "<style><!-- ignored --></style>",
    "{ok && <><!----><!-- 🌵\r\nmultiline -->{/* x */}</>}",
  ].join("\r\n");
  expect(
    load(source).markupComments.map(({ text, range }) => [text, source.slice(...range)]),
  ).toEqual([
    ["", "<!---->"],
    [" 🌵\r\nmultiline ", "<!-- 🌵\r\nmultiline -->"],
    [" x ", "/* x */"],
  ]);
});

test("project mode follows the editor buffer and leaves syntax-only parsing independent", () => {
  const file = fileURLToPath(new URL("../examples/typed/Typed.astro", import.meta.url));
  const source = "---\nimport { ready } from './api';\n---\n{ready()}";
  const typed = astro.parse(file, source, { project: true });
  const program = typed.services.program;
  expect(program.getSourceFile(file).text).toContain("ready()");
  const edited = astro.parse(file, source.replaceAll("ready", "save"), { project: true });
  expect(edited.services.program.getSourceFile(file).text).toContain("save()");
  expect(astro.parse(file, source).services.program).toBeNull();
  expect(() => astro.parse(file, source, { project: " " })).toThrow(TypeError);
});

test("invalid frontmatter and template expressions surface as parse errors", () => {
  expect(() => load("---\nconst x: = 1;\n---\n<p>{x}</p>")).toThrow(SyntaxError);
  expect(() => load("<p>{title + }</p>")).toThrow(SyntaxError);
});
