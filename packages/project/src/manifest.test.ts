import { describe, expect, it } from 'vitest';
import {
  createEmptyManifest,
  loadProjectManifest,
  MAX_MANIFEST_BYTES,
  parseProjectManifest,
  parseProjectManifestBytes,
  PROJECT_MANIFEST_PATH,
  saveProjectManifest,
  serializeProjectManifest,
} from './manifest';
import { MemoryFs } from './projectFileSystem';
import { BUNDLE_HARD_LIMITS } from './resourceBundle';
import { utf8 } from './testBytes';

const codes = (r: { diagnostics: readonly { code: string }[] }): string[] =>
  r.diagnostics.map((d) => d.code);

describe('parseProjectManifest', () => {
  it('parses a full manifest and normalizes paths', () => {
    const r = parseProjectManifest(
      JSON.stringify({
        schemaVersion: 1,
        name: '法令プロジェクト',
        roots: ['docs\\main.xml', './docs/main.xml', 'docs/b.xml'],
        catalogs: ['catalog.xml'],
        roleOverrides: { './schemas/x.xsd': 'schema' },
        limits: { maxFiles: 10 },
        scenarios: [
          {
            id: 's1',
            kind: 'validation',
            input: 'docs/main.xml',
            resources: ['schemas/x.xsd'],
            params: { mode: 'strict' },
          },
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.manifest.name).toBe('法令プロジェクト');
    expect(r.manifest.roots).toEqual(['docs/main.xml', 'docs/b.xml']);
    expect(r.manifest.roleOverrides).toEqual({ 'schemas/x.xsd': 'schema' });
    expect(r.manifest.limits).toEqual({ maxFiles: 10 });
    expect(r.manifest.scenarios[0]?.name).toBe('s1');
    expect(r.diagnostics).toEqual([]);
  });

  it('rejects bad JSON, non-objects, and unsupported versions', () => {
    expect(codes(parseProjectManifest('{'))).toEqual(['MANIFEST_INVALID_JSON']);
    expect(codes(parseProjectManifest('[]'))).toEqual(['MANIFEST_NOT_OBJECT']);
    expect(codes(parseProjectManifest('{"schemaVersion":2}'))).toEqual([
      'MANIFEST_UNSUPPORTED_VERSION',
    ]);
    expect(parseProjectManifest('{}').ok).toBe(false);
  });

  it('never honors permission-like keys and never accepts a file inventory', () => {
    const r = parseProjectManifest(
      '{"schemaVersion":1,"allowExternalEntities":true,"permissions":{},"files":["a"],"extra":1}',
    );
    expect(r.ok).toBe(true);
    expect(codes(r)).toEqual([
      'MANIFEST_FORBIDDEN_KEY',
      'MANIFEST_FORBIDDEN_KEY',
      'MANIFEST_FORBIDDEN_KEY',
      'MANIFEST_UNKNOWN_KEY',
    ]);
    if (!r.ok) return;
    expect(r.manifest).toEqual(createEmptyManifest());
  });

  it('drops limits that raise hard caps or are invalid', () => {
    const r = parseProjectManifest(
      JSON.stringify({
        schemaVersion: 1,
        limits: {
          maxFiles: BUNDLE_HARD_LIMITS.maxFiles + 1,
          maxDepth: -1,
          maxTotalBytes: 'x',
          maxBytesPerFile: 100,
        },
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.manifest.limits).toEqual({ maxBytesPerFile: 100 });
    expect(codes(r).filter((c) => c === 'MANIFEST_LIMIT_IGNORED')).toHaveLength(3);
  });

  it('drops invalid paths, scenarios, and duplicate scenario ids with warnings', () => {
    const r = parseProjectManifest(
      JSON.stringify({
        schemaVersion: 1,
        roots: ['../escape.xml', '/abs.xml', 'ok.xml', 5],
        scenarios: [
          { id: 'a', kind: 'validation', input: 'ok.xml' },
          { id: 'a', kind: 'transformation', input: 'ok.xml' },
          { id: 'b', kind: 'nope', input: 'ok.xml' },
          { id: 'c', kind: 'validation', input: '../x' },
          'junk',
        ],
      }),
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.manifest.roots).toEqual(['ok.xml']);
    expect(r.manifest.scenarios.map((s) => s.id)).toEqual(['a']);
    expect(codes(r)).toContain('MANIFEST_DUPLICATE_SCENARIO_ID');
    expect(codes(r)).toContain('MANIFEST_INVALID_PATH');
  });

  it('does not pollute prototypes through __proto__ keys', () => {
    const r = parseProjectManifest('{"schemaVersion":1,"roleOverrides":{"__proto__":"x"}}');
    expect(r.ok).toBe(true);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('manifest bytes, serialization and storage', () => {
  it('decodes UTF-8 bytes and enforces the size cap', () => {
    const ok = parseProjectManifestBytes(utf8('{"schemaVersion":1,"name":"日本語"}'));
    expect(ok.ok && ok.manifest.name).toBe('日本語');
    const big = parseProjectManifestBytes(new Uint8Array(MAX_MANIFEST_BYTES + 1));
    expect(codes(big)).toEqual(['MANIFEST_TOO_LARGE']);
  });

  it('round-trips deterministically', () => {
    const text = serializeProjectManifest({
      ...createEmptyManifest('p'),
      roots: ['a.xml'],
      roleOverrides: { 'z.xsd': 'schema', 'a.xsd': 'schema' },
      scenarios: [
        {
          id: 's',
          kind: 'transformation',
          name: 'S',
          input: 'a.xml',
          resources: ['t.xsl'],
          params: { b: '2', a: '1' },
        },
      ],
    });
    expect(text.endsWith('}\n')).toBe(true);
    const back = parseProjectManifest(text);
    expect(back.ok).toBe(true);
    if (!back.ok) return;
    expect(serializeProjectManifest(back.manifest)).toBe(text);
    expect(text.indexOf('a.xsd')).toBeLessThan(text.indexOf('z.xsd'));
  });

  it('loads an empty manifest when missing and saves/loads via ProjectFileSystem', async () => {
    const fs = new MemoryFs();
    const first = await loadProjectManifest(fs);
    expect(first.ok && first.exists).toBe(false);

    const manifest = { ...createEmptyManifest('x'), roots: ['a.xml'] };
    const saved = await saveProjectManifest(fs, manifest, { ifVersion: '' });
    expect(saved.ok).toBe(true);
    const second = await loadProjectManifest(fs);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.exists).toBe(true);
    expect(second.manifest.roots).toEqual(['a.xml']);

    const stale = await saveProjectManifest(fs, manifest, { ifVersion: '' });
    expect(!stale.ok && stale.error.code).toBe('version-conflict');

    await fs.write(PROJECT_MANIFEST_PATH, utf8('not json'));
    expect((await loadProjectManifest(fs)).ok).toBe(false);
  });
});
