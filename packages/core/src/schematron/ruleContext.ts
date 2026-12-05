import { parseXPath, tokenizeXPath, XPathError, type Expr, type Step } from '../xpath/xpath1Parser';

const DESCENDANT_NODE_STEP: Step = {
  axis: 'descendant-or-self',
  test: { kind: 'node' },
  predicates: [],
};

export type ContextParseResult =
  | { readonly ok: true; readonly branches: readonly string[] }
  | {
      readonly ok: false;
      readonly kind: 'invalid' | 'unsupported';
      readonly detail: string;
    };

/**
 * Splits a Schematron `rule/@context` union pattern on top-level `|` characters outside quotes,
 * parentheses, and `[...]` predicates. Detects empty union branches such as `a | ` or `| b`.
 */
export function splitContextUnion(pattern: string): {
  readonly ok: boolean;
  readonly parts: readonly string[];
  readonly detail?: string;
} {
  if (pattern.trim().length === 0) {
    return { ok: false, parts: [], detail: 'Rule context pattern must not be empty' };
  }
  const rawParts: string[] = [];
  let parenDepth = 0;
  let bracketDepth = 0;
  let quote = '';
  let cur = '';
  for (const ch of pattern) {
    if (quote) {
      if (ch === quote) {
        quote = '';
      }
      cur += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
      continue;
    }
    if (ch === '(') {
      parenDepth += 1;
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth -= 1;
    } else if (ch === '[') {
      bracketDepth += 1;
    } else if (ch === ']' && bracketDepth > 0) {
      bracketDepth -= 1;
    }
    if (ch === '|' && parenDepth === 0 && bracketDepth === 0) {
      rawParts.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  rawParts.push(cur);

  const parts: string[] = [];
  for (const raw of rawParts) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      return { ok: false, parts: [], detail: `Empty union branch in rule/@context "${pattern}"` };
    }
    parts.push(trimmed);
  }
  return { ok: true, parts };
}

function findUnsupportedPredicateCall(expr: Expr): string | undefined {
  switch (expr.type) {
    case 'number':
    case 'string':
    case 'variable':
      return undefined;
    case 'call':
      // XPath 1.0 `id()` returns [] in our non-DTD-typed XDM, and `current()` is disallowed in
      // XSLT 1.0 §5.2 patterns; rejecting them prevents silent false non-matches in rule/@context.
      if (expr.name === 'id' || expr.name === 'current') {
        return `${expr.name}()`;
      }
      for (const arg of expr.args) {
        const hit = findUnsupportedPredicateCall(arg);
        if (hit) {
          return hit;
        }
      }
      return undefined;
    case 'binary':
    case 'union':
      return (
        findUnsupportedPredicateCall(expr.left) ?? findUnsupportedPredicateCall(expr.right)
      );
    case 'neg':
      return findUnsupportedPredicateCall(expr.operand);
    case 'filter': {
      const hit = findUnsupportedPredicateCall(expr.primary);
      if (hit) {
        return hit;
      }
      for (const p of expr.predicates) {
        const pHit = findUnsupportedPredicateCall(p);
        if (pHit) {
          return pHit;
        }
      }
      return undefined;
    }
    case 'path': {
      if (expr.start) {
        const sHit = findUnsupportedPredicateCall(expr.start);
        if (sHit) {
          return sHit;
        }
      }
      for (const s of expr.steps) {
        for (const p of s.predicates) {
          const pHit = findUnsupportedPredicateCall(p);
          if (pHit) {
            return pHit;
          }
        }
      }
      return undefined;
    }
  }
}

/**
 * Validates and rewrites a `rule/@context` pattern into root-evaluated XPath 1.0 expressions that
 * preserve XSLT 1.0 §5.2 pattern semantics for the supported subset:
 * - Supported: `/`, `/...`, `//...`, relative `child::` / `attribute::` (`@*`, `@name`) /
 *   `text()` / `comment()` / `processing-instruction()` / `node()` steps, `a//b[...]`
 *   descendant separators, top-level `|` unions, and XPath 1.0 predicates (incl. schema/pattern
 *   `$variables`).
 * - Rejected with `kind: 'unsupported'`: top-level `id(...)` / `key(...)` / other function calls,
 *   `.`, `..`, non-child/non-attribute axes (`ancestor::`, `descendant::`, `following-sibling::`,
 *   `self::`, `parent::`, `namespace::`, etc.), parenthesized pattern grouping `(a | b)`,
 *   variable-rooted patterns `$v/...`, and `id()`/`current()` inside context predicates.
 */
export function prepareRuleContext(pattern: string): ContextParseResult {
  const split = splitContextUnion(pattern);
  if (!split.ok) {
    return {
      ok: false,
      kind: 'invalid',
      detail: split.detail ?? 'Invalid rule/@context pattern',
    };
  }

  const branches: string[] = [];
  for (const alt of split.parts) {
    let toks;
    try {
      toks = tokenizeXPath(alt);
    } catch (err) {
      return {
        ok: false,
        kind: 'invalid',
        detail: err instanceof Error ? err.message : String(err),
      };
    }

    let bracketDepth = 0;
    let prevType: string | undefined;
    for (const tok of toks) {
      if (tok.type === 'punct' && tok.text === '[') {
        bracketDepth += 1;
      } else if (tok.type === 'punct' && tok.text === ']') {
        bracketDepth = Math.max(0, bracketDepth - 1);
      } else if (bracketDepth === 0) {
        if (tok.type === 'axis' && tok.text !== 'child' && tok.text !== 'attribute') {
          return {
            ok: false,
            kind: 'unsupported',
            detail: `Axis "${tok.text}::" is not supported in rule/@context (only child:: and attribute:: are supported)`,
          };
        }
        if (tok.type === 'punct' && (tok.text === '.' || tok.text === '..')) {
          return {
            ok: false,
            kind: 'unsupported',
            detail: `Step "${tok.text}" is not supported at top level of rule/@context`,
          };
        }
        if (tok.type === 'func') {
          return {
            ok: false,
            kind: 'unsupported',
            detail: `Function "${tok.text}()" is not supported at top level of rule/@context`,
          };
        }
        if (tok.type === 'punct' && tok.text === '(' && prevType !== 'nodeType') {
          return {
            ok: false,
            kind: 'unsupported',
            detail: 'Parenthesized expressions are not supported at top level of rule/@context',
          };
        }
        if (tok.type === 'var') {
          return {
            ok: false,
            kind: 'unsupported',
            detail: `Variable reference "$${tok.text}" is only allowed inside predicates in rule/@context`,
          };
        }
      }
      prevType = tok.type;
    }

    let ast: Expr;
    try {
      ast = parseXPath(alt);
    } catch (err) {
      const msg = err instanceof XPathError ? err.message : String(err);
      return { ok: false, kind: 'invalid', detail: msg };
    }

    if (ast.type !== 'path' || ast.start !== null) {
      return {
        ok: false,
        kind: 'unsupported',
        detail: `Rule context branch "${alt}" must be a child/attribute location path pattern`,
      };
    }

    for (const step of ast.steps) {
      const isDescendantSep =
        step.axis === DESCENDANT_NODE_STEP.axis &&
        step.test.kind === 'node' &&
        step.predicates.length === 0;
      if (step.axis !== 'child' && step.axis !== 'attribute' && !isDescendantSep) {
        return {
          ok: false,
          kind: 'unsupported',
          detail: `Axis "${step.axis}::" is not supported in rule/@context`,
        };
      }
      for (const pred of step.predicates) {
        const badCall = findUnsupportedPredicateCall(pred);
        if (badCall) {
          return {
            ok: false,
            kind: 'unsupported',
            detail: `Function "${badCall}" is not supported inside rule/@context predicates`,
          };
        }
      }
    }

    branches.push(ast.absolute ? alt : `//${alt}`);
  }

  return { ok: true, branches };
}
