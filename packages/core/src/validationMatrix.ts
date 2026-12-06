/**
 * Aggregation for a validation matrix: the same instance documents validated against several
 * schemas. The validation itself runs elsewhere (the XSD worker); this module only classifies the
 * outcomes so that the differences between schemas can be listed. Pure and DOM-free.
 */

export type MatrixStatus =
  'valid' | 'invalid' | 'schema-error' | 'instance-error' | 'engine-error' | 'timeout' | 'skipped';

export interface MatrixCell {
  readonly status: MatrixStatus;
  /** Number of error diagnostics (0 when valid). */
  readonly errorCount: number;
}

/** Only `valid` counts as passing; every other status is a failure to pass (or a skipped run). */
export type MatrixClass = 'allPass' | 'allFail' | 'mixed';

export interface MatrixRow {
  readonly instance: string;
  /** One cell per schema, in schema order. */
  readonly cells: readonly MatrixCell[];
  readonly classification: MatrixClass;
  /** Indexes of the schemas in which the instance is valid / is not valid. */
  readonly passing: readonly number[];
  readonly failing: readonly number[];
}

export interface MatrixResult {
  readonly schemas: readonly string[];
  readonly rows: readonly MatrixRow[];
  readonly counts: Readonly<Record<MatrixClass, number>>;
  /** Per schema: instances valid in it. */
  readonly validPerSchema: readonly number[];
}

export function buildValidationMatrix(
  schemas: readonly string[],
  instances: readonly string[],
  cells: readonly (readonly MatrixCell[])[],
): MatrixResult {
  const counts: Record<MatrixClass, number> = { allPass: 0, allFail: 0, mixed: 0 };
  const validPerSchema = schemas.map(() => 0);
  const rows: MatrixRow[] = instances.map((instance, i) => {
    const rowCells = schemas.map(
      (_, s): MatrixCell => cells[i]?.[s] ?? { status: 'skipped', errorCount: 0 },
    );
    const passing: number[] = [];
    const failing: number[] = [];
    rowCells.forEach((c, s) => {
      if (c.status === 'valid') {
        passing.push(s);
        validPerSchema[s] = (validPerSchema[s] ?? 0) + 1;
      } else failing.push(s);
    });
    const classification: MatrixClass =
      failing.length === 0 ? 'allPass' : passing.length === 0 ? 'allFail' : 'mixed';
    counts[classification] += 1;
    return { instance, cells: rowCells, classification, passing, failing };
  });
  return { schemas, rows, counts, validPerSchema };
}
