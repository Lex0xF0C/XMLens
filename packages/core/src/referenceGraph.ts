import type { SourceRange } from './index';
import { LineIndex } from './schematron/sourceLocation';
import { checkWellFormedness } from './wellFormedness';
import { buildXmlTree, type XNode } from './xpath/xmlTree';

/** Attributes whose value is a single identifier (`id`) for the purposes of the reference graph. */
const ID_ATTRIBUTES: ReadonlySet<string> = new Set(['xml:id', 'id', 'eId', 'wId', 'GUID']);
/** Attributes holding `#fragment` references (or bare IDs for the `idref*` family). */
const HASH_REF_ATTRIBUTES: ReadonlySet<string> = new Set(['href', 'xlink:href', 'refersTo', 'src']);
const IDREF_ATTRIBUTES: ReadonlySet<string> = new Set(['idref', 'idrefs', 'IDREF', 'IDREFS']);

export interface ReferenceGraphOptions {
  /** Maximum XML nodes to scan (default 1,000,000). */
  readonly maxNodes?: number;
  /** Maximum number of references collected (default 20,000). */
  readonly maxReferences?: number;
}

/** A reference that points outside the document (or to another document's fragment). */
export interface ExternalReference {
  readonly attribute: string;
  /** Raw attribute value (for example `other.xml#s1`). */
  readonly href: string;
  readonly sourceName: string;
  readonly range: SourceRange;
}

/** An element that declares an identifier. */
export interface ReferenceTarget {
  readonly id: string;
  readonly attribute: string;
  readonly elementName: string;
  readonly range: SourceRange;
}

/** One local reference from an element to an identifier. */
export interface ReferenceEdge {
  readonly attribute: string;
  /** Identifier the reference points at (without `#`). */
  readonly targetId: string;
  readonly sourceName: string;
  /** Identifier of the referencing element when it declares one. */
  readonly sourceId?: string;
  readonly range: SourceRange;
  /** Whether a matching identifier exists in the document. */
  readonly resolved: boolean;
}

export type ReferenceGraphResult =
  | {
      readonly ok: true;
      readonly targets: readonly ReferenceTarget[];
      readonly edges: readonly ReferenceEdge[];
      /** Identifiers declared more than once (first occurrence plus duplicates). */
      readonly duplicates: readonly {
        readonly id: string;
        readonly ranges: readonly SourceRange[];
      }[];
      /** External (non-fragment) `href`-style references, listed but not followed. */
      readonly externalCount: number;
      /** The same references as `externalCount`, in document order (capped like `edges`). */
      readonly externalRefs: readonly ExternalReference[];
      readonly truncated: boolean;
    }
  | { readonly ok: false; readonly reason: 'empty' | 'not-well-formed' | 'limit' };

/**
 * Builds the intra-document reference graph: identifiers declared by `xml:id`/`id`/`eId`/`wId`/`GUID`
 * and the references to them (`#fragment` values of `href`, `xlink:href`, `refersTo`, `src`, plus
 * `idref`/`idrefs`). References whose target is missing are marked unresolved (broken links), and
 * duplicate identifiers are reported. Non-fragment hrefs are only counted. Pure and DOM-free.
 */
export function buildReferenceGraph(
  xmlText: string,
  options: ReferenceGraphOptions = {},
): ReferenceGraphResult {
  if (xmlText.trim() === '') {
    return { ok: false, reason: 'empty' };
  }
  if (!checkWellFormedness(xmlText).wellFormed) {
    return { ok: false, reason: 'not-well-formed' };
  }
  const tree = buildXmlTree(xmlText, options.maxNodes ?? 1_000_000);
  if (tree.truncated) {
    return { ok: false, reason: 'limit' };
  }
  const maxReferences = options.maxReferences ?? 20_000;
  const lines = new LineIndex(xmlText);
  const targets: ReferenceTarget[] = [];
  const byId = new Map<string, SourceRange[]>();
  const pending: Omit<ReferenceEdge, 'resolved'>[] = [];
  const externalRefs: ExternalReference[] = [];
  let truncated = false;

  const stack: XNode[] = [...tree.document.children].reverse();
  while (stack.length > 0) {
    const node = stack.pop();
    if (node === undefined) break;
    if (node.kind !== 'element') continue;
    const range = lines.rangeAt(node.startOffset);
    let ownId: string | undefined;
    for (const a of node.attributes) {
      if (ID_ATTRIBUTES.has(a.qname) && a.value.trim() !== '') {
        const id = a.value.trim();
        ownId ??= id;
        targets.push({ id, attribute: a.qname, elementName: node.qname, range });
        const seen = byId.get(id);
        if (seen === undefined) byId.set(id, [range]);
        else seen.push(range);
      }
    }
    for (const a of node.attributes) {
      const value = a.value.trim();
      if (value === '') continue;
      const ids: string[] = [];
      if (HASH_REF_ATTRIBUTES.has(a.qname)) {
        if (value.startsWith('#') && value.length > 1) {
          ids.push(value.slice(1));
        } else {
          if (externalRefs.length < maxReferences) {
            externalRefs.push({
              attribute: a.qname,
              href: value,
              sourceName: node.qname,
              range,
            });
          } else {
            truncated = true;
          }
        }
      } else if (IDREF_ATTRIBUTES.has(a.qname)) {
        ids.push(...value.split(/\s+/));
      }
      for (const targetId of ids) {
        if (pending.length >= maxReferences) {
          truncated = true;
          break;
        }
        pending.push({
          attribute: a.qname,
          targetId,
          sourceName: node.qname,
          ...(ownId !== undefined ? { sourceId: ownId } : {}),
          range,
        });
      }
    }
    for (let i = node.children.length - 1; i >= 0; i -= 1) {
      const child = node.children[i];
      if (child !== undefined) stack.push(child);
    }
  }
  const edges: ReferenceEdge[] = pending.map((e) => ({ ...e, resolved: byId.has(e.targetId) }));
  const duplicates = [...byId.entries()]
    .filter(([, ranges]) => ranges.length > 1)
    .map(([id, ranges]) => ({ id, ranges }));
  return {
    ok: true,
    targets,
    edges,
    duplicates,
    externalCount: externalRefs.length,
    externalRefs,
    truncated,
  };
}
