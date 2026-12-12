import type { XsdContent, XsdDecl, XsdIndex, XsdModelNode } from './xsdIndex';
import { sampleSimpleValue as sampleValue } from './xsdSample';

/**
 * An executable form of an XSD 1.0 content model, for trying out which child elements may come
 * next. The model of a declaration (base types by extension, group references, and substitution
 * groups resolved) is compiled into a small non-deterministic automaton over element names and
 * simulated state set by state set. Names are matched by local name like the rest of the index.
 *
 * Approximations are explicit (`approximations`): occurrence bounds above `MAX_COPIES` are treated
 * as unbounded, and `xs:all` groups with more than `MAX_ALL` members as "any order, any number".
 * Pure and DOM-free; never fetches anything.
 */

/** Where the content of an allowed child comes from, so a caller can descend into it. */
export type ChildTarget =
  | { readonly kind: 'decl'; readonly key: string }
  | {
      readonly kind: 'local';
      readonly name: string;
      readonly ownerKey: string;
      readonly content?: XsdContent;
      readonly typeKey?: string;
      readonly typeLabel?: string;
    };

export interface AllowedChild {
  /** Element name, or `*` for a wildcard (`xs:any`). */
  readonly name: string;
  readonly target?: ChildTarget;
  readonly wildcard?: { readonly namespace: string; readonly processContents: string };
}

export type Approximation = 'largeOccurs' | 'largeAll' | 'recursiveGroup' | 'stateLimit';

/** A set of automaton states (sorted ids), opaque to callers. */
export type ModelState = readonly number[];

export interface ContentAutomaton {
  readonly start: ModelState;
  /** False when the declaration has no element content at all (simple, empty, or untyped). */
  readonly hasModel: boolean;
  /** True when the content is untyped (`xs:anyType`): anything is allowed. */
  readonly anyContent: boolean;
  readonly mixed: boolean;
  /** Distinct element names that occur anywhere in the model. */
  readonly names: ReadonlySet<string>;
  /** Largest number of times a name can occur in total (`Infinity` for unbounded). */
  readonly maxTotal: ReadonlyMap<string, number>;
  readonly approximations: readonly Approximation[];
  /** The model as an expression, for display. */
  readonly modelText: string;
  step(state: ModelState, name: string): ModelState | undefined;
  allowed(state: ModelState): AllowedChild[];
  canEnd(state: ModelState): boolean;
}

export type SequenceReason = 'notInModel' | 'maxReached' | 'order' | 'incomplete';

export interface SequenceCheck {
  readonly ok: boolean;
  /** Index of the first name that is not allowed (or `names.length` when the sequence stops short). */
  readonly failAt?: number;
  readonly reason?: SequenceReason;
  /** What was allowed at the failing position. */
  readonly expected: readonly AllowedChild[];
}

const MAX_COPIES = 20;
const MAX_ALL = 8;
const MAX_STATES = 50_000;

interface Edge {
  readonly to: number;
  /** Element name, `*` for a wildcard, or undefined for an empty move. */
  readonly label?: string;
  readonly child?: AllowedChild;
}

class Nfa {
  readonly edges: Edge[][] = [];
  overflow = false;
  add(): number {
    if (this.edges.length >= MAX_STATES) {
      this.overflow = true;
      return 0;
    }
    this.edges.push([]);
    return this.edges.length - 1;
  }
  link(from: number, to: number, child?: AllowedChild): void {
    this.edges[from]?.push(child === undefined ? { to } : { to, label: child.name, child });
  }
}

function occursOf(node: XsdModelNode): { min: number; max: number } {
  const min = Number.parseInt(node.min, 10);
  const max = node.max === 'unbounded' ? Infinity : Number.parseInt(node.max, 10);
  return { min: Number.isFinite(min) ? min : 1, max: Number.isNaN(max) ? 1 : max };
}

/** The content behind a declaration, an element's named type, or a local element. */
export function contentOfTarget(
  index: XsdIndex,
  target: ChildTarget,
): { content?: XsdContent; owner?: XsdDecl; typeLabel?: string } {
  if (target.kind === 'decl') {
    const d = index.byKey.get(target.key);
    if (d === undefined) return {};
    if (d.content !== undefined) return { content: d.content, owner: d };
    if (d.typeKey !== undefined) {
      const t = index.byKey.get(d.typeKey);
      if (t?.content !== undefined) return { content: t.content, owner: t };
      return d.typeLabel !== undefined ? { typeLabel: d.typeLabel } : {};
    }
    if (d.substitutionGroup !== undefined) {
      const head = index.byKey.get(`element:${d.substitutionGroup.replace(/^.*:/, '')}`);
      if (head !== undefined && head !== d)
        return contentOfTarget(index, { kind: 'decl', key: head.key });
    }
    return d.typeLabel !== undefined ? { typeLabel: d.typeLabel } : {};
  }
  if (target.content !== undefined) return { content: target.content };
  if (target.typeKey !== undefined) {
    const t = index.byKey.get(target.typeKey);
    if (t?.content !== undefined) return { content: t.content, owner: t };
  }
  return target.typeLabel !== undefined ? { typeLabel: target.typeLabel } : {};
}

/** The effective model: base models by extension come first, as XSD 1.0 specifies. */
function effectiveModel(index: XsdIndex, content: XsdContent, depth = 0): XsdModelNode | undefined {
  const own = content.model;
  const base = content.base;
  if (base === undefined || base.simple || base.derivation !== 'extension' || depth > 32)
    return own;
  const baseDecl = base.key === undefined ? undefined : index.byKey.get(base.key);
  const baseModel =
    baseDecl?.content === undefined
      ? undefined
      : effectiveModel(index, baseDecl.content, depth + 1);
  if (baseModel === undefined) return own;
  if (own === undefined) return baseModel;
  return { kind: 'sequence', min: '1', max: '1', items: [baseModel, own] };
}

function renderModel(node: XsdModelNode | undefined): string {
  if (node === undefined) return '';
  const occ = (n: XsdModelNode): string => {
    if (n.min === '1' && n.max === '1') return '';
    if (n.min === '0' && n.max === '1') return '?';
    if (n.min === '0' && n.max === 'unbounded') return '*';
    if (n.min === '1' && n.max === 'unbounded') return '+';
    return `{${n.min},${n.max === 'unbounded' ? '*' : n.max}}`;
  };
  switch (node.kind) {
    case 'element':
      return `${node.name}${occ(node)}`;
    case 'group':
      return `‹${node.name}›${occ(node)}`;
    case 'any':
      return `any${occ(node)}`;
    default: {
      const sep = node.kind === 'sequence' ? ', ' : node.kind === 'choice' ? ' | ' : ' & ';
      const inner = node.items.map(renderModel).join(sep);
      return node.kind === 'all' ? `all(${inner})${occ(node)}` : `(${inner})${occ(node)}`;
    }
  }
}

/** Largest total number of occurrences of each element name that a model allows. */
function maxCounts(
  index: XsdIndex,
  node: XsdModelNode,
  groupStack: readonly string[],
): Map<string, number> {
  const { max } = occursOf(node);
  const out = new Map<string, number>();
  if (max === 0) return out;
  const scaled = (m: Map<string, number>): Map<string, number> => {
    for (const [k, v] of m) out.set(k, v * max);
    return out;
  };
  switch (node.kind) {
    case 'element': {
      const decl =
        node.ref && node.declKey !== undefined ? index.byKey.get(node.declKey) : undefined;
      const all = new Map<string, number>([[node.name, 1]]);
      const visit = (d: XsdDecl, seen: Set<string>): void => {
        if (seen.has(d.key)) return;
        seen.add(d.key);
        all.set(d.name, 1);
        for (const k of d.derived) {
          const m = index.byKey.get(k);
          if (m?.kind === 'element') visit(m, seen);
        }
      };
      if (decl !== undefined) visit(decl, new Set());
      return scaled(all);
    }
    case 'any':
      return out;
    case 'group': {
      if (node.key === undefined || groupStack.includes(node.key)) return out;
      const model = index.byKey.get(node.key)?.content?.model;
      return model === undefined ? out : scaled(maxCounts(index, model, [...groupStack, node.key]));
    }
    default: {
      const merged = new Map<string, number>();
      for (const item of node.items) {
        for (const [k, v] of maxCounts(index, item, groupStack)) {
          const prev = merged.get(k) ?? 0;
          merged.set(k, node.kind === 'choice' ? Math.max(prev, v) : prev + v);
        }
      }
      return scaled(merged);
    }
  }
}

/** Builds the automaton for a declaration key or a local element; see the module comment. */
export function buildContentAutomaton(index: XsdIndex, target: ChildTarget): ContentAutomaton {
  const { content, owner, typeLabel } = contentOfTarget(index, target);
  const nfa = new Nfa();
  const approximations = new Set<Approximation>();
  const names = new Set<string>();
  const maxTotal = new Map<string, number>();
  const ownerKey = target.kind === 'decl' ? (owner?.key ?? target.key) : target.ownerKey;

  const substitutes = (key: string, seen: Set<string>): XsdDecl[] => {
    const d = index.byKey.get(key);
    if (d === undefined || seen.has(key)) return [];
    seen.add(key);
    const out = d.abstract ? [] : [d];
    for (const k of d.derived) {
      const m = index.byKey.get(k);
      if (m?.kind === 'element') out.push(...substitutes(k, seen));
    }
    return out;
  };

  /** Adds the fragment for `node` between `from` and a new end state, returns the end state. */
  const build = (
    node: XsdModelNode,
    from: number,
    groupStack: readonly string[],
    owning: string,
  ): number => {
    const { min, max } = occursOf(node);
    if (max === 0) return from;
    let lo = min;
    let hi = max;
    if (lo > MAX_COPIES) {
      lo = MAX_COPIES;
      approximations.add('largeOccurs');
    }
    if (Number.isFinite(hi) && hi > MAX_COPIES) {
      hi = Infinity;
      approximations.add('largeOccurs');
    }
    const once = (start: number): number => buildOnce(node, start, groupStack, owning);
    let cur = from;
    for (let i = 0; i < lo; i++) cur = once(cur);
    if (hi === Infinity) {
      // Loop: zero or more further copies.
      const loopStart = nfa.add();
      nfa.link(cur, loopStart);
      const loopEnd = once(loopStart);
      nfa.link(loopEnd, loopStart);
      const end = nfa.add();
      nfa.link(loopStart, end);
      return end;
    }
    const end = nfa.add();
    for (let i = lo; i < hi; i++) {
      nfa.link(cur, end);
      cur = once(cur);
    }
    nfa.link(cur, end);
    return end;
  };

  const buildOnce = (
    node: XsdModelNode,
    from: number,
    groupStack: readonly string[],
    owning: string,
  ): number => {
    if (nfa.overflow) return from;
    switch (node.kind) {
      case 'element': {
        const end = nfa.add();
        if (node.ref && node.declKey !== undefined) {
          const subs = substitutes(node.declKey, new Set());
          for (const d of subs) {
            names.add(d.name);
            nfa.link(from, end, { name: d.name, target: { kind: 'decl', key: d.key } });
          }
          if (subs.length === 0) {
            // Unresolved or abstract head without members: keep the name so it shows.
            names.add(node.name);
            nfa.link(from, end, { name: node.name });
          }
        } else {
          names.add(node.name);
          nfa.link(from, end, {
            name: node.name,
            target: {
              kind: 'local',
              name: node.name,
              ownerKey: owning,
              ...(node.content !== undefined ? { content: node.content } : {}),
              ...(node.typeKey !== undefined ? { typeKey: node.typeKey } : {}),
              ...(node.typeLabel !== undefined ? { typeLabel: node.typeLabel } : {}),
            },
          });
        }
        return end;
      }
      case 'any': {
        const end = nfa.add();
        nfa.link(from, end, {
          name: '*',
          wildcard: { namespace: node.namespace, processContents: node.processContents },
        });
        return end;
      }
      case 'group': {
        if (node.key === undefined || groupStack.includes(node.key)) {
          if (node.key !== undefined) approximations.add('recursiveGroup');
          return from;
        }
        const g = index.byKey.get(node.key);
        const model = g?.content?.model;
        if (model === undefined) return from;
        return build(model, from, [...groupStack, node.key], node.key);
      }
      case 'sequence': {
        let cur = from;
        for (const item of node.items) cur = build(item, cur, groupStack, owning);
        return cur;
      }
      case 'choice': {
        const end = nfa.add();
        if (node.items.length === 0) {
          nfa.link(from, end);
          return end;
        }
        for (const item of node.items) {
          const s = nfa.add();
          nfa.link(from, s);
          nfa.link(build(item, s, groupStack, owning), end);
        }
        return end;
      }
      case 'all': {
        const items = node.items;
        if (items.length > MAX_ALL) {
          approximations.add('largeAll');
          const hub = nfa.add();
          nfa.link(from, hub);
          for (const item of items) {
            const s = nfa.add();
            nfa.link(hub, s);
            nfa.link(
              build({ ...item, min: '1', max: '1' } as XsdModelNode, s, groupStack, owning),
              hub,
            );
          }
          return hub;
        }
        // One state per subset of members already written; required members must all be there.
        const states = new Map<number, number>();
        const stateFor = (mask: number): number => {
          let s = states.get(mask);
          if (s === undefined) {
            s = nfa.add();
            states.set(mask, s);
          }
          return s;
        };
        nfa.link(from, stateFor(0));
        const end = nfa.add();
        const full = (1 << items.length) - 1;
        let required = 0;
        items.forEach((item, i) => {
          if (occursOf(item).min > 0) required |= 1 << i;
        });
        for (let mask = 0; mask <= full; mask++) {
          const s = stateFor(mask);
          if ((mask & required) === required) nfa.link(s, end);
          items.forEach((item, i) => {
            if ((mask & (1 << i)) !== 0) return;
            const after = buildOnce(item, s, groupStack, owning);
            nfa.link(after, stateFor(mask | (1 << i)));
          });
        }
        return end;
      }
    }
  };

  const model = content === undefined ? undefined : effectiveModel(index, content);
  const startState = nfa.add();
  const finalState = model === undefined ? startState : build(model, startState, [], ownerKey);
  if (nfa.overflow) approximations.add('stateLimit');

  const closure = (states: Iterable<number>): ModelState => {
    const seen = new Set<number>();
    const stack = [...states];
    while (stack.length > 0) {
      const s = stack.pop() ?? 0;
      if (seen.has(s)) continue;
      seen.add(s);
      for (const e of nfa.edges[s] ?? []) if (e.label === undefined) stack.push(e.to);
    }
    return [...seen].sort((a, b) => a - b);
  };

  const anyContent =
    content === undefined && (typeLabel === undefined || /(^|:)anyType$/.test(typeLabel));
  if (model !== undefined) {
    for (const [n, c] of maxCounts(index, model, [])) maxTotal.set(n, c);
  }

  return {
    start: closure([startState]),
    hasModel: model !== undefined,
    anyContent,
    mixed: content?.mixed ?? false,
    names,
    maxTotal,
    approximations: [...approximations],
    modelText: renderModel(model),
    step(state, name) {
      const next: number[] = [];
      for (const s of state) {
        for (const e of nfa.edges[s] ?? []) {
          if (e.label === name || (e.label === '*' && name !== '')) next.push(e.to);
        }
      }
      return next.length === 0 ? undefined : closure(next);
    },
    allowed(state) {
      const out = new Map<string, AllowedChild>();
      for (const s of state) {
        for (const e of nfa.edges[s] ?? []) {
          if (e.child === undefined) continue;
          const id =
            e.child.wildcard !== undefined
              ? `*${e.child.wildcard.namespace} ${e.child.wildcard.processContents}`
              : e.child.name;
          if (!out.has(id)) out.set(id, e.child);
        }
      }
      return [...out.values()].sort(
        (a, b) => Number(a.name === '*') - Number(b.name === '*') || a.name.localeCompare(b.name),
      );
    },
    canEnd(state) {
      return state.includes(finalState);
    },
  };
}

/** Runs a sequence of child element names through the automaton. */
export function checkSequence(auto: ContentAutomaton, names: readonly string[]): SequenceCheck {
  if (auto.anyContent) return { ok: true, expected: [] };
  let state: ModelState = auto.start;
  const counts = new Map<string, number>();
  for (let i = 0; i < names.length; i++) {
    const name = names[i] ?? '';
    const next = auto.step(state, name);
    if (next === undefined) {
      const used = counts.get(name) ?? 0;
      const hasWildcard = auto.allowed(state).some((a) => a.name === '*');
      const reason: SequenceReason =
        !auto.names.has(name) && !hasWildcard
          ? 'notInModel'
          : used >= (auto.maxTotal.get(name) ?? Infinity)
            ? 'maxReached'
            : 'order';
      return { ok: false, failAt: i, reason, expected: auto.allowed(state) };
    }
    counts.set(name, (counts.get(name) ?? 0) + 1);
    state = next;
  }
  if (!auto.canEnd(state)) {
    return { ok: false, failAt: names.length, reason: 'incomplete', expected: auto.allowed(state) };
  }
  return { ok: true, expected: auto.allowed(state) };
}

/** A child sequence composed by hand: an element and the children chosen for it. */
export interface ComposedElement {
  readonly name: string;
  readonly target?: ChildTarget;
  readonly children: readonly ComposedElement[];
}

function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

/**
 * Serializes a composed element tree as XML: required attributes and text values get placeholder
 * values (`sampleSimpleValue`), global elements are qualified with the target namespace like the sample
 * generator does. Structure follows the choices made; values are not checked.
 */
export function serializeComposed(index: XsdIndex, root: ComposedElement): string {
  const tns = index.targetNamespace;
  const qname = (name: string, global: boolean): string =>
    tns === '' || index.elementFormQualified || !global ? name : `tns:${name}`;
  const lines: string[] = [];
  const write = (node: ComposedElement, depth: number, isRoot: boolean): void => {
    const pad = '  '.repeat(depth);
    if (node.name === '*' || node.target === undefined) {
      lines.push(`${pad}<!-- ${node.name === '*' ? 'any element' : node.name} -->`);
      return;
    }
    const global = node.target.kind === 'decl';
    const { content, owner, typeLabel } = contentOfTarget(index, node.target);
    const decl = node.target.kind === 'decl' ? index.byKey.get(node.target.key) : undefined;
    const attrs = (decl?.attributes ?? owner?.attributes ?? content?.effective?.attributes ?? [])
      .filter((a) => a.required && !a.wildcard)
      .map(
        (a) =>
          ` ${a.name}="${escapeXml(a.fixedValue ?? a.defaultValue ?? sampleValue(a.typeLabel, a.baseType, a.facets))}"`,
      )
      .join('');
    const ns =
      isRoot && tns !== ''
        ? index.elementFormQualified
          ? ` xmlns="${escapeXml(tns)}"`
          : ` xmlns:tns="${escapeXml(tns)}"`
        : '';
    const name = qname(node.name, global);
    if (node.children.length > 0) {
      lines.push(`${pad}<${name}${ns}${attrs}>`);
      for (const c of node.children) write(c, depth + 1, false);
      lines.push(`${pad}</${name}>`);
      return;
    }
    let text = '';
    if (content === undefined && typeLabel !== undefined && !/(^|:)anyType$/.test(typeLabel)) {
      const typeKey =
        decl?.typeKey ?? (node.target.kind === 'local' ? node.target.typeKey : undefined);
      const st = typeKey === undefined ? undefined : index.byKey.get(typeKey);
      text =
        st?.simple !== undefined
          ? sampleValue(st.name, st.simple.base, st.simple.facets)
          : sampleValue(typeLabel, undefined, undefined);
    } else if (content?.base?.simple === true) {
      const st = content.base.key === undefined ? undefined : index.byKey.get(content.base.key);
      text =
        st?.simple !== undefined
          ? sampleValue(st.name, st.simple.base, st.simple.facets)
          : sampleValue(content.base.label, undefined, undefined);
    }
    lines.push(
      text === ''
        ? `${pad}<${name}${ns}${attrs}/>`
        : `${pad}<${name}${ns}${attrs}>${escapeXml(text)}</${name}>`,
    );
  };
  write(root, 0, true);
  return `${lines.join('\n')}\n`;
}
