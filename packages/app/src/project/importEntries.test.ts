import { describe, expect, it } from 'vitest';
import { IMPORT_LIMITS, isManifestPath, planImport, totalSkipped } from './importEntries';

const e = (path: string, size = 10) => ({ path, size });

describe('planImport', () => {
  it('strips the shared top-level folder for folder imports', () => {
    const plan = planImport([e('proj/a.xml'), e('proj/sub/b.xsd')], { stripSharedRoot: true });
    expect(plan.strippedRoot).toBe('proj');
    expect(plan.accepted.map((a) => a.path)).toEqual(['a.xml', 'sub/b.xsd']);
  });

  it('does not strip when roots differ or for plain file imports', () => {
    expect(
      planImport([e('p/a.xml'), e('q/b.xml')], { stripSharedRoot: true }).strippedRoot,
    ).toBeNull();
    expect(planImport([e('a.xml')], { stripSharedRoot: true }).strippedRoot).toBeNull();
    expect(planImport([e('p/a.xml')], { stripSharedRoot: false }).accepted[0]?.path).toBe(
      'p/a.xml',
    );
  });

  it('rejects traversal and invalid paths, ignores VCS and node_modules, and dedupes', () => {
    const plan = planImport(
      [
        e('r/../x.xml'),
        e('r/.git/config'),
        e('r/node_modules/m/a.xml'),
        e('r/ok.xml'),
        e('r/ok.xml'),
      ],
      { stripSharedRoot: true },
    );
    expect(plan.accepted.map((a) => a.path)).toEqual(['ok.xml']);
    expect(plan.skipped.ignored).toBe(2);
    expect(plan.skipped['invalid-path']).toBeGreaterThanOrEqual(1);
    expect(totalSkipped(plan)).toBe(4);
  });

  it('enforces per-file, file-count, and total-byte caps', () => {
    const big = planImport([e('a.xml', IMPORT_LIMITS.maxBytesPerFile + 1)], {
      stripSharedRoot: false,
    });
    expect(big.skipped['too-large']).toBe(1);
    const many = planImport(
      Array.from({ length: IMPORT_LIMITS.maxFiles + 2 }, (_, i) => e(`f${i}.xml`, 1)),
      { stripSharedRoot: false },
    );
    expect(many.accepted).toHaveLength(IMPORT_LIMITS.maxFiles);
    expect(many.skipped['file-limit']).toBe(2);
    const bytes = planImport(
      [
        e('a.xml', IMPORT_LIMITS.maxBytesPerFile),
        ...Array.from({ length: 20 }, (_, i) => e(`b${i}.xml`, IMPORT_LIMITS.maxBytesPerFile)),
      ],
      { stripSharedRoot: false },
    );
    expect(bytes.skipped['byte-limit']).toBeGreaterThan(0);
  });

  it('reports case-folded collisions as warnings but keeps both files', () => {
    const plan = planImport([e('A.xml'), e('a.xml')], { stripSharedRoot: false });
    expect(plan.accepted).toHaveLength(2);
    expect(plan.caseCollisionGroups).toBe(1);
  });

  it('recognizes the manifest path', () => {
    expect(isManifestPath('xmlens.project.json')).toBe(true);
    expect(isManifestPath('sub/xmlens.project.json')).toBe(false);
  });
});
