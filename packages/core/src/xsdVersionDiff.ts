import { compareXsdDecls, type CompareRow } from './xsdCompare';
import type { XsdDecl, XsdIndex } from './xsdIndex';

export type VersionChangeField =
  | 'documentation'
  | 'type'
  | 'simpleBase'
  | 'model'
  | 'abstract'
  | 'nillable'
  | 'substitutionGroup'
  | 'default'
  | 'fixed';

/** A changed scalar property of a declaration; `before`/`after` are absent when not set. */
export interface VersionFieldChange {
  readonly field: VersionChangeField;
  readonly before?: string;
  readonly after?: string;
}

export interface VersionMemberChange {
  readonly section: 'children' | 'attributes' | 'facets';
  /** `a` is the old version, `b` the new one. */
  readonly row: CompareRow;
}

export type VersionDiffStatus = 'added' | 'removed' | 'changed';

export interface VersionDiffEntry {
  readonly key: string;
  readonly kind: XsdDecl['kind'];
  readonly name: string;
  readonly status: VersionDiffStatus;
  readonly fields: readonly VersionFieldChange[];
  readonly members: readonly VersionMemberChange[];
}

export interface XsdVersionDiff {
  readonly entries: readonly VersionDiffEntry[];
  readonly counts: Readonly<Record<VersionDiffStatus | 'unchanged', number>>;
  /** Set when the two versions have different target namespaces. */
  readonly namespace?: { readonly before: string; readonly after: string };
  /** Set when both versions share one non-empty target namespace (instances cannot tell them apart). */
  readonly sameNamespace?: string;
}

const KIND_ORDER: Readonly<Record<XsdDecl['kind'], number>> = {
  element: 0,
  complexType: 1,
  simpleType: 2,
  group: 3,
  attributeGroup: 4,
  attribute: 5,
};

/** Whitespace-insensitive form so reflowed descriptions do not count as edits. */
function normalizeText(s: string | undefined): string | undefined {
  if (s === undefined) return undefined;
  const n = s.replace(/\s+/g, ' ').trim();
  return n === '' ? undefined : n;
}

function scalarChanges(a: XsdDecl, b: XsdDecl): VersionFieldChange[] {
  const out: VersionFieldChange[] = [];
  const check = (
    field: VersionChangeField,
    before: string | undefined,
    after: string | undefined,
  ): void => {
    if (before === after) return;
    out.push({
      field,
      ...(before !== undefined ? { before } : {}),
      ...(after !== undefined ? { after } : {}),
    });
  };
  check('documentation', normalizeText(a.documentation), normalizeText(b.documentation));
  check('type', a.typeLabel, b.typeLabel);
  check('simpleBase', a.simple?.base, b.simple?.base);
  if (!(a.kind === 'element' && a.typeKey !== undefined && a.typeKey === b.typeKey)) {
    check('model', a.modelText, b.modelText);
  }
  check('abstract', a.abstract ? 'true' : undefined, b.abstract ? 'true' : undefined);
  check('nillable', a.nillable ? 'true' : undefined, b.nillable ? 'true' : undefined);
  check('substitutionGroup', a.substitutionGroup, b.substitutionGroup);
  check('default', a.defaultValue, b.defaultValue);
  check('fixed', a.fixedValue, b.fixedValue);
  return out;
}

function memberChanges(a: XsdDecl, b: XsdDecl): VersionMemberChange[] {
  // An element of the same named type shows that type's changes on the type's own entry.
  if (a.kind === 'element' && a.typeKey !== undefined && a.typeKey === b.typeKey) return [];
  const cmp = compareXsdDecls(a, b);
  const pick = (section: VersionMemberChange['section'], rows: readonly CompareRow[]) =>
    rows.filter((r) => r.status !== 'same').map((row) => ({ section, row }));
  return [
    ...pick('children', cmp.children),
    ...pick('attributes', cmp.attributes),
    ...pick('facets', cmp.facets),
  ];
}

/**
 * Declaration-level difference between two versions of a schema: declarations added, removed, or
 * changed (description, type, content model, children, attributes, restrictions). Declarations are
 * matched by `kind:name` (namespace ignored, as everywhere in the index). A renamed declaration
 * shows as one removal plus one addition; no rename detection is attempted. Pure and DOM-free.
 */
export function diffXsdVersions(oldIndex: XsdIndex, newIndex: XsdIndex): XsdVersionDiff {
  const entries: VersionDiffEntry[] = [];
  const counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  for (const o of oldIndex.decls) {
    const n = newIndex.byKey.get(o.key);
    if (n === undefined) {
      entries.push({
        key: o.key,
        kind: o.kind,
        name: o.name,
        status: 'removed',
        fields: [],
        members: [],
      });
      counts.removed += 1;
      continue;
    }
    const fields = scalarChanges(o, n);
    const members = memberChanges(o, n);
    if (fields.length === 0 && members.length === 0) {
      counts.unchanged += 1;
      continue;
    }
    entries.push({ key: o.key, kind: o.kind, name: o.name, status: 'changed', fields, members });
    counts.changed += 1;
  }
  for (const n of newIndex.decls) {
    if (oldIndex.byKey.has(n.key)) continue;
    entries.push({
      key: n.key,
      kind: n.kind,
      name: n.name,
      status: 'added',
      fields: [],
      members: [],
    });
    counts.added += 1;
  }
  entries.sort((x, y) => KIND_ORDER[x.kind] - KIND_ORDER[y.kind] || x.name.localeCompare(y.name));
  const before = oldIndex.targetNamespace;
  const after = newIndex.targetNamespace;
  return {
    entries,
    counts,
    ...(before !== after ? { namespace: { before, after } } : {}),
    ...(before === after && before !== '' ? { sameNamespace: before } : {}),
  };
}
