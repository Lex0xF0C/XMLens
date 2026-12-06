import type { XsdDecl, XsdIndex } from './xsdIndex';
import { buildDeclGraph, impactOf } from './xsdRelations';

/**
 * Extension points of an indexed schema: the places where content that the schema does not name
 * can be written. Paths are read from the written structure only (`xs:any`, `xs:anyAttribute`,
 * untyped content, generic named elements); nothing is inferred about meaning. Pure and DOM-free.
 */

export type ExtensionPathKind = 'anyElement' | 'anyAttribute' | 'anyContent' | 'genericElement';

export const EXTENSION_PATH_KINDS: readonly ExtensionPathKind[] = [
  'anyElement',
  'anyAttribute',
  'anyContent',
  'genericElement',
];

/**
 * Attribute names that make a child element "generic" when required and combined with open
 * content: the document supplies the name, the schema supplies no structure. Extend as needed.
 */
export const GENERIC_NAME_ATTRIBUTES: readonly string[] = ['name'];

export interface ExtensionPath {
  readonly kind: ExtensionPathKind;
  /** `namespace, processContents` for wildcards; the child element name for `genericElement`. */
  readonly detail: string;
}

export interface ExtensionPoint {
  /** Key of the declaration (`element:x` or `complexType:T`). */
  readonly key: string;
  readonly kind: XsdDecl['kind'];
  readonly name: string;
  readonly line?: number;
  readonly offset?: number;
  readonly paths: readonly ExtensionPath[];
}

const pathId = (p: ExtensionPath): string => `${p.kind}\u0000${p.detail}`;

const isAnyType = (d: XsdDecl): boolean =>
  d.kind === 'element' &&
  d.content === undefined &&
  d.simple === undefined &&
  (d.typeLabel === undefined || /(^|:)anyType$/.test(d.typeLabel));

function hasOpenContent(d: XsdDecl): boolean {
  return d.wildcardChildren.length > 0 || isAnyType(d);
}

function pathsOf(index: XsdIndex, d: XsdDecl): ExtensionPath[] {
  const out: ExtensionPath[] = [];
  const seen = new Set<string>();
  const add = (p: ExtensionPath): void => {
    if (!seen.has(pathId(p))) {
      seen.add(pathId(p));
      out.push(p);
    }
  };
  for (const w of d.wildcardChildren) {
    add({ kind: 'anyElement', detail: `${w.namespace}, ${w.processContents}` });
  }
  for (const a of d.attributes) {
    if (a.wildcard) {
      add({
        kind: 'anyAttribute',
        detail: `${a.typeLabel ?? '##any'}, ${a.processContents ?? 'strict'}`,
      });
    }
  }
  if (isAnyType(d)) add({ kind: 'anyContent', detail: 'xs:anyType' });
  for (const c of d.children) {
    const child = c.declKey === undefined ? undefined : index.byKey.get(c.declKey);
    if (child === undefined || child.kind !== 'element' || !hasOpenContent(child)) continue;
    if (
      child.attributes.some(
        (a) => !a.wildcard && a.required && GENERIC_NAME_ATTRIBUTES.includes(a.name),
      )
    ) {
      add({ kind: 'genericElement', detail: c.name });
    }
  }
  return out;
}

/** Declarations (global elements and complex types) that offer at least one extension path. */
export function findExtensionPoints(index: XsdIndex): ExtensionPoint[] {
  const out: ExtensionPoint[] = [];
  for (const d of index.decls) {
    if (d.kind !== 'element' && d.kind !== 'complexType') continue;
    const paths = pathsOf(index, d);
    if (paths.length === 0) continue;
    out.push({
      key: d.key,
      kind: d.kind,
      name: d.name,
      ...(d.line !== undefined ? { line: d.line } : {}),
      ...(d.offset !== undefined ? { offset: d.offset } : {}),
      paths,
    });
  }
  return out.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

export interface ExtensionColumn {
  readonly label: string;
  readonly index: XsdIndex;
}

export interface ExtensionCell {
  /** False when the column's schema has no such declaration. */
  readonly present: boolean;
  readonly paths: readonly ExtensionPath[];
}

export interface ExtensionRow {
  readonly key: string;
  readonly kind: XsdDecl['kind'];
  readonly name: string;
  /** One cell per column, in column order. */
  readonly cells: readonly ExtensionCell[];
  /** Per column after the first: paths of the first column that this column does not offer. */
  readonly closed: readonly (readonly ExtensionPath[])[];
  /** Per column after the first: paths this column offers that the first does not. */
  readonly opened: readonly (readonly ExtensionPath[])[];
}

/**
 * Lines up the extension points of several schemas by declaration key. The first column is the
 * reference: for every other column the rows list the paths it closes and the paths it adds.
 */
export function compareExtensionPoints(columns: readonly ExtensionColumn[]): ExtensionRow[] {
  const perColumn = columns.map((c) => {
    const m = new Map<string, ExtensionPoint>();
    for (const p of findExtensionPoints(c.index)) m.set(p.key, p);
    return m;
  });
  const keys = new Map<string, ExtensionPoint>();
  for (const m of perColumn) for (const [k, p] of m) if (!keys.has(k)) keys.set(k, p);
  const rows: ExtensionRow[] = [];
  for (const [key, first] of keys) {
    const cells: ExtensionCell[] = columns.map((c, i) => ({
      present: c.index.byKey.has(key),
      paths: perColumn[i]?.get(key)?.paths ?? [],
    }));
    const base = new Set((cells[0]?.paths ?? []).map(pathId));
    const closed: ExtensionPath[][] = [];
    const opened: ExtensionPath[][] = [];
    for (let i = 1; i < cells.length; i += 1) {
      const here = new Set((cells[i]?.paths ?? []).map(pathId));
      closed.push((cells[0]?.paths ?? []).filter((p) => !here.has(pathId(p))));
      opened.push((cells[i]?.paths ?? []).filter((p) => !base.has(pathId(p))));
    }
    rows.push({ key, kind: first.kind, name: first.name, cells, closed, opened });
  }
  return rows.sort((a, b) => a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name));
}

export interface ExtensionImpact {
  /** Declarations whose content includes the selected one, nearest first. */
  readonly affected: readonly { readonly key: string; readonly distance: number }[];
  readonly truncated: boolean;
}

/** Which declarations offer the selected declaration's extension paths (type use, groups, bases). */
export function extensionImpact(index: XsdIndex, key: string, maxNodes = 2000): ExtensionImpact {
  const graph = buildDeclGraph(index);
  const r = impactOf(graph, key, { kinds: new Set(['child', 'group', 'inherit']), maxNodes });
  const affected = [...r.distances]
    .filter(([k]) => k !== key)
    .map(([k, distance]) => ({ key: k, distance }))
    .sort((a, b) => a.distance - b.distance || a.key.localeCompare(b.key));
  return { affected, truncated: r.truncated };
}
