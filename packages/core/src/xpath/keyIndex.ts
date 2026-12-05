import { parseXPath, tokenizeXPath, XPathError, type Expr, type Step } from './xpath1Parser';
import type { XNode } from './xmlTree';

/** XSLT 1.0 §12.2 key definition (`name`, `match`, `use`). */
export interface XPathKeyDefinition {
  /** Unprefixed NCName identifying the key. */
  readonly name: string;
  /** Restricted XSLT 1.0 §5.2 match pattern selecting nodes to index. */
  readonly match: string;
  /** XPath 1.0 expression evaluated at each matched node to compute key value(s). */
  readonly use: string;
}

/** Resource limits applied while building a key index. */
export interface KeyIndexLimits {
  /** Maximum evaluator operations before aborting with `XPATH_LIMIT`. */
  readonly maxOps: number;
  /** Optional wall-clock deadline in `Date.now()` milliseconds. */
  readonly deadline?: number;
  /** Maximum matched nodes / indexed entries before aborting with `XPATH_LIMIT`. */
  readonly maxNodes?: number;
}

export interface CompiledKeyDefinition {
  readonly name: string;
  readonly matchBranches: readonly Expr[];
  readonly useExpr: Expr;
}

export interface KeyIndexState {
  readonly root: XNode;
  readonly namespaces: ReadonlyMap<string, string>;
  readonly limits: KeyIndexLimits;
  readonly definitionsByName: ReadonlyMap<string, readonly CompiledKeyDefinition[]>;
  readonly builtByName: Map<string, ReadonlyMap<string, readonly XNode[]>>;
  readonly buildCounts: Map<string, number>;
  readonly inProgress: Set<string>;
  totalEntries: number;
}

declare const KEY_INDEX_BRAND: unique symbol;

/** Opaque, lazily populated key index bound to a single parsed XML document and namespace map. */
export interface KeyIndex {
  readonly [KEY_INDEX_BRAND]: true;
}

export const DEFAULT_KEY_MAX_OPS = 20_000_000;
export const DEFAULT_KEY_MAX_NODES = 1_000_000;

const DESCENDANT_NODE_STEP: Step = {
  axis: 'descendant-or-self',
  test: { kind: 'node' },
  predicates: [],
};

const KEY_STATES = new WeakMap<KeyIndex, KeyIndexState>();

/** Validates that a key name is an unprefixed XML 1.0 NCName. */
function validateKeyName(name: string): void {
  if (name.length === 0 || name.includes(':') || /\s/.test(name)) {
    throw new XPathError(
      'XPATH_SYNTAX',
      `Invalid key name "${name}": key name must be an unprefixed NCName`,
    );
  }
  try {
    const toks = tokenizeXPath(`$${name}`);
    if (toks.length !== 2 || toks[0]?.type !== 'var' || toks[0].text !== name) {
      throw new XPathError(
        'XPATH_SYNTAX',
        `Invalid key name "${name}": key name must be an unprefixed NCName`,
      );
    }
  } catch (err) {
    if (err instanceof XPathError) {
      throw new XPathError(
        'XPATH_SYNTAX',
        `Invalid key name "${name}": key name must be an unprefixed NCName`,
      );
    }
    throw err;
  }
}

function assertNoDisallowedPredicateConstructs(expr: Expr): void {
  switch (expr.type) {
    case 'number':
    case 'string':
      return;
    case 'variable':
      throw new XPathError(
        'XPATH_SYNTAX',
        `Variable reference "$${expr.name}" is not allowed in key match patterns`,
        expr.pos,
      );
    case 'call':
      if (expr.name === 'key') {
        throw new XPathError(
          'XPATH_SYNTAX',
          'key() is not allowed inside key match patterns',
          expr.pos,
        );
      }
      for (const arg of expr.args) {
        assertNoDisallowedPredicateConstructs(arg);
      }
      return;
    case 'binary':
    case 'union':
      assertNoDisallowedPredicateConstructs(expr.left);
      assertNoDisallowedPredicateConstructs(expr.right);
      return;
    case 'neg':
      assertNoDisallowedPredicateConstructs(expr.operand);
      return;
    case 'filter':
      assertNoDisallowedPredicateConstructs(expr.primary);
      for (const pred of expr.predicates) {
        assertNoDisallowedPredicateConstructs(pred);
      }
      return;
    case 'path':
      if (expr.start) {
        assertNoDisallowedPredicateConstructs(expr.start);
      }
      for (const step of expr.steps) {
        for (const pred of step.predicates) {
          assertNoDisallowedPredicateConstructs(pred);
        }
      }
      return;
  }
}

function collectUnionBranches(expr: Expr, out: Expr[]): void {
  if (expr.type === 'union') {
    collectUnionBranches(expr.left, out);
    collectUnionBranches(expr.right, out);
    return;
  }
  out.push(expr);
}

/**
 * Validates and compiles an XSLT 1.0 §5.2 match pattern subset (`/`, `//`, `|`, name/node tests,
 * `child::` / `attribute::` (`@`), and predicates) into absolute path expressions evaluated from
 * the document root.
 */
export function compileKeyMatchPattern(match: string): readonly Expr[] {
  if (match.trim().length === 0) {
    throw new XPathError('XPATH_SYNTAX', 'Key match pattern must not be empty', 0);
  }

  // Reject disallowed top-level tokens outside `[...]` predicates (`func(...)`, grouping `(`,
  // `.` / `..`, and non-child/non-attribute axes such as `ancestor::` or `descendant::`).
  const toks = tokenizeXPath(match);
  let bracketDepth = 0;
  let prevType: string | undefined;
  for (const tok of toks) {
    if (tok.type === 'punct' && tok.text === '[') {
      bracketDepth += 1;
    } else if (tok.type === 'punct' && tok.text === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
    } else if (bracketDepth === 0) {
      if (tok.type === 'axis' && tok.text !== 'child' && tok.text !== 'attribute') {
        throw new XPathError(
          'XPATH_SYNTAX',
          `Axis "${tok.text}::" is not allowed in key match patterns`,
          tok.pos,
        );
      }
      if (tok.type === 'punct' && (tok.text === '.' || tok.text === '..')) {
        throw new XPathError(
          'XPATH_SYNTAX',
          `Step "${tok.text}" is not allowed in key match patterns`,
          tok.pos,
        );
      }
      if (tok.type === 'func') {
        throw new XPathError(
          'XPATH_SYNTAX',
          `Function "${tok.text}()" is not allowed in key match patterns`,
          tok.pos,
        );
      }
      if (tok.type === 'punct' && tok.text === '(' && prevType !== 'nodeType') {
        throw new XPathError(
          'XPATH_SYNTAX',
          'Parenthesized expressions are not allowed in key match patterns',
          tok.pos,
        );
      }
    }
    prevType = tok.type;
  }

  const ast = parseXPath(match);
  const branches: Expr[] = [];
  collectUnionBranches(ast, branches);

  const compiled: Expr[] = [];
  for (const branch of branches) {
    if (branch.type !== 'path' || branch.start !== null) {
      throw new XPathError(
        'XPATH_SYNTAX',
        'Invalid key match pattern: expected location path',
        branch.type === 'variable' || branch.type === 'call' ? branch.pos : undefined,
      );
    }
    for (const step of branch.steps) {
      const isDescendantSep =
        step.axis === 'descendant-or-self' &&
        step.test.kind === 'node' &&
        step.predicates.length === 0;
      if (step.axis !== 'child' && step.axis !== 'attribute' && !isDescendantSep) {
        throw new XPathError(
          'XPATH_SYNTAX',
          `Axis "${step.axis}::" is not allowed in key match patterns`,
        );
      }
      for (const pred of step.predicates) {
        assertNoDisallowedPredicateConstructs(pred);
      }
    }
    if (branch.absolute) {
      compiled.push(branch);
    } else {
      compiled.push({
        type: 'path',
        start: null,
        absolute: true,
        steps: [DESCENDANT_NODE_STEP, ...branch.steps],
      });
    }
  }
  return compiled;
}

/** Validates and compiles all key definitions, grouping multiple definitions of the same name. */
export function compileKeyDefinitions(
  keys: readonly XPathKeyDefinition[],
): ReadonlyMap<string, readonly CompiledKeyDefinition[]> {
  const byName = new Map<string, CompiledKeyDefinition[]>();
  for (const def of keys) {
    validateKeyName(def.name);
    const matchBranches = compileKeyMatchPattern(def.match);
    if (def.use.trim().length === 0) {
      throw new XPathError('XPATH_SYNTAX', `Key "${def.name}" use expression must not be empty`, 0);
    }
    const useExpr = parseXPath(def.use);
    const list = byName.get(def.name);
    const compiled: CompiledKeyDefinition = { name: def.name, matchBranches, useExpr };
    if (list) {
      list.push(compiled);
    } else {
      byName.set(def.name, [compiled]);
    }
  }
  return byName;
}

/** Creates an opaque `KeyIndex` handle backed by a module-private `WeakMap`. */
export function createKeyIndexHandle(
  root: XNode,
  namespaces: ReadonlyMap<string, string>,
  definitionsByName: ReadonlyMap<string, readonly CompiledKeyDefinition[]>,
  limits?: KeyIndexLimits,
): KeyIndex {
  const normalizedLimits: KeyIndexLimits = {
    maxOps: limits?.maxOps ?? DEFAULT_KEY_MAX_OPS,
    ...(limits?.deadline !== undefined ? { deadline: limits.deadline } : {}),
    ...(limits?.maxNodes !== undefined ? { maxNodes: limits.maxNodes } : {}),
  };
  const handle = Object.freeze({}) as KeyIndex;
  KEY_STATES.set(handle, {
    root,
    namespaces,
    limits: normalizedLimits,
    definitionsByName,
    builtByName: new Map(),
    buildCounts: new Map(),
    inProgress: new Set(),
    totalEntries: 0,
  });
  return handle;
}

/** Returns the internal mutable state for an opaque `KeyIndex` handle. */
export function getKeyIndexState(index: KeyIndex): KeyIndexState | undefined {
  return KEY_STATES.get(index);
}

/**
 * @internal Test helper returning how many times a given key name has been built in `index`.
 */
export function getKeyIndexBuildCount(index: KeyIndex, keyName: string): number {
  return KEY_STATES.get(index)?.buildCounts.get(keyName) ?? 0;
}
