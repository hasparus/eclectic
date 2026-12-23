import { markupComments, markupReferences, scriptRanges } from "./markup.js";
import { parseForESLint } from "./parser.js";

type Parsed = ReturnType<typeof parseForESLint>;
type Loaded = {
  languageId: "astro";
  ast: Parsed["ast"] & Record<string, unknown>;
  transform: null;
  isESTree: true;
  scopeManager: Parsed["scopeManager"];
  parserServices: Parsed["services"];
  markupReferences: ReturnType<typeof markupReferences>;
  markupComments: ReturnType<typeof markupComments>;
  scriptRanges: ReturnType<typeof scriptRanges>;
};

const astro = {
  meta: { name: "astro" },
  defaultFiles: [".astro"],
  visitorKeys: {
    nodes: {
      AstroFragment: { children: ["AstroChild"] as [string] },
      AstroHTMLComment: {},
      AstroDoctype: {},
      AstroRawText: {},
      AstroShorthandAttribute: { name: "JSXIdentifier", value: "JSXExpressionContainer" },
      AstroTemplateLiteralAttribute: { name: "JSXAttributeName", value: "JSXExpressionContainer" },
    },
    unions: {
      JSXAttributeName: ["JSXIdentifier", "JSXNamespacedName"],
      AstroChild: [
        "JSXElement",
        "JSXFragment",
        "JSXExpressionContainer",
        "JSXText",
        "JSXSpreadChild",
        "AstroHTMLComment",
        "AstroDoctype",
        "AstroRawText",
      ],
    },
  },

  parse(
    filePath: string,
    sourceText: string,
    options?: { project?: boolean | string } | null,
  ): Parsed {
    return parseForESLint(sourceText, { filePath, project: options?.project });
  },

  load(_filePath: string, parsed: Parsed, sourceText: string): Loaded {
    return {
      languageId: "astro",
      ast: parsed.ast as Loaded["ast"],
      transform: null,
      isESTree: true,
      scopeManager: parsed.scopeManager,
      parserServices: parsed.services,
      markupReferences: markupReferences(parsed, sourceText),
      markupComments: markupComments(parsed),
      scriptRanges: scriptRanges(parsed, sourceText),
    };
  },
};

export default astro;
