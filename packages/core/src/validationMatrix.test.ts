import { describe, expect, it } from 'vitest';
import { buildValidationMatrix, type MatrixCell } from './validationMatrix';

const ok: MatrixCell = { status: 'valid', errorCount: 0 };
const bad: MatrixCell = { status: 'invalid', errorCount: 2 };

describe('buildValidationMatrix', () => {
  it('classifies instances by where they pass', () => {
    const m = buildValidationMatrix(
      ['A', 'B'],
      ['x', 'y', 'z', 'w'],
      [
        [ok, ok],
        [ok, bad],
        [bad, bad],
        [bad, ok],
      ],
    );
    expect(m.rows.map((r) => r.classification)).toEqual(['allPass', 'mixed', 'allFail', 'mixed']);
    expect(m.rows[1]).toMatchObject({ passing: [0], failing: [1] });
    expect(m.rows[3]).toMatchObject({ passing: [1], failing: [0] });
    expect(m.counts).toEqual({ allPass: 1, allFail: 1, mixed: 2 });
    expect(m.validPerSchema).toEqual([2, 2]);
  });

  it('treats non-valid statuses as not passing and fills missing cells as skipped', () => {
    const m = buildValidationMatrix(
      ['A', 'B', 'C'],
      ['x'],
      [[ok, { status: 'timeout', errorCount: 1 }]],
    );
    expect(m.rows[0]?.cells[2]?.status).toBe('skipped');
    expect(m.rows[0]?.failing).toEqual([1, 2]);
    expect(m.rows[0]?.classification).toBe('mixed');
  });

  it('handles no instances', () => {
    const m = buildValidationMatrix(['A'], [], []);
    expect(m.rows).toEqual([]);
    expect(m.counts).toEqual({ allPass: 0, allFail: 0, mixed: 0 });
  });
});
