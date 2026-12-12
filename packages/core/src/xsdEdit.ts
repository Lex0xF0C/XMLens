import { checkWellFormedness } from './wellFormedness';
import type { XsdDeclKind } from './xsdIndex';
import { XSD_NS } from './xsdSchemaDom';
import { buildXmlTree, type XNode } from './xpath/xmlTree';

/**
 * What-if edits on the source text of an XSD (ADR-0026): a small set of operations that rewrite
 * only the characters they must (attribute values, tag names, one cut-and-paste), so comments,
 * formatting, and everything else stay as written. Each operation parses the current text, finds
 * its target by declaration name or by the start offset of a particle, and returns the new text or
 * a reason. Only the given document is edited; references in included or imported documents are
 * not followed. Pure and DOM-free; the caller keeps the original and an undo history.
 */

export interface TextEdit {
  readonly from: number;
  readonly to: number;
  readonly insert: string;
}

export type EditFailure =
  | 'not-well-formed'
  | 'not-schema'
  | 'not-found'
  | 'invalid-name'
  | 'name-taken'
  | 'invalid-occurs'
  | 'not-compositor'
  | 'no-anonymous-type'
  | 'no-namespace-prefix';

export type EditResult =
  | { readonly ok: true; readonly text: string; readonly edits: readonly TextEdit[] }
  | { readonly ok: false; readonly reason: EditFailure };

/** A particle of a global declaration that an operation can target. */
export interface EditableParticle {
  /** Start offset of the particle's start tag: the identifier for operations. */
  readonly offset: number;
  readonly kind: 'element' | 'group' | 'any' | 'sequence' | 'choice' | 'all';
  /** Name or `ref` for elements and groups. */
  readonly name?: string;
  readonly ref: boolean;
  readonly min: string;
  readonly max: string;
  readonly depth: number;
  /** True for a local element whose type is declared inline (can be extracted). */
  readonly anonymousType: boolean;
  readonly line: number;
}

const NCNAME = /^[A-Za-z_][\w.-]*$/u;

const xsKids = (n: XNode): XNode[] =>
  n.children.filter((c) => c.kind === 'element' && c.namespaceURI === XSD_NS);

const attrNode = (n: XNode, name: string): XNode | undefined =>
  n.attributes.find((a) => a.qname === name);

function parseSchema(text: string): { root: XNode } | EditFailure {
  if (!checkWellFormedness(text).wellFormed) return 'not-well-formed';
  const tree = buildXmlTree(text, 1_000_000);
  const root = tree.document.children.find((c) => c.kind === 'element');
  if (root === undefined || root.namespaceURI !== XSD_NS || root.localName !== 'schema') {
    return 'not-schema';
  }
  return { root };
}

function apply(text: string, edits: TextEdit[]): EditResult {
  // Later edits first; at one position, the later edit first so the earlier one ends up in front.
  const sorted = edits
    .map((e, i) => ({ e, i }))
    .sort((a, b) => b.e.from - a.e.from || b.i - a.i)
    .map((x) => x.e);
  let out = text;
  for (const e of sorted) out = out.slice(0, e.from) + e.insert + out.slice(e.to);
  return { ok: true, text: out, edits: sorted.reverse() };
}

/** The range of an attribute's value (inside the quotes). */
function valueRange(text: string, a: XNode): { from: number; to: number } {
  const q = firstQuote(text.slice(a.startOffset, a.endOffset));
  return { from: a.startOffset + q + 1, to: a.endOffset - 1 };
}

function firstQuote(span: string): number {
  const d = span.indexOf('"');
  const s = span.indexOf("'");
  if (d === -1) return s;
  if (s === -1) return d;
  return Math.min(d, s);
}

function lineOf(text: string, offset: number): number {
  let line = 1;
  for (let i = 0; i < offset && i < text.length; i++) if (text.charCodeAt(i) === 10) line += 1;
  return line;
}

function walk(n: XNode, visit: (n: XNode) => void): void {
  visit(n);
  for (const c of n.children) if (c.kind === 'element') walk(c, visit);
}

/** True when the QName `value` (on node `n`) names `local` in the schema's target namespace. */
function namesTarget(n: XNode, value: string, local: string, tns: string): boolean {
  const i = value.indexOf(':');
  const prefix = i < 0 ? '' : value.slice(0, i);
  const name = i < 0 ? value : value.slice(i + 1);
  if (name !== local) return false;
  const ns = n.namespaces.get(prefix) ?? '';
  return ns === tns;
}

/** Which attribute of which XSD element refers to a declaration of `kind`. */
const REFERENCE_ATTRS: Readonly<Record<XsdDeclKind, readonly (readonly [string, string])[]>> = {
  element: [
    ['element', 'ref'],
    ['element', 'substitutionGroup'],
  ],
  complexType: [
    ['element', 'type'],
    ['extension', 'base'],
    ['restriction', 'base'],
  ],
  simpleType: [
    ['element', 'type'],
    ['attribute', 'type'],
    ['extension', 'base'],
    ['restriction', 'base'],
    ['list', 'itemType'],
    ['union', 'memberTypes'],
  ],
  group: [['group', 'ref']],
  attributeGroup: [['attributeGroup', 'ref']],
  attribute: [['attribute', 'ref']],
};

/** Renames a global declaration and every reference to it in this document. */
export function renameDeclaration(
  text: string,
  kind: XsdDeclKind,
  oldName: string,
  newName: string,
): EditResult {
  if (!NCNAME.test(newName)) return { ok: false, reason: 'invalid-name' };
  const parsed = parseSchema(text);
  if (typeof parsed === 'string') return { ok: false, reason: parsed };
  const { root } = parsed;
  const tns = attrNode(root, 'targetNamespace')?.value ?? '';
  const globals = xsKids(root).filter((c) => c.localName === kind);
  const decl = globals.find((c) => attrNode(c, 'name')?.value === oldName);
  if (decl === undefined) return { ok: false, reason: 'not-found' };
  // Types share one symbol space; the other kinds have their own.
  const space =
    kind === 'complexType' || kind === 'simpleType' ? ['complexType', 'simpleType'] : [kind];
  if (
    newName !== oldName &&
    xsKids(root).some((c) => space.includes(c.localName) && attrNode(c, 'name')?.value === newName)
  ) {
    return { ok: false, reason: 'name-taken' };
  }
  const nameAttr = attrNode(decl, 'name');
  if (nameAttr === undefined) return { ok: false, reason: 'not-found' };
  const edits: TextEdit[] = [{ ...valueRange(text, nameAttr), insert: newName }];
  const pairs = REFERENCE_ATTRS[kind];
  walk(root, (n) => {
    if (n.namespaceURI !== XSD_NS) return;
    for (const [el, at] of pairs) {
      if (n.localName !== el) continue;
      const a = attrNode(n, at);
      if (a === undefined) continue;
      const range = valueRange(text, a);
      if (at === 'memberTypes') {
        const tokens = a.value.split(/(\s+)/);
        let changed = false;
        const next = tokens.map((tok) => {
          if (tok.trim() === '' || !namesTarget(n, tok, oldName, tns)) return tok;
          changed = true;
          return tok.includes(':') ? `${tok.slice(0, tok.indexOf(':'))}:${newName}` : newName;
        });
        if (changed) edits.push({ ...range, insert: next.join('') });
        continue;
      }
      if (!namesTarget(n, a.value, oldName, tns)) continue;
      const prefix = a.value.includes(':') ? a.value.slice(0, a.value.indexOf(':') + 1) : '';
      edits.push({ ...range, insert: `${prefix}${newName}` });
    }
  });
  return apply(text, edits);
}

/** Lists the particles of a global declaration (its own content only), in document order. */
export function listEditableParticles(
  text: string,
  kind: XsdDeclKind,
  name: string,
): EditableParticle[] | EditFailure {
  const parsed = parseSchema(text);
  if (typeof parsed === 'string') return parsed;
  const decl = xsKids(parsed.root).find(
    (c) => c.localName === kind && attrNode(c, 'name')?.value === name,
  );
  if (decl === undefined) return 'not-found';
  const out: EditableParticle[] = [];
  const visit = (n: XNode, depth: number): void => {
    for (const c of xsKids(n)) {
      const k = c.localName;
      if (
        k === 'element' ||
        k === 'group' ||
        k === 'any' ||
        k === 'sequence' ||
        k === 'choice' ||
        k === 'all'
      ) {
        const ref = attrNode(c, 'ref')?.value;
        const anonymous =
          k === 'element' &&
          xsKids(c).some((x) => x.localName === 'complexType' || x.localName === 'simpleType');
        out.push({
          offset: c.startOffset,
          kind: k,
          ...(ref !== undefined || attrNode(c, 'name') !== undefined
            ? { name: ref ?? attrNode(c, 'name')?.value ?? '' }
            : {}),
          ref: ref !== undefined,
          min: attrNode(c, 'minOccurs')?.value ?? '1',
          max: attrNode(c, 'maxOccurs')?.value ?? '1',
          depth,
          anonymousType: anonymous,
          line: 0,
        });
        // Compositors recurse; local elements keep their own content to themselves.
        if (k === 'sequence' || k === 'choice' || k === 'all') visit(c, depth + 1);
      } else if (
        k === 'complexType' ||
        k === 'complexContent' ||
        k === 'extension' ||
        k === 'restriction'
      ) {
        visit(c, depth);
      }
    }
  };
  visit(decl, 0);
  return out.map((p) => ({ ...p, line: lineOf(text, p.offset) }));
}

function findByOffset(root: XNode, offset: number): XNode | undefined {
  let found: XNode | undefined;
  walk(root, (n) => {
    if (found === undefined && n.startOffset === offset && n.namespaceURI === XSD_NS) found = n;
  });
  return found;
}

/** Inserts, changes, or removes an attribute in a start tag. */
function setAttr(
  text: string,
  n: XNode,
  name: string,
  value: string | undefined,
): TextEdit | undefined {
  const a = attrNode(n, name);
  if (a !== undefined) {
    if (value === undefined) {
      // Remove the attribute and the whitespace before it.
      let from = a.startOffset;
      while (from > 0 && /\s/.test(text[from - 1] ?? '')) from -= 1;
      return { from, to: a.endOffset, insert: '' };
    }
    return { ...valueRange(text, a), insert: value };
  }
  if (value === undefined) return undefined;
  const at = n.startOffset + 1 + n.qname.length;
  return { from: at, to: at, insert: ` ${name}="${value}"` };
}

/** Sets `minOccurs`/`maxOccurs` of a particle (attributes equal to the default 1 are removed). */
export function setOccurs(text: string, offset: number, min: string, max: string): EditResult {
  const minN = Number(min);
  const maxN = max === 'unbounded' ? Infinity : Number(max);
  if (!/^\d+$/.test(min) || !(max === 'unbounded' || /^\d+$/.test(max)) || minN > maxN) {
    return { ok: false, reason: 'invalid-occurs' };
  }
  const parsed = parseSchema(text);
  if (typeof parsed === 'string') return { ok: false, reason: parsed };
  const n = findByOffset(parsed.root, offset);
  if (n === undefined) return { ok: false, reason: 'not-found' };
  const edits = [
    setAttr(text, n, 'minOccurs', min === '1' ? undefined : min),
    setAttr(text, n, 'maxOccurs', max === '1' ? undefined : max),
  ].filter((e): e is TextEdit => e !== undefined);
  return apply(text, edits);
}

/** Turns an `xs:sequence` into an `xs:choice` or the other way round. */
export function toggleCompositor(text: string, offset: number): EditResult {
  const parsed = parseSchema(text);
  if (typeof parsed === 'string') return { ok: false, reason: parsed };
  const n = findByOffset(parsed.root, offset);
  if (n === undefined) return { ok: false, reason: 'not-found' };
  if (n.localName !== 'sequence' && n.localName !== 'choice') {
    return { ok: false, reason: 'not-compositor' };
  }
  const prefix = n.qname.includes(':') ? n.qname.slice(0, n.qname.indexOf(':') + 1) : '';
  const nextQ = `${prefix}${n.localName === 'sequence' ? 'choice' : 'sequence'}`;
  const edits: TextEdit[] = [
    { from: n.startOffset + 1, to: n.startOffset + 1 + n.qname.length, insert: nextQ },
  ];
  const close = `</${n.qname}>`;
  if (text.slice(n.endOffset - close.length, n.endOffset) === close) {
    edits.push({ from: n.endOffset - close.length + 2, to: n.endOffset - 1, insert: nextQ });
  }
  return apply(text, edits);
}

function indentAt(text: string, offset: number): string {
  let i = offset;
  while (i > 0 && text[i - 1] !== '\n') i -= 1;
  const m = /^[ \t]*/.exec(text.slice(i, offset));
  return m?.[0] ?? '';
}

/** Moves the inline type of a local element to a new named global type and refers to it. */
export function extractType(text: string, offset: number, typeName: string): EditResult {
  if (!NCNAME.test(typeName)) return { ok: false, reason: 'invalid-name' };
  const parsed = parseSchema(text);
  if (typeof parsed === 'string') return { ok: false, reason: parsed };
  const { root } = parsed;
  const n = findByOffset(root, offset);
  if (n === undefined || n.localName !== 'element') return { ok: false, reason: 'not-found' };
  const inline = xsKids(n).find(
    (c) => c.localName === 'complexType' || c.localName === 'simpleType',
  );
  if (inline === undefined) return { ok: false, reason: 'no-anonymous-type' };
  if (
    xsKids(root).some(
      (c) =>
        (c.localName === 'complexType' || c.localName === 'simpleType') &&
        attrNode(c, 'name')?.value === typeName,
    )
  ) {
    return { ok: false, reason: 'name-taken' };
  }
  const tns = attrNode(root, 'targetNamespace')?.value ?? '';
  let prefix: string | undefined = tns === '' ? '' : undefined;
  if (prefix === undefined) {
    for (const [p, ns] of n.namespaces) {
      if (ns === tns) {
        prefix = p === '' ? '' : `${p}:`;
        if (p !== '') break;
      }
    }
  }
  if (prefix === undefined) return { ok: false, reason: 'no-namespace-prefix' };

  // Cut the inline type with its leading whitespace on the line.
  let cutFrom = inline.startOffset;
  while (cutFrom > 0 && /[ \t]/.test(text[cutFrom - 1] ?? '')) cutFrom -= 1;
  if (text[cutFrom - 1] === '\n') cutFrom -= 1;
  const body = text.slice(inline.startOffset, inline.endOffset);
  const oldIndent = indentAt(text, inline.startOffset);
  const firstGlobal = xsKids(root)[0];
  const newIndent = firstGlobal === undefined ? '  ' : indentAt(text, firstGlobal.startOffset);
  const reindented = body
    .split('\n')
    .map((line, i) =>
      i === 0 ? line : line.startsWith(oldIndent) ? newIndent + line.slice(oldIndent.length) : line,
    )
    .join('\n');
  const named = reindented.replace(`<${inline.qname}`, `<${inline.qname} name="${typeName}"`);
  const edits: TextEdit[] = [{ from: cutFrom, to: inline.endOffset, insert: '' }];
  // The element becomes self-closing when nothing else remains inside it.
  const others = n.children.filter(
    (c) =>
      c !== inline &&
      (c.kind === 'element' ||
        (c.kind === 'text' && c.value.trim() !== '') ||
        c.kind === 'comment'),
  );
  const startTagEnd = text.indexOf(
    '>',
    n.attributes.at(-1)?.endOffset ?? n.startOffset + 1 + n.qname.length,
  );
  const typeAttr = ` type="${prefix}${typeName}"`;
  if (others.length === 0) {
    edits.length = 0;
    edits.push({ from: startTagEnd, to: n.endOffset, insert: `${typeAttr}/>` });
  } else {
    edits.push({ from: startTagEnd, to: startTagEnd, insert: typeAttr });
  }
  // Append the new global type before </xs:schema>.
  const closeTag = `</${root.qname}>`;
  const closeAt = text.lastIndexOf(closeTag);
  if (closeAt < 0) return { ok: false, reason: 'not-schema' };
  let insertAt = closeAt;
  while (insertAt > 0 && /[ \t]/.test(text[insertAt - 1] ?? '')) insertAt -= 1;
  edits.push({ from: insertAt, to: insertAt, insert: `${newIndent}${named}\n` });
  return apply(text, edits);
}
