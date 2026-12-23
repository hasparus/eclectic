import { traverseNodes, type AST } from "astro-eslint-parser";

import type { parseForESLint } from "./parser.js";

type Parsed = ReturnType<typeof parseForESLint>;

type MarkupReference = {
  name: string;
  kind: "read" | "write" | "read-write" | "type";
  range: AST.Range;
};

type MarkupComment = { range: AST.Range; text: string };

export function markupReferences({ ast, scopeManager }: Parsed): MarkupReference[] | undefined {
  const moduleScope = scopeManager.scopes.find((scope) => scope.type === "module");
  if (!moduleScope) return undefined;

  const fragment = ast.body.find((node) => node.type === "AstroFragment");
  const markupStart = fragment?.range[0] ?? ast.range[1];
  const references: MarkupReference[] = [];
  for (const variable of moduleScope.variables) {
    for (const ref of variable.references) {
      const { range } = ref.identifier;
      const implicit = "astroVirtualReference" in ref && ref.astroVirtualReference;
      if (range[0] < markupStart && !implicit) continue;

      let kind: MarkupReference["kind"] = "read";
      if (ref.isTypeReference && !ref.isValueReference) kind = "type";
      else if (ref.isReadWrite()) kind = "read-write";
      else if (ref.isWrite()) kind = "write";
      references.push({ name: variable.name, range, kind });
    }
  }
  return references.sort((a, b) => a.range[0] - b.range[0]);
}

export function markupComments({ ast, visitorKeys }: Parsed): MarkupComment[] {
  const comments: MarkupComment[] = [];
  for (const fragment of ast.body) {
    if (fragment.type !== "AstroFragment") continue;
    traverseNodes(fragment, {
      visitorKeys,
      enterNode(node) {
        if (node.type === "AstroHTMLComment") {
          comments.push({ range: node.range, text: node.value });
        }
      },
      leaveNode() {},
    });
    for (const { range, value } of ast.comments) {
      if (range[0] >= fragment.range[0] && range[1] <= fragment.range[1]) {
        comments.push({ range, text: value });
      }
    }
  }
  return comments.sort((a, b) => a.range[0] - b.range[0]);
}
