import {
  parseXPath,
  XPathError,
  type Axis,
  type Expr,
  type NodeTest,
  type Step,
} from './xpath1Parser';
import { namespaceNodesOf, stringValue, type XNode } from './xmlTree';
import {
  compileKeyDefinitions,
  createKeyIndexHandle,
  DEFAULT_KEY_MAX_NODES,
  getKeyIndexState,
  type CompiledKeyDefinition,
  type KeyIndex,
  type KeyIndexLimits,
  type KeyIndexState,
  type XPathKeyDefinition,
} from './keyIndex';

export type { KeyIndex, KeyIndexLimits, XPathKeyDefinition } from './keyIndex';

/** XPath 1.0 value: node-set (document order, unique), number, string, or boolean. */
export type XValue = readonly XNode[] | number | string | boolean;

export interface EvalLimits {
  /** Maximum evaluator operations (node visits, function calls) before aborting. */
  readonly maxOps: number;
  /** Optional wall-clock deadline in `Date.now()` milliseconds (checked periodically). */
  readonly deadline?: number;
  /** Maximum matched nodes / entries while building key indices (default 1,000,000). */
  readonly maxNodes?: number;
}

interface Ctx {
  readonly node: XNode;
  readonly position: number;
  readonly size: number;
}

const EMPTY_VARIABLES: ReadonlyMap<string, XValue> = new Map();

class Evaluator {
  private ops = 0;
  constructor(
    private readonly root: XNode,
    private readonly namespaces: ReadonlyMap<string, string>,
    private readonly limits: EvalLimits,
    private readonly variables: ReadonlyMap<string, XValue> = EMPTY_VARIABLES,
    private readonly keyIndex?: KeyIndex,
    private readonly keyIndexState?: KeyIndexState,
    private readonly onTick?: (n: number) => void,
    private readonly currentNode?: XNode,
  ) {}

  getOpsCount(): number {
    return this.ops;
  }

  private tick(n = 1): void {
    this.ops += n;
    if (this.ops > this.limits.maxOps) {
      throw new XPathError('XPATH_LIMIT', 'Evaluation exceeded the operation limit');
    }
    if (
      this.limits.deadline !== undefined &&
      (this.ops & 0x3fff) < n &&
      Date.now() > this.limits.deadline
    ) {
      throw new XPathError('XPATH_LIMIT', 'Evaluation exceeded the time limit');
    }
    this.onTick?.(n);
  }

  run(expr: Expr, node: XNode): XValue {
    return this.eval(expr, { node, position: 1, size: 1 });
  }

  private resolvePrefix(prefix: string): string {
    const uri = this.namespaces.get(prefix);
    if (uri === undefined) {
      throw new XPathError('XPATH_UNBOUND_PREFIX', `Namespace prefix "${prefix}" is not bound`);
    }
    return uri;
  }

  private eval(expr: Expr, ctx: Ctx): XValue {
    this.tick();
    switch (expr.type) {
      case 'number':
        return expr.value;
      case 'string':
        return expr.value;
      case 'variable': {
        if (expr.name.includes(':')) {
          throw new XPathError(
            'XPATH_UNDEFINED_VARIABLE',
            `Variable $${expr.name} is not defined`,
            expr.pos,
          );
        }
        const value = this.variables.get(expr.name);
        if (value === undefined) {
          throw new XPathError(
            'XPATH_UNDEFINED_VARIABLE',
            `Variable $${expr.name} is not defined`,
            expr.pos,
          );
        }
        return value;
      }
      case 'neg':
        return -toNumber(this.eval(expr.operand, ctx));
      case 'binary':
        return this.binary(expr.op, expr.left, expr.right, ctx);
      case 'union': {
        const l = this.eval(expr.left, ctx);
        const r = this.eval(expr.right, ctx);
        if (!isNodeSet(l) || !isNodeSet(r)) {
          throw new XPathError('XPATH_TYPE', 'Operands of "|" must be node-sets');
        }
        return sortUnique([...l, ...r]);
      }
      case 'filter': {
        const base = this.eval(expr.primary, ctx);
        if (!isNodeSet(base)) {
          throw new XPathError('XPATH_TYPE', 'Predicates require a node-set');
        }
        let nodes = base;
        for (const pred of expr.predicates) {
          nodes = this.applyPredicate(nodes, pred);
        }
        return nodes;
      }
      case 'path': {
        let current: readonly XNode[];
        if (expr.start) {
          const v = this.eval(expr.start, ctx);
          if (!isNodeSet(v)) {
            if (expr.steps.length === 0) {
              return v;
            }
            throw new XPathError('XPATH_TYPE', 'Path steps require a node-set');
          }
          current = v;
        } else if (expr.absolute) {
          current = [this.root];
        } else {
          current = [ctx.node];
        }
        for (const step of expr.steps) {
          current = this.applyStep(current, step);
        }
        return current;
      }
      case 'call':
        return this.call(expr.name, expr.args, ctx, expr.pos);
    }
  }

  private binary(op: string, leftE: Expr, rightE: Expr, ctx: Ctx): XValue {
    if (op === 'or') {
      return toBoolean(this.eval(leftE, ctx)) || toBoolean(this.eval(rightE, ctx));
    }
    if (op === 'and') {
      return toBoolean(this.eval(leftE, ctx)) && toBoolean(this.eval(rightE, ctx));
    }
    const l = this.eval(leftE, ctx);
    const r = this.eval(rightE, ctx);
    switch (op) {
      case '=':
      case '!=':
      case '<':
      case '<=':
      case '>':
      case '>=':
        return this.compare(op, l, r);
      case '+':
        return toNumber(l) + toNumber(r);
      case '-':
        return toNumber(l) - toNumber(r);
      case '*':
        return toNumber(l) * toNumber(r);
      case 'div':
        return toNumber(l) / toNumber(r);
      default:
        return toNumber(l) % toNumber(r);
    }
  }

  private compare(op: string, l: XValue, r: XValue): boolean {
    const cmp = (a: string | number | boolean, b: string | number | boolean): boolean => {
      if (op === '=' || op === '!=') {
        let eq: boolean;
        if (typeof a === 'boolean' || typeof b === 'boolean') {
          eq = toBoolean(a) === toBoolean(b);
        } else if (typeof a === 'number' || typeof b === 'number') {
          eq = toNumber(a) === toNumber(b);
        } else {
          eq = a === b;
        }
        return op === '=' ? eq : !eq;
      }
      const x = toNumber(a);
      const y = toNumber(b);
      return op === '<' ? x < y : op === '<=' ? x <= y : op === '>' ? x > y : x >= y;
    };
    const ln = isNodeSet(l);
    const rn = isNodeSet(r);
    if (ln && rn) {
      const rs = r.map((n) => stringValue(n));
      for (const a of l) {
        const sa = stringValue(a);
        this.tick();
        for (const sb of rs) {
          if (cmp(sa, sb)) {
            return true;
          }
        }
      }
      return false;
    }
    if (ln || rn) {
      const nodes = (ln ? l : r) as readonly XNode[];
      const other = (ln ? r : l) as string | number | boolean;
      if (typeof other === 'boolean') {
        return ln ? cmp(nodes.length > 0, other) : cmp(other, nodes.length > 0);
      }
      for (const n of nodes) {
        this.tick();
        const sv = stringValue(n);
        const operand: string | number = typeof other === 'number' ? toNumber(sv) : sv;
        if (ln ? cmp(operand, other) : cmp(other, operand)) {
          return true;
        }
      }
      return false;
    }
    return cmp(l as string | number | boolean, r as string | number | boolean);
  }

  private applyPredicate(nodes: readonly XNode[], pred: Expr): XNode[] {
    const out: XNode[] = [];
    const size = nodes.length;
    for (let i = 0; i < size; i += 1) {
      const node = nodes[i];
      if (!node) {
        continue;
      }
      const v = this.eval(pred, { node, position: i + 1, size });
      const keep = typeof v === 'number' ? v === i + 1 : toBoolean(v);
      if (keep) {
        out.push(node);
      }
    }
    return out;
  }

  private applyStep(input: readonly XNode[], step: Step): XNode[] {
    const reverse = isReverseAxis(step.axis);
    const collected: XNode[] = [];
    let needSort = input.length > 1;
    for (const node of input) {
      let candidates: XNode[] = [];
      this.axisNodes(node, step.axis, step.test, candidates);
      if (reverse) {
        candidates.sort((a, b) => b.order - a.order); // proximity order for predicates
      }
      for (const pred of step.predicates) {
        candidates = this.applyPredicate(candidates, pred);
      }
      if (candidates.length > 0) {
        for (const c of candidates) {
          collected.push(c);
        }
      }
    }
    if (!needSort && reverse) {
      needSort = true;
    }
    return needSort ? sortUnique(collected) : collected;
  }

  private matches(node: XNode, axis: Axis, test: NodeTest): boolean {
    const principal =
      axis === 'attribute' ? 'attribute' : axis === 'namespace' ? 'namespace' : 'element';
    switch (test.kind) {
      case 'node':
        return true;
      case 'text':
        return node.kind === 'text';
      case 'comment':
        return node.kind === 'comment';
      case 'pi':
        return node.kind === 'pi' && (test.target === null || node.qname === test.target);
      case 'anyName':
        return node.kind === principal;
      case 'prefixAny':
        return node.kind === principal && node.namespaceURI === this.resolvePrefix(test.prefix);
      case 'name': {
        if (node.kind !== principal) {
          return false;
        }
        if (principal === 'namespace') {
          return node.localName === test.local && test.prefix === null;
        }
        const uri = test.prefix === null ? '' : this.resolvePrefix(test.prefix);
        return node.localName === test.local && node.namespaceURI === uri;
      }
    }
  }

  private axisNodes(node: XNode, axis: Axis, test: NodeTest, out: XNode[]): void {
    const add = (n: XNode): void => {
      this.tick();
      if (this.matches(n, axis, test)) {
        out.push(n);
      }
    };
    switch (axis) {
      case 'self':
        add(node);
        return;
      case 'child':
        for (const c of node.children) {
          add(c);
        }
        return;
      case 'attribute':
        if (node.kind === 'element') {
          for (const a of node.attributes) {
            add(a);
          }
        }
        return;
      case 'namespace':
        if (node.kind === 'element') {
          for (const n of namespaceNodesOf(node)) {
            add(n);
          }
        }
        return;
      case 'parent':
        if (node.parent) {
          add(node.parent);
        }
        return;
      case 'descendant':
      case 'descendant-or-self': {
        if (axis === 'descendant-or-self') {
          add(node);
        }
        const stack: XNode[] = [];
        for (let i = node.children.length - 1; i >= 0; i -= 1) {
          const c = node.children[i];
          if (c) {
            stack.push(c);
          }
        }
        while (stack.length > 0) {
          const n = stack.pop();
          if (!n) {
            break;
          }
          add(n);
          for (let i = n.children.length - 1; i >= 0; i -= 1) {
            const c = n.children[i];
            if (c) {
              stack.push(c);
            }
          }
        }
        return;
      }
      case 'ancestor':
      case 'ancestor-or-self': {
        if (axis === 'ancestor-or-self') {
          add(node);
        }
        for (let p = node.parent; p; p = p.parent) {
          add(p);
        }
        return;
      }
      case 'following-sibling':
      case 'preceding-sibling': {
        if (node.kind === 'attribute' || node.kind === 'namespace' || !node.parent) {
          return;
        }
        const sibs = node.parent.children;
        const idx = sibs.indexOf(node);
        if (axis === 'following-sibling') {
          for (let i = idx + 1; i < sibs.length; i += 1) {
            const s = sibs[i];
            if (s) {
              add(s);
            }
          }
        } else {
          for (let i = 0; i < idx; i += 1) {
            const s = sibs[i];
            if (s) {
              add(s);
            }
          }
        }
        return;
      }
      case 'following':
      case 'preceding': {
        // Start from the nearest tree node; attributes/namespaces use their element.
        let base: XNode = node;
        if (base.kind === 'attribute' || base.kind === 'namespace') {
          if (!base.parent) {
            return;
          }
          base = base.parent;
        }
        if (axis === 'following') {
          // All nodes after `base` in document order excluding descendants of `base`.
          let cur: XNode | null = base;
          while (cur) {
            const parent: XNode | null = cur.parent;
            if (!parent) {
              break;
            }
            const sibs = parent.children;
            for (let i = sibs.indexOf(cur) + 1; i < sibs.length; i += 1) {
              const s = sibs[i];
              if (s) {
                this.axisNodes(s, 'descendant-or-self', test, out);
              }
            }
            cur = parent;
          }
        } else {
          let cur: XNode | null = base;
          while (cur) {
            const parent: XNode | null = cur.parent;
            if (!parent) {
              break;
            }
            const sibs = parent.children;
            for (let i = 0; i < sibs.indexOf(cur); i += 1) {
              const s = sibs[i];
              if (s) {
                this.axisNodes(s, 'descendant-or-self', test, out);
              }
            }
            cur = parent;
          }
        }
        return;
      }
    }
  }

  private call(name: string, args: readonly Expr[], ctx: Ctx, pos: number): XValue {
    const arity = (min: number, max: number): void => {
      if (args.length < min || args.length > max) {
        throw new XPathError(
          'XPATH_ARITY',
          `Function ${name}() received ${args.length} argument(s)`,
          pos,
        );
      }
    };
    const argVal = (i: number): XValue => {
      const a = args[i];
      if (!a) {
        throw new XPathError('XPATH_ARITY', `Function ${name}() is missing an argument`, pos);
      }
      return this.eval(a, ctx);
    };
    const strArg = (i: number): string => toStringValue(argVal(i));
    const numArg = (i: number): number => toNumber(argVal(i));
    const nodeSetArg = (i: number): readonly XNode[] => {
      const v = argVal(i);
      if (!isNodeSet(v)) {
        throw new XPathError(
          'XPATH_TYPE',
          `Argument ${i + 1} of ${name}() must be a node-set`,
          pos,
        );
      }
      return v;
    };
    const ctxOrFirst = (): XNode | undefined => {
      if (args.length === 0) {
        return ctx.node;
      }
      return nodeSetArg(0)[0];
    };
    this.tick();

    switch (name) {
      case 'last':
        arity(0, 0);
        return ctx.size;
      case 'position':
        arity(0, 0);
        return ctx.position;
      case 'count':
        arity(1, 1);
        return nodeSetArg(0).length;
      case 'id':
        arity(1, 1);
        argVal(0);
        return [];
      case 'current': {
        if (this.currentNode === undefined) {
          throw new XPathError('XPATH_UNKNOWN_FUNCTION', `Unknown function ${name}()`, pos);
        }
        arity(0, 0);
        return [this.currentNode];
      }
      case 'key': {
        if (!this.keyIndex || !this.keyIndexState) {
          throw new XPathError('XPATH_UNKNOWN_FUNCTION', `Unknown function ${name}()`, pos);
        }
        arity(2, 2);
        const keyName = strArg(0);
        const lookupObj = argVal(1);
        return this.lookupKey(keyName, lookupObj, pos);
      }
      case 'local-name': {
        arity(0, 1);
        const n = ctxOrFirst();
        return n &&
          (n.kind === 'element' ||
            n.kind === 'attribute' ||
            n.kind === 'pi' ||
            n.kind === 'namespace')
          ? n.localName
          : '';
      }
      case 'namespace-uri': {
        arity(0, 1);
        const n = ctxOrFirst();
        return n ? n.namespaceURI : '';
      }
      case 'name': {
        arity(0, 1);
        const n = ctxOrFirst();
        return n &&
          (n.kind === 'element' ||
            n.kind === 'attribute' ||
            n.kind === 'pi' ||
            n.kind === 'namespace')
          ? n.qname
          : '';
      }
      case 'string':
        arity(0, 1);
        return args.length === 0 ? stringValue(ctx.node) : strArg(0);
      case 'concat': {
        arity(2, Number.MAX_SAFE_INTEGER);
        let s = '';
        for (let i = 0; i < args.length; i += 1) {
          s += strArg(i);
        }
        return s;
      }
      case 'starts-with':
        arity(2, 2);
        return strArg(0).startsWith(strArg(1));
      case 'contains':
        arity(2, 2);
        return strArg(0).includes(strArg(1));
      case 'substring-before': {
        arity(2, 2);
        const s = strArg(0);
        const i = s.indexOf(strArg(1));
        return i < 0 ? '' : s.slice(0, i);
      }
      case 'substring-after': {
        arity(2, 2);
        const s = strArg(0);
        const t = strArg(1);
        const i = s.indexOf(t);
        return i < 0 ? '' : s.slice(i + t.length);
      }
      case 'substring': {
        arity(2, 3);
        const chars = Array.from(strArg(0));
        const start = xpathRound(numArg(1));
        const end = args.length === 3 ? start + xpathRound(numArg(2)) : Number.POSITIVE_INFINITY;
        let out = '';
        for (let i = 0; i < chars.length; i += 1) {
          const p = i + 1;
          if (p >= start && p < end) {
            out += chars[i];
          }
        }
        return out;
      }
      case 'string-length':
        arity(0, 1);
        return Array.from(args.length === 0 ? stringValue(ctx.node) : strArg(0)).length;
      case 'normalize-space':
        arity(0, 1);
        return (args.length === 0 ? stringValue(ctx.node) : strArg(0))
          .replace(/[ \t\r\n]+/g, ' ')
          .replace(/^ | $/g, '');
      case 'translate': {
        arity(3, 3);
        const s = Array.from(strArg(0));
        const from = Array.from(strArg(1));
        const to = Array.from(strArg(2));
        let out = '';
        for (const ch of s) {
          const idx = from.indexOf(ch);
          if (idx < 0) {
            out += ch;
          } else if (idx < to.length) {
            out += to[idx];
          }
        }
        return out;
      }
      case 'boolean':
        arity(1, 1);
        return toBoolean(argVal(0));
      case 'not':
        arity(1, 1);
        return !toBoolean(argVal(0));
      case 'true':
        arity(0, 0);
        return true;
      case 'false':
        arity(0, 0);
        return false;
      case 'lang': {
        arity(1, 1);
        const want = strArg(0).toLowerCase();
        for (let n: XNode | null = ctx.node; n; n = n.parent) {
          if (n.kind === 'element') {
            const attr = n.attributes.find((a) => a.qname === 'xml:lang');
            if (attr) {
              const have = attr.value.toLowerCase();
              return have === want || have.startsWith(`${want}-`);
            }
          }
        }
        return false;
      }
      case 'number':
        arity(0, 1);
        return args.length === 0 ? toNumber(stringValue(ctx.node)) : numArg(0);
      case 'sum': {
        arity(1, 1);
        let total = 0;
        for (const n of nodeSetArg(0)) {
          total += toNumber(stringValue(n));
        }
        return total;
      }
      case 'floor':
        arity(1, 1);
        return Math.floor(numArg(0));
      case 'ceiling':
        arity(1, 1);
        return Math.ceil(numArg(0));
      case 'round':
        arity(1, 1);
        return xpathRound(numArg(0));
      default:
        throw new XPathError('XPATH_UNKNOWN_FUNCTION', `Unknown function ${name}()`, pos);
    }
  }

  private lookupKey(keyName: string, lookupObj: XValue, pos: number): readonly XNode[] {
    const state = this.keyIndexState;
    if (!state) {
      throw new XPathError('XPATH_UNKNOWN_FUNCTION', 'Unknown function key()', pos);
    }
    const defs = state.definitionsByName.get(keyName);
    if (!defs) {
      throw new XPathError('XPATH_UNDEFINED_KEY', `Key "${keyName}" is not defined`, pos);
    }
    let buckets = state.builtByName.get(keyName);
    if (!buckets) {
      buckets = this.buildKeyBuckets(state, keyName, defs, pos);
    }
    if (isNodeSet(lookupObj)) {
      if (lookupObj.length === 0) {
        return [];
      }
      if (lookupObj.length === 1) {
        const first = lookupObj[0];
        return first ? (buckets.get(stringValue(first)) ?? []) : [];
      }
      const collected: XNode[] = [];
      const seenKeys = new Set<string>();
      for (const node of lookupObj) {
        this.tick();
        const keyVal = stringValue(node);
        if (seenKeys.has(keyVal)) {
          continue;
        }
        seenKeys.add(keyVal);
        const hit = buckets.get(keyVal);
        if (hit) {
          for (const match of hit) {
            collected.push(match);
          }
        }
      }
      return sortUnique(collected);
    }
    return buckets.get(toStringValue(lookupObj)) ?? [];
  }

  private buildKeyBuckets(
    state: KeyIndexState,
    keyName: string,
    defs: readonly CompiledKeyDefinition[],
    pos: number,
  ): ReadonlyMap<string, readonly XNode[]> {
    if (state.inProgress.has(keyName)) {
      throw new XPathError(
        'XPATH_SYNTAX',
        `Cyclic key() reference while building key "${keyName}"`,
        pos,
      );
    }
    const now = Date.now();
    if (
      (state.limits.deadline !== undefined && now > state.limits.deadline) ||
      (this.limits.deadline !== undefined && now > this.limits.deadline)
    ) {
      throw new XPathError('XPATH_LIMIT', 'Evaluation exceeded the time limit');
    }

    const maxNodes = Math.min(
      state.limits.maxNodes ?? DEFAULT_KEY_MAX_NODES,
      this.limits.maxNodes ?? DEFAULT_KEY_MAX_NODES,
    );
    const buildEvaluator = new Evaluator(
      state.root,
      state.namespaces,
      state.limits,
      EMPTY_VARIABLES,
      this.keyIndex,
      state,
      (n) => {
        this.tick(n);
      },
    );

    const tempBuckets = new Map<string, Set<XNode>>();
    let entriesAdded = 0;

    const addEntry = (keyValue: string, node: XNode): void => {
      let bucket = tempBuckets.get(keyValue);
      if (!bucket) {
        bucket = new Set();
        tempBuckets.set(keyValue, bucket);
      }
      if (!bucket.has(node)) {
        entriesAdded += 1;
        if (state.totalEntries + entriesAdded > maxNodes) {
          throw new XPathError('XPATH_LIMIT', 'Key index exceeded the node limit');
        }
        bucket.add(node);
      }
    };

    state.inProgress.add(keyName);
    try {
      for (const def of defs) {
        const matchedSet = new Set<XNode>();
        for (const branch of def.matchBranches) {
          const res = buildEvaluator.run(branch, state.root);
          if (isNodeSet(res)) {
            for (const n of res) {
              matchedSet.add(n);
              if (matchedSet.size > maxNodes) {
                throw new XPathError('XPATH_LIMIT', 'Key index exceeded the node limit');
              }
            }
          }
        }
        const matchedNodes =
          def.matchBranches.length > 1
            ? [...matchedSet].sort((a, b) => a.order - b.order)
            : [...matchedSet];

        for (const node of matchedNodes) {
          buildEvaluator.tick();
          const useVal = buildEvaluator.run(def.useExpr, node);
          if (isNodeSet(useVal)) {
            for (const uNode of useVal) {
              buildEvaluator.tick();
              addEntry(stringValue(uNode), node);
            }
          } else {
            addEntry(toStringValue(useVal), node);
          }
        }
      }
    } finally {
      state.inProgress.delete(keyName);
    }

    const finalBuckets = new Map<string, readonly XNode[]>();
    for (const [k, nodeSet] of tempBuckets) {
      const arr = [...nodeSet];
      if (arr.length > 1) {
        arr.sort((a, b) => a.order - b.order);
      }
      finalBuckets.set(k, arr);
    }

    state.totalEntries += entriesAdded;
    state.builtByName.set(keyName, finalBuckets);
    state.buildCounts.set(keyName, (state.buildCounts.get(keyName) ?? 0) + 1);
    return finalBuckets;
  }
}

function isReverseAxis(axis: Axis): boolean {
  return (
    axis === 'ancestor' ||
    axis === 'ancestor-or-self' ||
    axis === 'preceding' ||
    axis === 'preceding-sibling'
  );
}

export function isNodeSet(v: XValue): v is readonly XNode[] {
  return Array.isArray(v);
}

function sortUnique(nodes: XNode[]): XNode[] {
  if (nodes.length < 2) {
    return nodes;
  }
  const sorted = [...new Set(nodes)].sort((a, b) => a.order - b.order);
  return sorted;
}

function xpathRound(n: number): number {
  if (!Number.isFinite(n) || n === 0) {
    return n;
  }
  if (n >= -0.5 && n < 0) {
    return -0;
  }
  return Math.floor(n + 0.5);
}

export function toBoolean(v: XValue): boolean {
  if (typeof v === 'boolean') {
    return v;
  }
  if (typeof v === 'number') {
    return v !== 0 && !Number.isNaN(v);
  }
  if (typeof v === 'string') {
    return v.length > 0;
  }
  return v.length > 0;
}

export function toStringValue(v: XValue): string {
  if (typeof v === 'string') {
    return v;
  }
  if (typeof v === 'boolean') {
    return v ? 'true' : 'false';
  }
  if (typeof v === 'number') {
    return numberToString(v);
  }
  const first = v[0];
  return first ? stringValue(first) : '';
}

export function numberToString(n: number): string {
  if (Number.isNaN(n)) {
    return 'NaN';
  }
  if (n === Number.POSITIVE_INFINITY) {
    return 'Infinity';
  }
  if (n === Number.NEGATIVE_INFINITY) {
    return '-Infinity';
  }
  if (Object.is(n, -0) || n === 0) {
    return '0';
  }
  if (Number.isInteger(n) && Math.abs(n) < 1e21) {
    return n.toFixed(0);
  }
  const s = String(n);
  if (!/e/i.test(s)) {
    return s;
  }
  // Expand exponent notation to plain decimal as XPath 1.0 requires (no exponent).
  return n.toFixed(20).replace(/0+$/, '').replace(/\.$/, '');
}

export function toNumber(v: XValue): number {
  if (typeof v === 'number') {
    return v;
  }
  if (typeof v === 'boolean') {
    return v ? 1 : 0;
  }
  const s = typeof v === 'string' ? v : toStringValue(v);
  const t = s.replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, '');
  return /^-?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)$/.test(t) ? Number(t) : Number.NaN;
}

/**
 * Creates an opaque, lazily populated key index for `root` and `namespaces`.
 * Validates key names, `match` patterns, and `use` expressions eagerly, throwing `XPathError` on
 * invalid definitions; buckets for each key name are built once on first `key()` lookup and can be
 * shared across multiple `evaluateParsed` calls on the same document.
 */
export function createKeyIndex(
  root: XNode,
  namespaces: ReadonlyMap<string, string>,
  keys: readonly XPathKeyDefinition[],
  limits?: KeyIndexLimits,
): KeyIndex {
  const compiled = compileKeyDefinitions(keys);
  return createKeyIndexHandle(root, namespaces, compiled, limits);
}

function resolveKeyIndex(
  root: XNode,
  namespaces: ReadonlyMap<string, string>,
  limits: EvalLimits,
  keysOrIndex?: readonly XPathKeyDefinition[] | KeyIndex,
): { keyIndex: KeyIndex; state: KeyIndexState } | undefined {
  if (keysOrIndex === undefined) {
    return undefined;
  }
  if (Array.isArray(keysOrIndex)) {
    const index = createKeyIndex(root, namespaces, keysOrIndex, limits);
    const state = getKeyIndexState(index);
    if (!state) {
      throw new Error('Internal error: missing KeyIndex state');
    }
    return { keyIndex: index, state };
  }
  const index = keysOrIndex as KeyIndex;
  const state = getKeyIndexState(index);
  if (!state) {
    throw new XPathError('XPATH_SYNTAX', 'Invalid KeyIndex handle');
  }
  if (state.root !== root) {
    throw new XPathError('XPATH_TYPE', 'KeyIndex was created for a different XML document');
  }
  return { keyIndex: index, state };
}

/**
 * Evaluates an XPath 1.0 expression against `contextNode`. Throws `XPathError`.
 * Callers passing node-set variables in `variables` must ensure each array is already
 * deduplicated and sorted in document order. Passing `keys` (definitions array or a shared
 * `KeyIndex` from `createKeyIndex`) enables XSLT 1.0 `key(name, object)`. Passing `currentNode`
 * enables XSLT 1.0 `current()`, always returning that fixed outer node even inside predicates.
 */
export function evaluateParsed(
  source: string,
  root: XNode,
  contextNode: XNode,
  namespaces: ReadonlyMap<string, string>,
  limits: EvalLimits,
  variables?: ReadonlyMap<string, XValue>,
  keys?: readonly XPathKeyDefinition[] | KeyIndex,
  currentNode?: XNode,
): XValue {
  const ast = parseXPath(source);
  const resolved = resolveKeyIndex(root, namespaces, limits, keys);
  return new Evaluator(
    root,
    namespaces,
    limits,
    variables,
    resolved?.keyIndex,
    resolved?.state,
    undefined,
    currentNode,
  ).run(ast, contextNode);
}

/**
 * @internal Evaluates `source` and returns both the value and total evaluator operation count
 * (including any key index construction performed during evaluation).
 */
export function evaluateParsedWithStats(
  source: string,
  root: XNode,
  contextNode: XNode,
  namespaces: ReadonlyMap<string, string>,
  limits: EvalLimits,
  variables?: ReadonlyMap<string, XValue>,
  keys?: readonly XPathKeyDefinition[] | KeyIndex,
  currentNode?: XNode,
): { readonly value: XValue; readonly ops: number } {
  const ast = parseXPath(source);
  const resolved = resolveKeyIndex(root, namespaces, limits, keys);
  const evaluator = new Evaluator(
    root,
    namespaces,
    limits,
    variables,
    resolved?.keyIndex,
    resolved?.state,
    undefined,
    currentNode,
  );
  const value = evaluator.run(ast, contextNode);
  return { value, ops: evaluator.getOpsCount() };
}
