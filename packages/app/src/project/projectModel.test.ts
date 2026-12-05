import { describe, expect, it } from 'vitest';
import { createEmptyManifest } from '@xmlens/project';
import {
  baseName,
  buildExplorerRows,
  computeFileRoles,
  forgetPath,
  generateProjectId,
  inferFileKind,
  isOpenableInEditor,
  setCatalog,
  setRoot,
} from './projectModel';

const stat = (path: string, size = 1) => ({ path, size, version: 'v1' });

describe('inferFileKind / isOpenableInEditor', () => {
  it('classifies by extension and catalog file name', () => {
    expect(inferFileKind('a/b.XSD')).toBe('schema');
    expect(inferFileKind('t.xslt')).toBe('stylesheet');
    expect(inferFileKind('r.sch')).toBe('schematron');
    expect(inferFileKind('cat/catalog.xml')).toBe('catalog');
    expect(inferFileKind('doc.xml')).toBe('xml');
    expect(inferFileKind('image.png')).toBe('other');
    expect(inferFileKind('.xml')).toBe('other');
  });

  it('only opens text XML family files', () => {
    expect(isOpenableInEditor('x/y.xsd')).toBe(true);
    expect(isOpenableInEditor('x/y.png')).toBe(false);
    expect(isOpenableInEditor('README')).toBe(false);
  });

  it('returns the last path segment', () => {
    expect(baseName('a/b/c.xml')).toBe('c.xml');
    expect(baseName('c.xml')).toBe('c.xml');
  });
});

describe('manifest role helpers', () => {
  it('computes roles from roots, catalogs, and overrides', () => {
    const m = {
      ...createEmptyManifest('p'),
      roots: ['main.xml'],
      catalogs: ['cat.xml'],
      roleOverrides: { 'main.xml': 'entry' },
    };
    expect(computeFileRoles('main.xml', m)).toEqual({
      kind: 'xml',
      isRoot: true,
      isCatalog: false,
      override: 'entry',
    });
    expect(computeFileRoles('cat.xml', m)).toMatchObject({ kind: 'catalog', isCatalog: true });
    expect(computeFileRoles('x.xsd', m)).toMatchObject({ kind: 'schema', override: undefined });
  });

  it('toggles roots and catalogs without duplicates and forgets removed paths', () => {
    let m = createEmptyManifest('p');
    m = setRoot(setRoot(m, 'a.xml', true), 'a.xml', true);
    expect(m.roots).toEqual(['a.xml']);
    m = setCatalog(m, 'c.xml', true);
    m = {
      ...m,
      roleOverrides: { 'a.xml': 'x' },
      scenarios: [
        { id: 's', kind: 'validation', name: 'n', input: 'a.xml', resources: [], params: {} },
        {
          id: 't',
          kind: 'validation',
          name: 'n',
          input: 'b.xml',
          resources: ['c.xml'],
          params: {},
        },
      ],
    };
    const cleaned = forgetPath(forgetPath(m, 'a.xml'), 'c.xml');
    expect(cleaned.roots).toEqual([]);
    expect(cleaned.catalogs).toEqual([]);
    expect(cleaned.roleOverrides).toEqual({});
    expect(cleaned.scenarios).toEqual([]);
    expect(setRoot(m, 'a.xml', false).roots).toEqual([]);
  });
});

describe('buildExplorerRows', () => {
  const entries = [
    stat('b.xml'),
    stat('xmlens.project.json'),
    stat('schemas/z.xsd'),
    stat('schemas/sub/a.xsd'),
    stat('a.xml'),
    stat('日本語/文書.xml'),
  ];

  it('lists folders before files, sorted, with levels, hiding the manifest', () => {
    const rows = buildExplorerRows(entries, new Set(), new Set(['xmlens.project.json']));
    expect(rows.map((r) => `${r.level}:${r.type}:${r.path}`)).toEqual([
      '1:folder:schemas',
      '2:folder:schemas/sub',
      '3:file:schemas/sub/a.xsd',
      '2:file:schemas/z.xsd',
      '1:folder:日本語',
      '2:file:日本語/文書.xml',
      '1:file:a.xml',
      '1:file:b.xml',
    ]);
  });

  it('omits rows under collapsed folders', () => {
    const rows = buildExplorerRows(entries, new Set(['schemas']), new Set(['xmlens.project.json']));
    expect(rows.map((r) => r.path)).not.toContain('schemas/z.xsd');
    expect(rows.map((r) => r.path)).toContain('schemas');
  });
});

describe('generateProjectId', () => {
  it('is deterministic for fixed inputs and distinct for different randomness', () => {
    expect(generateProjectId(1000, () => 0)).toBe(generateProjectId(1000, () => 0));
    expect(generateProjectId(1000, () => 0.1)).not.toBe(generateProjectId(1000, () => 0.2));
  });
});
