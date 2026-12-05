/**
 * XPath 1.0 lexer and parser (W3C XPath 1.0, sections 2 and 3). Produces a small AST.
 * Pure TypeScript; throws `XPathError` for expected failures (callers convert to results).
 */

export type XPathErrorCode =
  | 'XPATH_SYNTAX'
  | 'XPATH_UNBOUND_PREFIX'
  | 'XPATH_UNKNOWN_FUNCTION'
  | 'XPATH_UNDEFINED_VARIABLE'
  | 'XPATH_UNDEFINED_KEY'
  | 'XPATH_ARITY'
  | 'XPATH_TYPE'
  | 'XPATH_LIMIT'
  /** XPath 3.1 engine errors that have no finer 1.0 equivalent (see the engine message). */
  | 'XPATH_EVAL';

export class XPathError extends Error {
  readonly code: XPathErrorCode;
  readonly position: number | undefined;
  constructor(code: XPathErrorCode, message: string, position?: number) {
    super(message);
    this.name = 'XPathError';
    this.code = code;
    this.position = position;
  }
}

export type Axis =
  | 'ancestor'
  | 'ancestor-or-self'
  | 'attribute'
  | 'child'
  | 'descendant'
  | 'descendant-or-self'
  | 'following'
  | 'following-sibling'
  | 'namespace'
  | 'parent'
  | 'preceding'
  | 'preceding-sibling'
  | 'self';

export type NodeTest =
  | { readonly kind: 'name'; readonly prefix: string | null; readonly local: string }
  | { readonly kind: 'anyName' }
  | { readonly kind: 'prefixAny'; readonly prefix: string }
  | { readonly kind: 'node' }
  | { readonly kind: 'text' }
  | { readonly kind: 'comment' }
  | { readonly kind: 'pi'; readonly target: string | null };

export interface Step {
  readonly axis: Axis;
  readonly test: NodeTest;
  readonly predicates: readonly Expr[];
}

export type BinaryOp =
  'or' | 'and' | '=' | '!=' | '<' | '<=' | '>' | '>=' | '+' | '-' | '*' | 'div' | 'mod';

export type Expr =
  | { readonly type: 'number'; readonly value: number }
  | { readonly type: 'string'; readonly value: string }
  | { readonly type: 'variable'; readonly name: string; readonly pos: number }
  | {
      readonly type: 'call';
      readonly name: string;
      readonly args: readonly Expr[];
      readonly pos: number;
    }
  | { readonly type: 'binary'; readonly op: BinaryOp; readonly left: Expr; readonly right: Expr }
  | { readonly type: 'neg'; readonly operand: Expr }
  | { readonly type: 'union'; readonly left: Expr; readonly right: Expr }
  | { readonly type: 'filter'; readonly primary: Expr; readonly predicates: readonly Expr[] }
  | {
      readonly type: 'path';
      /** Optional leading expression (filter expression); null for location paths. */
      readonly start: Expr | null;
      readonly absolute: boolean;
      readonly steps: readonly Step[];
    };

type TokType =
  | 'num'
  | 'str'
  | 'name' // NCName or QName (no star)
  | 'prefixStar' // ncname:*
  | 'star'
  | 'axis'
  | 'nodeType'
  | 'func'
  | 'var'
  | 'op' // operator (and, or, mod, div, *, =, etc.)
  | 'punct'
  | 'eof';

interface Tok {
  readonly type: TokType;
  readonly text: string;
  readonly num?: number;
  readonly pos: number;
}

const AXES = new Set<string>([
  'ancestor',
  'ancestor-or-self',
  'attribute',
  'child',
  'descendant',
  'descendant-or-self',
  'following',
  'following-sibling',
  'namespace',
  'parent',
  'preceding',
  'preceding-sibling',
  'self',
]);
const NODE_TYPES = new Set(['comment', 'text', 'processing-instruction', 'node']);

function inRanges(cp: number, ranges: readonly (readonly [number, number])[]): boolean {
  return ranges.some(([lo, hi]) => cp >= lo && cp <= hi);
}

// XML 1.0 (5th ed.) NameStartChar / NameChar without ':' (NCName), section 2.3.
const NAME_START_RANGES = [
  [0x41, 0x5a],
  [0x5f, 0x5f],
  [0x61, 0x7a],
  [0xc0, 0xd6],
  [0xd8, 0xf6],
  [0xf8, 0x2ff],
  [0x370, 0x37d],
  [0x37f, 0x1fff],
  [0x200c, 0x200d],
  [0x2070, 0x218f],
  [0x2c00, 0x2fef],
  [0x3001, 0xd7ff],
  [0xf900, 0xfdcf],
  [0xfdf0, 0xfffd],
  [0x10000, 0xeffff],
] as const;
const NAME_EXTRA_RANGES = [
  [0x2d, 0x2e],
  [0x30, 0x39],
  [0xb7, 0xb7],
  [0x300, 0x36f],
  [0x203f, 0x2040],
] as const;

function readNCName(src: string, start: number): number {
  let i = start;
  while (i < src.length) {
    const cp = src.codePointAt(i) ?? 0;
    const ok = inRanges(cp, NAME_START_RANGES) || (i > start && inRanges(cp, NAME_EXTRA_RANGES));
    if (!ok) {
      break;
    }
    i += cp > 0xffff ? 2 : 1;
  }
  return i;
}

export function tokenizeXPath(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const prevAllowsOperator = (): boolean => {
    const p = toks[toks.length - 1];
    if (!p) {
      return false;
    }
    if (p.type === 'op') {
      return false;
    }
    if (p.type === 'punct') {
      return p.text === ')' || p.text === ']' || p.text === '.' || p.text === '..';
    }
    if (p.type === 'axis') {
      return false;
    }
    return true;
  };
  while (i < src.length) {
    const ch = src.charAt(i);
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }
    const pos = i;
    if (ch === '"' || ch === "'") {
      const end = src.indexOf(ch, i + 1);
      if (end < 0) {
        throw new XPathError('XPATH_SYNTAX', 'Unterminated string literal', pos);
      }
      toks.push({ type: 'str', text: src.slice(i + 1, end), pos });
      i = end + 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || (ch === '.' && /[0-9]/.test(src.charAt(i + 1)))) {
      const m = /^(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)/.exec(src.slice(i));
      const text = m ? m[0] : ch;
      toks.push({ type: 'num', text, num: Number(text), pos });
      i += text.length;
      continue;
    }
    if (src.startsWith('//', i)) {
      toks.push({ type: 'punct', text: '//', pos });
      i += 2;
      continue;
    }
    if (src.startsWith('..', i)) {
      toks.push({ type: 'punct', text: '..', pos });
      i += 2;
      continue;
    }
    if (src.startsWith('::', i)) {
      toks.push({ type: 'punct', text: '::', pos });
      i += 2;
      continue;
    }
    if (src.startsWith('!=', i) || src.startsWith('<=', i) || src.startsWith('>=', i)) {
      toks.push({ type: 'op', text: src.slice(i, i + 2), pos });
      i += 2;
      continue;
    }
    if ('=<>+-|'.includes(ch)) {
      toks.push({ type: 'op', text: ch, pos });
      i += 1;
      continue;
    }
    if ('()[]@,./'.includes(ch)) {
      toks.push({ type: 'punct', text: ch, pos });
      i += 1;
      continue;
    }
    if (ch === '$') {
      const end = readNCName(src, i + 1);
      let stop = end;
      if (src.charAt(stop) === ':' && stop + 1 < src.length) {
        const e2 = readNCName(src, stop + 1);
        if (e2 > stop + 1) {
          stop = e2;
        }
      }
      if (stop === i + 1) {
        throw new XPathError('XPATH_SYNTAX', 'Expected variable name after "$"', pos);
      }
      toks.push({ type: 'var', text: src.slice(i + 1, stop), pos });
      i = stop;
      continue;
    }
    if (ch === '*') {
      toks.push({ type: prevAllowsOperator() ? 'op' : 'star', text: '*', pos });
      i += 1;
      continue;
    }
    const nameEnd = readNCName(src, i);
    if (nameEnd > i) {
      const first = src.slice(i, nameEnd);
      // Operator names are only operators when a preceding token allows it.
      if (
        prevAllowsOperator() &&
        (first === 'and' || first === 'or' || first === 'mod' || first === 'div')
      ) {
        toks.push({ type: 'op', text: first, pos });
        i = nameEnd;
        continue;
      }
      // Axis name: NCName followed by '::' (whitespace allowed).
      let j = nameEnd;
      while (j < src.length && /\s/.test(src.charAt(j))) {
        j += 1;
      }
      if (src.startsWith('::', j)) {
        if (!AXES.has(first)) {
          throw new XPathError('XPATH_SYNTAX', `Unknown axis "${first}"`, pos);
        }
        toks.push({ type: 'axis', text: first, pos });
        i = nameEnd;
        continue;
      }
      let full = first;
      let end = nameEnd;
      let kind: TokType = 'name';
      if (src.charAt(nameEnd) === ':' && src.charAt(nameEnd + 1) !== ':') {
        if (src.charAt(nameEnd + 1) === '*') {
          toks.push({ type: 'prefixStar', text: first, pos });
          i = nameEnd + 2;
          continue;
        }
        const e2 = readNCName(src, nameEnd + 1);
        if (e2 > nameEnd + 1) {
          full = src.slice(i, e2);
          end = e2;
        }
      }
      let k = end;
      while (k < src.length && /\s/.test(src.charAt(k))) {
        k += 1;
      }
      if (src.charAt(k) === '(') {
        kind = NODE_TYPES.has(full) ? 'nodeType' : 'func';
      }
      toks.push({ type: kind, text: full, pos });
      i = end;
      continue;
    }
    throw new XPathError('XPATH_SYNTAX', `Unexpected character "${ch}"`, pos);
  }
  toks.push({ type: 'eof', text: '', pos: src.length });
  return toks;
}

const MAX_PARSE_DEPTH = 200;

export function parseXPath(src: string): Expr {
  const toks = tokenizeXPath(src);
  let p = 0;
  let depth = 0;

  const peek = (): Tok => toks[p] ?? { type: 'eof', text: '', pos: src.length };
  const next = (): Tok => {
    const t = peek();
    p += 1;
    return t;
  };
  const isPunct = (text: string): boolean => peek().type === 'punct' && peek().text === text;
  const isOp = (text: string): boolean => peek().type === 'op' && peek().text === text;
  const expectPunct = (text: string): void => {
    if (!isPunct(text)) {
      throw new XPathError('XPATH_SYNTAX', `Expected "${text}"`, peek().pos);
    }
    p += 1;
  };

  const enter = (): void => {
    depth += 1;
    if (depth > MAX_PARSE_DEPTH) {
      throw new XPathError('XPATH_LIMIT', 'Expression is nested too deeply', peek().pos);
    }
  };

  const parseOr = (): Expr => {
    enter();
    let left = parseAnd();
    while (isOp('or')) {
      next();
      left = { type: 'binary', op: 'or', left, right: parseAnd() };
    }
    depth -= 1;
    return left;
  };
  const parseAnd = (): Expr => {
    let left = parseEquality();
    while (isOp('and')) {
      next();
      left = { type: 'binary', op: 'and', left, right: parseEquality() };
    }
    return left;
  };
  const parseEquality = (): Expr => {
    let left = parseRelational();
    while (isOp('=') || isOp('!=')) {
      const op = next().text as '=' | '!=';
      left = { type: 'binary', op, left, right: parseRelational() };
    }
    return left;
  };
  const parseRelational = (): Expr => {
    let left = parseAdditive();
    while (isOp('<') || isOp('<=') || isOp('>') || isOp('>=')) {
      const op = next().text as '<' | '<=' | '>' | '>=';
      left = { type: 'binary', op, left, right: parseAdditive() };
    }
    return left;
  };
  const parseAdditive = (): Expr => {
    let left = parseMultiplicative();
    while (isOp('+') || isOp('-')) {
      const op = next().text as '+' | '-';
      left = { type: 'binary', op, left, right: parseMultiplicative() };
    }
    return left;
  };
  const parseMultiplicative = (): Expr => {
    let left = parseUnary();
    while (isOp('*') || isOp('div') || isOp('mod')) {
      const op = next().text as '*' | 'div' | 'mod';
      left = { type: 'binary', op, left, right: parseUnary() };
    }
    return left;
  };
  const parseUnary = (): Expr => {
    if (isOp('-')) {
      next();
      enter();
      const operand = parseUnary();
      depth -= 1;
      return { type: 'neg', operand };
    }
    return parseUnion();
  };
  const parseUnion = (): Expr => {
    let left = parsePath();
    while (isOp('|')) {
      next();
      left = { type: 'union', left, right: parsePath() };
    }
    return left;
  };

  const parsePredicates = (): Expr[] => {
    const preds: Expr[] = [];
    while (isPunct('[')) {
      next();
      preds.push(parseOr());
      expectPunct(']');
    }
    return preds;
  };

  const startsStep = (): boolean => {
    const t = peek();
    if (
      t.type === 'name' ||
      t.type === 'prefixStar' ||
      t.type === 'star' ||
      t.type === 'axis' ||
      t.type === 'nodeType'
    ) {
      return true;
    }
    return t.type === 'punct' && (t.text === '@' || t.text === '.' || t.text === '..');
  };

  const DESCENDANT_STEP: Step = {
    axis: 'descendant-or-self',
    test: { kind: 'node' },
    predicates: [],
  };

  const parseStep = (): Step => {
    if (isPunct('.')) {
      next();
      return { axis: 'self', test: { kind: 'node' }, predicates: [] };
    }
    if (isPunct('..')) {
      next();
      return { axis: 'parent', test: { kind: 'node' }, predicates: [] };
    }
    let axis: Axis = 'child';
    if (peek().type === 'axis') {
      axis = next().text as Axis;
      expectPunct('::');
    } else if (isPunct('@')) {
      next();
      axis = 'attribute';
    }
    const t = next();
    let test: NodeTest;
    if (t.type === 'star') {
      test = { kind: 'anyName' };
    } else if (t.type === 'prefixStar') {
      test = { kind: 'prefixAny', prefix: t.text };
    } else if (t.type === 'name') {
      const idx = t.text.indexOf(':');
      test =
        idx < 0
          ? { kind: 'name', prefix: null, local: t.text }
          : { kind: 'name', prefix: t.text.slice(0, idx), local: t.text.slice(idx + 1) };
    } else if (t.type === 'nodeType') {
      expectPunct('(');
      let target: string | null = null;
      if (t.text === 'processing-instruction' && peek().type === 'str') {
        target = next().text;
      }
      expectPunct(')');
      test =
        t.text === 'node'
          ? { kind: 'node' }
          : t.text === 'text'
            ? { kind: 'text' }
            : t.text === 'comment'
              ? { kind: 'comment' }
              : { kind: 'pi', target };
    } else {
      throw new XPathError('XPATH_SYNTAX', 'Expected a node test', t.pos);
    }
    return { axis, test, predicates: parsePredicates() };
  };

  const parseRelativeSteps = (): Step[] => {
    const steps: Step[] = [parseStep()];
    while (isPunct('/') || isPunct('//')) {
      const sep = next().text;
      if (sep === '//') {
        steps.push(DESCENDANT_STEP);
      }
      steps.push(parseStep());
    }
    return steps;
  };

  const parsePrimary = (): Expr | null => {
    const t = peek();
    if (t.type === 'num') {
      next();
      return { type: 'number', value: t.num ?? 0 };
    }
    if (t.type === 'str') {
      next();
      return { type: 'string', value: t.text };
    }
    if (t.type === 'var') {
      next();
      return { type: 'variable', name: t.text, pos: t.pos };
    }
    if (t.type === 'punct' && t.text === '(') {
      next();
      const e = parseOr();
      expectPunct(')');
      return e;
    }
    if (t.type === 'func') {
      next();
      expectPunct('(');
      const args: Expr[] = [];
      if (!isPunct(')')) {
        args.push(parseOr());
        while (isPunct(',')) {
          next();
          args.push(parseOr());
        }
      }
      expectPunct(')');
      return { type: 'call', name: t.text, args, pos: t.pos };
    }
    return null;
  };

  const parsePath = (): Expr => {
    const primary = parsePrimary();
    if (primary) {
      const preds = parsePredicates();
      const base: Expr =
        preds.length > 0 ? { type: 'filter', primary, predicates: preds } : primary;
      if (isPunct('/') || isPunct('//')) {
        const sep = next().text;
        const steps: Step[] = [];
        if (sep === '//') {
          steps.push(DESCENDANT_STEP);
        }
        steps.push(...parseRelativeSteps());
        return { type: 'path', start: base, absolute: false, steps };
      }
      return base;
    }
    if (isPunct('/') || isPunct('//')) {
      const sep = next().text;
      const steps: Step[] = [];
      if (sep === '//') {
        steps.push(DESCENDANT_STEP);
        steps.push(...parseRelativeSteps());
      } else if (startsStep()) {
        steps.push(...parseRelativeSteps());
      }
      return { type: 'path', start: null, absolute: true, steps };
    }
    if (startsStep()) {
      return { type: 'path', start: null, absolute: false, steps: parseRelativeSteps() };
    }
    const t = peek();
    throw new XPathError(
      'XPATH_SYNTAX',
      t.type === 'eof' ? 'Unexpected end of expression' : `Unexpected token "${t.text}"`,
      t.pos,
    );
  };

  const result = parseOr();
  if (peek().type !== 'eof') {
    throw new XPathError('XPATH_SYNTAX', `Unexpected token "${peek().text}"`, peek().pos);
  }
  return result;
}
