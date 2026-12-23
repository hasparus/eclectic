import { expect, test } from "bun:test";
import { VisitorKeys } from "astro-eslint-parser";

import astro from "../src/index.js";

function load(source: string) {
  const file = "card.astro";
  return astro.load(file, astro.parse(file, source));
}

test("the language plugin extends ESTree with the parser's Astro nodes", () => {
  const source = '<p title="café 🌵" set:html={"raw"} />';
  const parsed = astro.parse("card.astro", source);
  const loaded = astro.load("card.astro", parsed);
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

test("invalid frontmatter and template expressions surface as parse errors", () => {
  expect(() => load("---\nconst x: = 1;\n---\n<p>{x}</p>")).toThrow(SyntaxError);
  expect(() => load("<p>{title + }</p>")).toThrow(SyntaxError);
});
