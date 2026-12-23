import { type AST, traverseNodes } from "astro-eslint-parser";

import type { parseForESLint } from "./parser.js";

type Parsed = ReturnType<typeof parseForESLint>;

type MarkupReference = {
  name: string;
  kind: "read" | "write" | "read-write" | "type";
  range: AST.Range;
};

type MarkupComment = { range: AST.Range; text: string };

export function markupReferences(parsed: Parsed, source: string): MarkupReference[] | undefined {
  const { ast, scopeManager } = parsed;
  const moduleScope = scopeManager.scopes.find((scope) => scope.type === "module");
  if (!moduleScope) return undefined;

  const fragment = ast.body.find((node) => node.type === "AstroFragment");
  const markupStart = fragment?.range[0] ?? ast.range[1];
  const usesAstro = scopeManager.globalScope?.set.get("Astro")?.references.length;
  const references: MarkupReference[] = [];
  for (const variable of moduleScope.variables) {
    for (const ref of variable.references) {
      const { range } = ref.identifier;
      const implicit = "astroVirtualReference" in ref && ref.astroVirtualReference;
      if (implicit && (!variable.isTypeVariable || !usesAstro)) continue;
      if (!implicit && range[0] < markupStart) continue;

      let kind: MarkupReference["kind"] = "read";
      if (ref.isTypeReference && !ref.isValueReference) kind = "type";
      else if (ref.isReadWrite()) kind = "read-write";
      else if (ref.isWrite()) kind = "write";
      references.push({ name: variable.name, range, kind });
    }
  }
  if (fragment && source.includes("client:only")) {
    const candidates = new Set<string>();
    for (const variable of moduleScope.variables) {
      if (variable.references.length) continue;
      for (const def of variable.defs) {
        if (def.type !== "ImportBinding" || def.parent.importKind === "type") continue;
        if (def.node.type === "ImportSpecifier" && def.node.importKind === "type") continue;
        candidates.add(variable.name);
      }
    }
    if (candidates.size) addClientOnlyImports(fragment, parsed.visitorKeys, candidates, references);
  }
  return references.sort((a, b) => a.range[0] - b.range[0]);
}

function addClientOnlyImports(
  fragment: AST.AstroFragment,
  visitorKeys: Parsed["visitorKeys"],
  candidates: Set<string>,
  references: MarkupReference[],
) {
  traverseNodes(fragment, {
    visitorKeys,
    enterNode(node) {
      if (node.type !== "JSXOpeningElement") return;
      let tag = node.name;
      while (tag.type === "JSXMemberExpression") tag = tag.object;
      if (tag.type !== "JSXIdentifier" || !candidates.has(tag.name)) return;
      const clientOnly = node.attributes.some(
        (attr) =>
          "name" in attr &&
          attr.name.type === "JSXNamespacedName" &&
          attr.name.namespace.name === "client" &&
          attr.name.name.name === "only",
      );
      if (clientOnly) references.push({ name: tag.name, range: tag.range, kind: "read" });
    },
    leaveNode() {},
  });
}

export function scriptRanges({ ast, visitorKeys }: Parsed, source: string): AST.Range[] {
  const ranges: AST.Range[] = [];
  if (!source.includes("<script")) return ranges;
  const fragment = ast.body.find((node) => node.type === "AstroFragment");
  if (!fragment) return ranges;
  traverseNodes(fragment, {
    visitorKeys,
    enterNode(node, parent) {
      if (node.type !== "AstroRawText" || parent?.type !== "JSXElement") return;
      const { name } = parent.openingElement;
      if (name.type === "JSXIdentifier" && name.name === "script") ranges.push(node.range);
    },
    leaveNode() {},
  });
  return ranges;
}

export function markupComments({ ast }: Parsed): MarkupComment[] {
  const fragment = ast.body.find((node) => node.type === "AstroFragment");
  if (!fragment) return [];

  const comments: MarkupComment[] = [];
  const tokens: readonly { type: string; value: string; range: AST.Range }[] = ast.tokens;
  for (const token of tokens) {
    if (token.type === "HTMLComment") {
      comments.push({ range: token.range, text: token.value.slice(4, -3) });
    }
  }
  if (!ast.comments.length) return comments;
  for (const { range, value } of ast.comments) {
    if (range[0] >= fragment.range[0]) comments.push({ range, text: value });
  }
  return comments.sort((a, b) => a.range[0] - b.range[0]);
}
