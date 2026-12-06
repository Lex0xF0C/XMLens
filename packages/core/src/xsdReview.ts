import { checkWellFormedness } from './wellFormedness';
import { buildXmlTree, type XNode } from './xpath/xmlTree';
import type { XsdDecl, XsdIndex } from './xsdIndex';
import { editDistance } from './xsdObservations';
import { XSD_NS, attr, resolveQName, xsChildren } from './xsdSchemaDom';

/**
 * Deterministic review checks over the text of one XSD: (A) whether the first sentence of a
 * declaration's `xs:documentation` names the declaration it sits on, and (B) a few places where the
 * schema is semantically weak. Every result is an observation for a human reviewer, never a verdict,
 * and carries the two strings that were compared. Pure and DOM-free; nothing is fetched. Only the
 * main document is inspected (include/import targets are not), so line numbers always refer to it.
 */

export interface XsdReviewInput {
  readonly schema: XNode;
  readonly lineOf: (offset: number) => number;
  readonly targetNamespace: string;
}

export type XsdReviewPrepared =
  | { readonly ok: true; readonly input: XsdReviewInput }
  | { readonly ok: false; readonly reason: 'empty' | 'not-well-formed' | 'limit' | 'not-schema' };

export function prepareXsdReview(xsdText: string, maxNodes = 500_000): XsdReviewPrepared {
  if (xsdText.trim() === '') return { ok: false, reason: 'empty' };
  if (!checkWellFormedness(xsdText).wellFormed) return { ok: false, reason: 'not-well-formed' };
  const tree = buildXmlTree(xsdText, maxNodes);
  if (tree.truncated) return { ok: false, reason: 'limit' };
  const schema = tree.document.children.find((c) => c.kind === 'element');
  if (!schema || schema.namespaceURI !== XSD_NS || schema.localName !== 'schema') {
    return { ok: false, reason: 'not-schema' };
  }
  const lineStarts: number[] = [0];
  for (let i = xsdText.indexOf('\n'); i >= 0; i = xsdText.indexOf('\n', i + 1)) {
    lineStarts.push(i + 1);
  }
  const lineOf = (offset: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((lineStarts[mid] ?? 0) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  return {
    ok: true,
    input: { schema, lineOf, targetNamespace: attr(schema, 'targetNamespace') ?? '' },
  };
}

/** All elements below `root` in document order (iterative, so deep schemas are safe). */
function descendants(root: XNode): XNode[] {
  const out: XNode[] = [];
  const stack: XNode[] = [root];
  while (stack.length > 0) {
    const n = stack.pop() as XNode;
    if (n.kind === 'element') out.push(n);
    for (let i = n.children.length - 1; i >= 0; i -= 1) {
      const c = n.children[i];
      if (c !== undefined && c.kind === 'element') stack.push(c);
    }
  }
  return out;
}

const isXs = (n: XNode, ...locals: string[]): boolean =>
  n.namespaceURI === XSD_NS && (locals.length === 0 || locals.includes(n.localName));

// ---- 2-A: description subject versus @name -------------------------------------------------------

export type ReviewDeclKind =
  'element' | 'complexType' | 'simpleType' | 'group' | 'attributeGroup' | 'attribute';

const DECL_LOCALS: readonly ReviewDeclKind[] = [
  'element',
  'complexType',
  'simpleType',
  'group',
  'attributeGroup',
  'attribute',
];

/**
 * The opening phrases that introduce the described declaration's name, for example
 * "The element hcontainer ..." or "This attribute eId ...". The first capture group of each
 * pattern is the subject. Extend this list to recognise more house styles.
 */
export const DESCRIPTION_SUBJECT_PATTERNS: readonly RegExp[] = [
  /^(?:the|this|an?)\s+(?:element|attribute|complex\s?type|simple\s?type|type|attribute\s?group|group)\s+(?:named\s+)?["'`‘“]?([^\s,.;:()"'`’”]+(?::[^\s,.;:()"'`’”]+)?)/i,
];

/** Words that follow "The element" without being a name ("The element contains ..."). */
const NOT_A_NAME = new Set([
  'is',
  'are',
  'was',
  'has',
  'have',
  'can',
  'may',
  'must',
  'should',
  'will',
  'shall',
  'does',
  'contains',
  'defines',
  'describes',
  'represents',
  'specifies',
  'provides',
  'allows',
  'holds',
  'identifies',
  'indicates',
  'includes',
  'declares',
  'refers',
  'groups',
  'and',
  'or',
  'of',
  'for',
  'to',
  'in',
  'that',
  'which',
  'used',
  'describing',
  'containing',
  'defining',
]);

export type DescriptionMismatchKind =
  | 'case'
  | 'plural'
  | 'transposed'
  | 'dropped'
  | 'inserted'
  | 'substituted'
  | 'edit'
  | 'otherDeclaration'
  | 'unrelated';

export type ReviewConfidence = 'high' | 'medium' | 'low';

export interface DescriptionFinding {
  readonly declKind: ReviewDeclKind;
  /** The declaration's `@name`. */
  readonly name: string;
  /** The name the description starts with. */
  readonly subject: string;
  readonly mismatch: DescriptionMismatchKind;
  readonly confidence: ReviewConfidence;
  readonly distance: number;
  /** The start of the description, for context. */
  readonly excerpt: string;
  readonly line: number;
  readonly offset: number;
  /** Set when `subject` exactly equals the name of another declaration. */
  readonly otherDeclaration?: string;
}

/** Two declarations whose descriptions name each other. */
export interface DescriptionSwap {
  readonly a: DescriptionFinding;
  readonly b: DescriptionFinding;
}

export interface DescriptionReview {
  readonly findings: readonly DescriptionFinding[];
  readonly swaps: readonly DescriptionSwap[];
  /** Number of declarations that have a description in a recognised form. */
  readonly checked: number;
  readonly truncated: boolean;
}

const isPlural = (a: string, b: string): boolean => {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  const pl = (s: string, p: string): boolean =>
    p === `${s}s` || p === `${s}es` || (s.endsWith('y') && p === `${s.slice(0, -1)}ies`);
  return pl(x, y) || pl(y, x);
};

function classify(
  name: string,
  subject: string,
  distance: number,
): { mismatch: DescriptionMismatchKind; confidence: ReviewConfidence } | undefined {
  if (name.toLowerCase() === subject.toLowerCase()) return { mismatch: 'case', confidence: 'high' };
  if (isPlural(name, subject)) return { mismatch: 'plural', confidence: 'high' };
  const strong = name.length >= 5 ? 'high' : 'medium';
  if (subject.length === name.length - 1 && distance === 1) {
    return { mismatch: 'dropped', confidence: strong };
  }
  if (subject.length === name.length + 1 && distance === 1) {
    return { mismatch: 'inserted', confidence: strong };
  }
  if (subject.length === name.length) {
    if (distance === 1) return { mismatch: 'substituted', confidence: strong };
    for (let i = 0; i + 1 < name.length; i += 1) {
      if (
        name[i] !== subject[i] &&
        name[i] === subject[i + 1] &&
        name[i + 1] === subject[i] &&
        name.slice(i + 2) === subject.slice(i + 2) &&
        name.slice(0, i) === subject.slice(0, i)
      ) {
        return { mismatch: 'transposed', confidence: strong };
      }
    }
  }
  if (distance <= 3 && distance <= Math.ceil(name.length / 3)) {
    return { mismatch: 'edit', confidence: name.length >= 8 ? 'medium' : 'low' };
  }
  // A subject that is not close to the name is reported only when it looks like a name itself.
  if (/[A-Z0-9_-]/.test(subject) && !NOT_A_NAME.has(subject.toLowerCase())) {
    return { mismatch: 'unrelated', confidence: 'low' };
  }
  return undefined;
}

const localPart = (s: string): string => s.slice(s.indexOf(':') + 1);

export interface DescriptionReviewOptions {
  /** Upper bound on reported findings (default 500). */
  readonly maxFindings?: number;
}

export function reviewDescriptions(
  input: XsdReviewInput,
  options: DescriptionReviewOptions = {},
): DescriptionReview {
  const max = options.maxFindings ?? 500;
  const all = descendants(input.schema);
  const declaredNames = new Set<string>();
  const decls: { node: XNode; kind: ReviewDeclKind; name: string }[] = [];
  for (const n of all) {
    if (!isXs(n) || !DECL_LOCALS.includes(n.localName as ReviewDeclKind)) continue;
    const name = attr(n, 'name');
    if (name === undefined || name === '') continue;
    declaredNames.add(name);
    decls.push({ node: n, kind: n.localName as ReviewDeclKind, name });
  }

  const raw: DescriptionFinding[] = [];
  let checked = 0;
  for (const d of decls) {
    const ann = xsChildren(d.node, 'annotation')[0];
    if (ann === undefined) continue;
    for (const doc of xsChildren(ann, 'documentation')) {
      const text = doc.children
        .filter((c) => c.kind === 'text')
        .map((c) => c.value)
        .join('')
        .replace(/\s+/g, ' ')
        .trim();
      let subject: string | undefined;
      for (const p of DESCRIPTION_SUBJECT_PATTERNS) {
        subject = p.exec(text)?.[1];
        if (subject !== undefined) break;
      }
      if (subject === undefined) continue;
      subject = localPart(subject);
      if (subject === '') continue;
      checked += 1;
      if (subject === d.name) continue;
      const distance = editDistance(d.name, subject, 4);
      const other = declaredNames.has(subject) ? subject : undefined;
      const cls: { mismatch: DescriptionMismatchKind; confidence: ReviewConfidence } | undefined =
        other !== undefined && !(d.name.toLowerCase() === subject.toLowerCase())
          ? { mismatch: 'otherDeclaration', confidence: 'high' }
          : classify(d.name, subject, distance);
      if (cls === undefined) continue;
      raw.push({
        declKind: d.kind,
        name: d.name,
        subject,
        mismatch: cls.mismatch,
        confidence: cls.confidence,
        distance,
        excerpt: text.length > 100 ? `${text.slice(0, 100)}…` : text,
        line: input.lineOf(doc.startOffset),
        offset: doc.startOffset,
        ...(other !== undefined ? { otherDeclaration: other } : {}),
      });
    }
  }

  // Pair A -> B with B -> A so a swap is reported once, not twice.
  const used = new Set<number>();
  const swaps: DescriptionSwap[] = [];
  raw.forEach((a, i) => {
    if (used.has(i) || a.name === a.subject) return;
    const j = raw.findIndex(
      (b, k) => k > i && !used.has(k) && b.name === a.subject && b.subject === a.name,
    );
    if (j < 0) return;
    used.add(i);
    used.add(j);
    swaps.push({ a, b: raw[j] as DescriptionFinding });
  });
  const rest = raw.filter((_, i) => !used.has(i));
  const rank = { high: 0, medium: 1, low: 2 } as const;
  rest.sort((x, y) => rank[x.confidence] - rank[y.confidence] || x.line - y.line);
  return {
    findings: rest.slice(0, max),
    swaps: swaps.slice(0, max),
    checked,
    truncated: rest.length > max || swaps.length > max,
  };
}

// ---- 2-B: semantic weak points ------------------------------------------------------------------

export type WeaknessCheckId = 'anyUriRef' | 'noKeyref' | 'fixedVersion' | 'unboundedChoice';

export const WEAKNESS_CHECKS: readonly WeaknessCheckId[] = [
  'anyUriRef',
  'noKeyref',
  'fixedVersion',
  'unboundedChoice',
];

export interface WeakSpot {
  readonly name: string;
  /** What was compared or counted, as two short strings. */
  readonly evidence: readonly [string, string];
  readonly line: number;
  readonly offset: number;
}

export interface UnboundedChoiceSpot extends WeakSpot {
  /** The global declaration (complexType, group, element) that holds the choice. */
  readonly container: string;
}

export interface KeyCounts {
  readonly key: number;
  readonly keyref: number;
  readonly unique: number;
}

export interface WeaknessReview {
  readonly anyUriRef?: readonly WeakSpot[];
  readonly keyCounts: KeyCounts;
  /** Set when there is no `xs:keyref` although attributes look like references. */
  readonly noKeyref?: { readonly referenceAttributes: readonly WeakSpot[] };
  readonly fixedVersion?: {
    /** Last segment of the target namespace when it is a version number, else empty. */
    readonly namespaceVersion: string;
    readonly spots: readonly WeakSpot[];
  };
  readonly unboundedChoice?: readonly UnboundedChoiceSpot[];
  readonly truncated: boolean;
}

export interface WeaknessOptions {
  /** Checks to run (default: all). */
  readonly enabled?: readonly WeaknessCheckId[];
  /** Upper bound on spots per check (default 300). */
  readonly maxSpots?: number;
}

const REF_NAME = /(Ref|URI|Uri)$/;
const FACET_LOCALS = [
  'enumeration',
  'pattern',
  'length',
  'minLength',
  'maxLength',
  'minInclusive',
  'maxInclusive',
  'minExclusive',
  'maxExclusive',
  'totalDigits',
  'fractionDigits',
  'whiteSpace',
];

const isBuiltinAnyUri = (n: XNode, raw: string): boolean => {
  const q = resolveQName(n, raw);
  return q.ns === XSD_NS && q.local === 'anyURI';
};

/** `3.0` from `http://example.org/ns/akn/3.0` (also `/v3`, trailing slash or `#` ignored). */
export function namespaceVersion(ns: string): string {
  const seg =
    ns
      .replace(/[#/]+$/, '')
      .split('/')
      .pop() ?? '';
  const m = /^v?(\d+(?:\.\d+)*)$/i.exec(seg);
  return m?.[1] ?? '';
}

const versionParts = (v: string): number[] => {
  const p = v.split('.').map((x) => Number.parseInt(x, 10));
  while (p.length > 1 && p[p.length - 1] === 0) p.pop();
  return p;
};

export const sameVersion = (a: string, b: string): boolean => {
  const x = versionParts(a);
  const y = versionParts(b);
  return x.length === y.length && x.every((v, i) => v === y[i]);
};

export function reviewWeaknesses(
  input: XsdReviewInput,
  options: WeaknessOptions = {},
): WeaknessReview {
  const enabled = new Set<WeaknessCheckId>(options.enabled ?? WEAKNESS_CHECKS);
  const max = options.maxSpots ?? 300;
  let truncated = false;
  const cap = <T>(list: T[]): T[] => {
    if (list.length > max) truncated = true;
    return list.slice(0, max);
  };
  const all = descendants(input.schema);
  const at = (n: XNode): { line: number; offset: number } => ({
    line: input.lineOf(n.startOffset),
    offset: n.startOffset,
  });

  // 1. Named simple types ending in Ref/URI that restrict anyURI without any facet.
  const flaggedTypes = new Set<string>();
  const anyUri: WeakSpot[] = [];
  for (const n of xsChildren(input.schema, 'simpleType')) {
    const name = attr(n, 'name');
    if (name === undefined || !REF_NAME.test(name)) continue;
    const restriction = xsChildren(n, 'restriction')[0];
    const base = restriction === undefined ? undefined : attr(restriction, 'base');
    if (restriction === undefined || base === undefined || !isBuiltinAnyUri(restriction, base)) {
      continue;
    }
    const constrained = restriction.children.some(
      (c) => c.kind === 'element' && isXs(c, ...FACET_LOCALS),
    );
    if (constrained) continue;
    flaggedTypes.add(name);
    anyUri.push({ name, evidence: [name, `restriction base="${base}", no facets`], ...at(n) });
  }

  // 2. Identity constraints and attributes that look like references.
  const keyCounts: KeyCounts = {
    key: all.filter((n) => isXs(n, 'key')).length,
    keyref: all.filter((n) => isXs(n, 'keyref')).length,
    unique: all.filter((n) => isXs(n, 'unique')).length,
  };
  const refAttrs: WeakSpot[] = [];
  if (enabled.has('noKeyref') && keyCounts.keyref === 0) {
    for (const n of all) {
      if (!isXs(n, 'attribute')) continue;
      const name = attr(n, 'name');
      const type = attr(n, 'type');
      if (name === undefined || type === undefined) continue;
      const local = type.slice(type.indexOf(':') + 1);
      if (flaggedTypes.has(local) || REF_NAME.test(local) || isBuiltinAnyUri(n, type)) {
        refAttrs.push({ name, evidence: [`@${name}`, `type="${type}"`], ...at(n) });
      }
    }
  }

  // 3. fixed values that are version numbers different from the namespace's version.
  const nsVersion = namespaceVersion(input.targetNamespace);
  const fixed: WeakSpot[] = [];
  if (enabled.has('fixedVersion') && nsVersion !== '') {
    for (const n of all) {
      if (!isXs(n, 'attribute', 'element')) continue;
      const value = attr(n, 'fixed');
      const name = attr(n, 'name');
      if (value === undefined || name === undefined) continue;
      const v = /^v?(\d+(?:\.\d+)*)$/i.exec(value.trim())?.[1];
      if (v === undefined) continue;
      if (!/version/i.test(name) && !v.includes('.')) continue;
      if (!sameVersion(v, nsVersion)) {
        fixed.push({
          name,
          evidence: [`fixed="${value}"`, `targetNamespace …/${nsVersion}`],
          ...at(n),
        });
      }
    }
  }

  // 4. maxOccurs="unbounded" choices that contain particles allowed only once.
  const choices: UnboundedChoiceSpot[] = [];
  if (enabled.has('unboundedChoice')) {
    for (const n of all) {
      if (!isXs(n, 'choice') || attr(n, 'maxOccurs') !== 'unbounded') continue;
      let container = '';
      for (let p: XNode | null = n.parent; p !== null; p = p.parent) {
        if (p.kind === 'element' && isXs(p, ...DECL_LOCALS)) {
          const nm = attr(p, 'name');
          if (nm !== undefined) {
            container = `${p.localName} ${nm}`;
            break;
          }
        }
      }
      for (const c of xsChildren(n, 'element')) {
        const maxOccurs = attr(c, 'maxOccurs');
        if (maxOccurs !== undefined && maxOccurs !== '1') continue;
        const name = attr(c, 'name') ?? attr(c, 'ref') ?? '';
        choices.push({
          name,
          container,
          evidence: [`maxOccurs="${maxOccurs ?? '1'}" (default)`, 'choice maxOccurs="unbounded"'],
          ...at(c),
        });
      }
    }
  }

  return {
    keyCounts,
    ...(enabled.has('anyUriRef') ? { anyUriRef: cap(anyUri) } : {}),
    ...(enabled.has('noKeyref') && keyCounts.keyref === 0 && refAttrs.length > 0
      ? { noKeyref: { referenceAttributes: cap(refAttrs) } }
      : {}),
    ...(enabled.has('fixedVersion')
      ? { fixedVersion: { namespaceVersion: nsVersion, spots: cap(fixed) } }
      : {}),
    ...(enabled.has('unboundedChoice') ? { unboundedChoice: cap(choices) } : {}),
    truncated,
  };
}

// ---- 2-C: attribute mentions, required/optional claims, structured names -------------------------

/** Local names of annotation child elements that state the declaration's name, e.g. `<name>`. */
export const STRUCTURED_NAME_ELEMENTS: readonly string[] = ['name'];

export type AnnotationCheckKind = 'missingAttribute' | 'requirementMismatch' | 'structuredName';

export interface AnnotationFinding {
  readonly check: AnnotationCheckKind;
  readonly declKind: ReviewDeclKind;
  readonly name: string;
  /** The two strings that were compared. */
  readonly evidence: readonly [string, string];
  readonly confidence: ReviewConfidence;
  /** Difference class for `structuredName`, or `otherDeclaration` style hints; absent otherwise. */
  readonly mismatch?: DescriptionMismatchKind;
  readonly line: number;
  readonly offset: number;
}

export interface AnnotationReview {
  readonly findings: readonly AnnotationFinding[];
  /** Declarations whose description was searched for `@name` mentions. */
  readonly checkedMentions: number;
  /** Structured name elements that were compared. */
  readonly checkedStructured: number;
  readonly truncated: boolean;
}

const MENTION = /(?<![\w.@])@([A-Za-z_][\w-]*)/g;
const REQUIRED_WORDS = /\b(not\s+(?:required|mandatory)|optional|required|mandatory)\b/gi;
const MENTION_KINDS: readonly string[] = ['element', 'complexType', 'attributeGroup'];

function textOf(n: XNode): string {
  let out = '';
  const stack: XNode[] = [n];
  while (stack.length > 0) {
    const c = stack.pop() as XNode;
    if (c.kind === 'text') out = c.value + out;
    for (let i = 0; i < c.children.length; i += 1) stack.push(c.children[i] as XNode);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function mentionFindings(index: XsdIndex, decl: XsdDecl, out: AnnotationFinding[]): boolean {
  const doc = decl.documentation;
  if (doc === undefined || !MENTION_KINDS.includes(decl.kind)) return false;
  const attrs = decl.attributes;
  if (attrs.some((a) => a.wildcard)) return false;
  const text = doc.replace(/\s+/g, ' ').trim();
  if (!text.includes('@')) return false;
  const line = decl.line ?? 1;
  const offset = decl.offset ?? 0;
  const byName = new Map(attrs.filter((a) => !a.wildcard).map((a) => [a.name, a] as const));
  const seen = new Set<string>();
  for (const sentence of text.split(/(?<=[.!?;])\s+/)) {
    const mentions = [...new Set([...sentence.matchAll(MENTION)].map((m) => m[1] as string))];
    for (const m of mentions) {
      if (byName.has(m) || seen.has(m)) continue;
      seen.add(m);
      let best: string | undefined;
      let bestD = 3;
      for (const n of byName.keys()) {
        const d = editDistance(n, m, 2);
        if (d < bestD) {
          bestD = d;
          best = n;
        }
      }
      const known = index.attributeNames.has(m);
      out.push({
        check: 'missingAttribute',
        declKind: decl.kind as ReviewDeclKind,
        name: decl.name,
        evidence: [
          `@${m}`,
          byName.size === 0 ? '(no attributes)' : [...byName.keys()].map((n) => `@${n}`).join(', '),
        ],
        confidence: best !== undefined ? 'high' : known ? 'medium' : 'low',
        ...(best !== undefined ? { mismatch: classify(best, m, bestD)?.mismatch ?? 'edit' } : {}),
        line,
        offset,
      });
    }
    if (mentions.length === 1 && byName.has(mentions[0] as string)) {
      const use = byName.get(mentions[0] as string);
      const claims = new Set(
        [...sentence.matchAll(REQUIRED_WORDS)].map((w) =>
          /^(required|mandatory)$/i.test(w[1] as string) ? 'required' : 'optional',
        ),
      );
      if (use !== undefined && claims.size === 1) {
        const claim = [...claims][0] as string;
        const actual = use.required ? 'required' : 'optional';
        if (claim !== actual) {
          out.push({
            check: 'requirementMismatch',
            declKind: decl.kind as ReviewDeclKind,
            name: decl.name,
            evidence: [`@${use.name}: "${claim}"`, `use="${actual}"`],
            confidence: 'medium',
            line,
            offset,
          });
        }
      }
    }
  }
  return true;
}

/**
 * Checks beyond the opening sentence: (1) `@x` mentioned in a global declaration's description that
 * the declaration (including inherited and grouped attributes) does not have; (2) a sentence about
 * a single attribute that says required/optional against the attribute's `use`; (3) structured
 * annotations (`<name>` in documentation/appinfo) whose text differs from the declaration's
 * `@name`. Observations only; global declarations of the main document are checked for (1) and (2).
 */
export function reviewAnnotations(
  input: XsdReviewInput,
  index: XsdIndex,
  options: DescriptionReviewOptions = {},
): AnnotationReview {
  const max = options.maxFindings ?? 500;
  const raw: AnnotationFinding[] = [];
  let checkedMentions = 0;
  for (const d of index.decls) {
    if (d.inMain && mentionFindings(index, d, raw)) checkedMentions += 1;
  }
  let checkedStructured = 0;
  for (const n of descendants(input.schema)) {
    if (!isXs(n) || !DECL_LOCALS.includes(n.localName as ReviewDeclKind)) continue;
    const name = attr(n, 'name');
    if (name === undefined || name === '') continue;
    const ann = xsChildren(n, 'annotation')[0];
    if (ann === undefined) continue;
    for (const holder of ann.children) {
      if (holder.kind !== 'element' || !isXs(holder, 'documentation', 'appinfo')) continue;
      for (const c of holder.children) {
        if (c.kind !== 'element' || !STRUCTURED_NAME_ELEMENTS.includes(c.localName)) continue;
        const stated = localPart(textOf(c));
        if (stated === '') continue;
        checkedStructured += 1;
        if (stated === name) continue;
        const distance = editDistance(name, stated, 4);
        const cls = classify(name, stated, distance);
        raw.push({
          check: 'structuredName',
          declKind: n.localName as ReviewDeclKind,
          name,
          evidence: [name, `<${c.localName}>${stated}</${c.localName}>`],
          confidence: cls?.confidence ?? 'medium',
          mismatch: cls?.mismatch ?? 'unrelated',
          line: input.lineOf(c.startOffset),
          offset: c.startOffset,
        });
      }
    }
  }
  const rank = { high: 0, medium: 1, low: 2 } as const;
  raw.sort((x, y) => rank[x.confidence] - rank[y.confidence] || x.line - y.line);
  return {
    findings: raw.slice(0, max),
    checkedMentions,
    checkedStructured,
    truncated: raw.length > max,
  };
}
