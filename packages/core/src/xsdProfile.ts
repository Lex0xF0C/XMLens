import type { XsdIndex } from './xsdIndex';

/**
 * Side-by-side conformance table for a reference schema and one or more profile schemas (for
 * example a base, its restricting profile, and a user's extension). For each element name and each
 * complex type it lines up the effective child element names and attribute names (groups and
 * extension bases already expanded by the index) and reports what a later column allows that the
 * first column does not (a candidate restriction violation) and what it forbids.
 *
 * Limits, by design: only the sets of names are compared, plus, for complex types, occurrence
 * (`minOccurs`/`maxOccurs`) and the relative order of the children both columns share. The content
 * models themselves are not checked for language inclusion, so "narrower" is not a proof that every
 * valid instance of the profile is valid for the reference. Pure and DOM-free.
 */

export interface ProfileColumn {
  readonly label: string;
  readonly index: XsdIndex;
}

export interface ProfileChild {
  readonly name: string;
  /** `1`, `0..1`, `0..*`, … (complex types only). */
  readonly occurrence?: string;
  readonly min?: string;
  readonly max?: string;
}

export interface ProfileAttribute {
  readonly name: string;
  /** Absent for element-name rows, where only names are known. */
  readonly required?: boolean;
}

export interface ProfileCell {
  /** False when the column's schema has no such element name or type. */
  readonly present: boolean;
  readonly children: readonly ProfileChild[];
  readonly attributes: readonly ProfileAttribute[];
  /** Type labels used for the element name (element-name rows only). */
  readonly typeLabels: readonly string[];
  /** How the complex type is derived as written; `none` means it is written independently. */
  readonly derivation?: 'extension' | 'restriction' | 'none';
  readonly wildcardChildren: boolean;
  readonly wildcardAttributes: boolean;
}

export type ProfileStatus = 'same' | 'narrower' | 'beyond' | 'absent' | 'onlyHere';

export interface ProfileDiff {
  readonly status: ProfileStatus;
  /** Children the column allows that the reference does not. */
  readonly extraChildren: readonly string[];
  readonly removedChildren: readonly string[];
  readonly extraAttributes: readonly string[];
  readonly removedAttributes: readonly string[];
  /** Shared children whose occurrence range is wider in the column, as `name: 1 → 0..*`. */
  readonly looser: readonly string[];
  /** Shared children whose occurrence range is narrower in the column. */
  readonly tighter: readonly string[];
  /** True when shared children appear in a different relative order. */
  readonly orderDiffers: boolean;
  /** The column has a wildcard where the reference has none. */
  readonly wildcardAdded: boolean;
}

export interface ProfileRow {
  readonly kind: 'elementName' | 'complexType';
  readonly name: string;
  /** One cell per column. */
  readonly cells: readonly ProfileCell[];
  /** One entry per column after the first. */
  readonly diffs: readonly ProfileDiff[];
}

/** An element name typed differently in a column than in the reference. */
export interface TypeSwap {
  readonly name: string;
  /** Type labels per column (empty when the name is absent there). */
  readonly labels: readonly (readonly string[])[];
}

export interface ProfileTable {
  readonly rows: readonly ProfileRow[];
  readonly typeSwaps: readonly TypeSwap[];
  readonly counts: Readonly<Record<ProfileStatus, number>>;
  readonly truncated: boolean;
}

const EMPTY: ProfileCell = {
  present: false,
  children: [],
  attributes: [],
  typeLabels: [],
  wildcardChildren: false,
  wildcardAttributes: false,
};

const num = (max: string): number => (max === 'unbounded' ? Number.POSITIVE_INFINITY : Number(max));
const occ = (min: string, max: string): string => {
  const m = max === 'unbounded' ? '*' : max;
  return min === m ? min : `${min}..${m}`;
};

function typeCell(index: XsdIndex, name: string): ProfileCell {
  const d = index.byKey.get(`complexType:${name}`);
  if (d === undefined) return EMPTY;
  const derivation = d.content?.base?.derivation ?? 'none';
  return {
    present: true,
    children: d.children.map((c) => ({
      name: c.name,
      occurrence: occ(c.min, c.max),
      min: c.min,
      max: c.max,
    })),
    attributes: d.attributes
      .filter((a) => !a.wildcard)
      .map((a) => ({ name: a.name, required: a.required })),
    typeLabels: [],
    derivation,
    wildcardChildren: d.hasWildcardChild,
    wildcardAttributes: d.attributes.some((a) => a.wildcard),
  };
}

function nameCell(index: XsdIndex, name: string): ProfileCell {
  const e = index.elementNames.get(name);
  if (e === undefined) return EMPTY;
  const wildcardChildren = index.byKey.get(`element:${name}`)?.hasWildcardChild === true;
  return {
    present: true,
    children: e.children.map((c) => ({ name: c })),
    attributes: e.attributes.filter((a) => a !== '@*').map((a) => ({ name: a })),
    typeLabels: e.typeLabels,
    wildcardChildren,
    wildcardAttributes: e.attributes.includes('@*'),
  };
}

function diffCells(ref: ProfileCell, cell: ProfileCell): ProfileDiff {
  const none: ProfileDiff = {
    status: 'same',
    extraChildren: [],
    removedChildren: [],
    extraAttributes: [],
    removedAttributes: [],
    looser: [],
    tighter: [],
    orderDiffers: false,
    wildcardAdded: false,
  };
  if (!ref.present && !cell.present) return { ...none, status: 'absent' };
  if (!cell.present) return { ...none, status: 'absent' };
  if (!ref.present) return { ...none, status: 'onlyHere' };
  const refChildren = new Map(ref.children.map((c) => [c.name, c] as const));
  const here = new Map(cell.children.map((c) => [c.name, c] as const));
  const refAttrs = new Set(ref.attributes.map((a) => a.name));
  const hereAttrs = new Set(cell.attributes.map((a) => a.name));
  const extraChildren = [...here.keys()].filter((n) => !refChildren.has(n));
  const removedChildren = [...refChildren.keys()].filter((n) => !here.has(n));
  const extraAttributes = [...hereAttrs].filter((n) => !refAttrs.has(n));
  const removedAttributes = [...refAttrs].filter((n) => !hereAttrs.has(n));
  const looser: string[] = [];
  const tighter: string[] = [];
  for (const [n, r] of refChildren) {
    const c = here.get(n);
    if (c === undefined || r.min === undefined || r.max === undefined) continue;
    if (c.min === undefined || c.max === undefined) continue;
    const wider = Number(c.min) < Number(r.min) || num(c.max) > num(r.max);
    const narrower = Number(c.min) > Number(r.min) || num(c.max) < num(r.max);
    const text = `${n}: ${r.occurrence} → ${c.occurrence}`;
    if (wider) looser.push(text);
    else if (narrower) tighter.push(text);
  }
  const shared = ref.children.map((c) => c.name).filter((n) => here.has(n));
  const sharedHere = cell.children.map((c) => c.name).filter((n) => refChildren.has(n));
  const orderDiffers = shared.some((n, i) => sharedHere[i] !== n);
  const wildcardAdded =
    (cell.wildcardChildren && !ref.wildcardChildren) ||
    (cell.wildcardAttributes && !ref.wildcardAttributes);
  const beyond =
    extraChildren.length > 0 || extraAttributes.length > 0 || looser.length > 0 || wildcardAdded;
  const narrower = removedChildren.length > 0 || removedAttributes.length > 0 || tighter.length > 0;
  const status: ProfileStatus = beyond ? 'beyond' : narrower || orderDiffers ? 'narrower' : 'same';
  return {
    status: orderDiffers && !beyond && !narrower ? 'beyond' : status,
    extraChildren,
    removedChildren,
    extraAttributes,
    removedAttributes,
    looser,
    tighter,
    orderDiffers,
    wildcardAdded,
  };
}

/**
 * Builds the table. Rows are the union of element names and of complex type names over all
 * columns; the first column is the reference. Unchanged rows are included (callers may filter).
 */
export function buildProfileTable(
  columns: readonly ProfileColumn[],
  options: { readonly maxRows?: number } = {},
): ProfileTable {
  const max = options.maxRows ?? 2000;
  const rows: ProfileRow[] = [];
  const typeSwaps: TypeSwap[] = [];
  const counts: Record<ProfileStatus, number> = {
    same: 0,
    narrower: 0,
    beyond: 0,
    absent: 0,
    onlyHere: 0,
  };
  let truncated = false;

  const addRows = (
    kind: ProfileRow['kind'],
    names: Iterable<string>,
    cellOf: (index: XsdIndex, name: string) => ProfileCell,
  ): void => {
    for (const name of [...new Set(names)].sort((a, b) => a.localeCompare(b))) {
      if (rows.length >= max) {
        truncated = true;
        return;
      }
      const cells = columns.map((c) => cellOf(c.index, name));
      const ref = cells[0] as ProfileCell;
      const diffs = cells.slice(1).map((c) => diffCells(ref, c));
      for (const d of diffs) counts[d.status] += 1;
      rows.push({ kind, name, cells, diffs });
      if (kind === 'elementName' && ref.present) {
        const labelSets = cells.map((c) => c.typeLabels);
        const refLabels = [...ref.typeLabels].sort().join('\u0000');
        if (
          cells.some(
            (c, i) => i > 0 && c.present && [...c.typeLabels].sort().join('\u0000') !== refLabels,
          )
        ) {
          typeSwaps.push({ name, labels: labelSets });
        }
      }
    }
  };

  addRows(
    'elementName',
    columns.flatMap((c) => [...c.index.elementNames.keys()]),
    nameCell,
  );
  addRows(
    'complexType',
    columns.flatMap((c) =>
      c.index.decls.filter((d) => d.kind === 'complexType').map((d) => d.name),
    ),
    typeCell,
  );
  return { rows, typeSwaps, counts, truncated };
}
