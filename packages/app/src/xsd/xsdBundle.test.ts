import { createEmptyManifest, MemoryFs } from '@xmlens/project';
import { describe, expect, it } from 'vitest';
import { detectProjectSchema } from './schemaDetect';
import {
  buildProjectXsdBundle,
  buildXsdBundle,
  createProjectResolver,
  isCatalogPath,
  normalizeSelection,
} from './xsdBundle';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('normalizeSelection', () => {
  it('keeps flat file names', () => {
    const map = normalizeSelection([
      { path: 'a.xsd', bytes: enc('a') },
      { path: 'b.xsd', bytes: enc('b') },
    ]);
    expect([...map.keys()]).toEqual(['a.xsd', 'b.xsd']);
  });

  it('drops the shared picked-folder prefix', () => {
    const map = normalizeSelection([
      { path: 'schemas/main.xsd', bytes: enc('a') },
      { path: 'schemas/parts/b.xsd', bytes: enc('b') },
    ]);
    expect([...map.keys()]).toEqual(['main.xsd', 'parts/b.xsd']);
  });

  it('drops invalid paths', () => {
    expect(normalizeSelection([{ path: '../x.xsd', bytes: enc('a') }]).size).toBe(0);
  });
});

describe('isCatalogPath', () => {
  it('recognizes catalog file names', () => {
    expect(isCatalogPath('catalog.xml')).toBe(true);
    expect(isCatalogPath('dir/catalog-main.xml')).toBe(true);
    expect(isCatalogPath('data.xml')).toBe(false);
  });
});

describe('buildXsdBundle', () => {
  it('builds a bundle through a selected catalog and strips diagnostic ranges', async () => {
    const files = new Map<string, Uint8Array>([
      [
        'main.xsd',
        enc(
          '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"><xs:import namespace="urn:c" schemaLocation="http://x.invalid/c.xsd"/><xs:import namespace="urn:m" schemaLocation="missing.xsd"/></xs:schema>',
        ),
      ],
      [
        'c.xsd',
        enc('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema" targetNamespace="urn:c"/>'),
      ],
      [
        'catalog.xml',
        enc(
          '<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog"><uri name="http://x.invalid/c.xsd" uri="c.xsd"/></catalog>',
        ),
      ],
    ]);
    const result = await buildXsdBundle(files, 'main.xsd');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.entries.has('project:/c.xsd')).toBe(true);
      expect(result.bundle.unresolved.map((u) => u.ref)).toEqual(['missing.xsd']);
    }
    expect(result.diagnostics.every((d) => d.range === undefined)).toBe(true);
  });

  it('fails when the root is not in the selection', async () => {
    const result = await buildXsdBundle(new Map(), 'main.xsd');
    expect(result.ok).toBe(false);
  });
});

describe('project bundles', () => {
  it('builds a bundle from a project filesystem with manifest catalogs', async () => {
    const fs = new MemoryFs();
    await fs.write(
      'schemas/main.xsd',
      enc(
        '<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">' +
          '<xs:include schemaLocation="https://example.test/common.xsd"/></xs:schema>',
      ),
    );
    await fs.write(
      'schemas/common.xsd',
      enc('<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema"/>'),
    );
    await fs.write(
      'cat/mapping.xml',
      enc(
        '<catalog xmlns="urn:oasis:names:tc:entity:xmlns:xml:catalog">' +
          '<uri name="https://example.test/common.xsd" uri="../schemas/common.xsd"/></catalog>',
      ),
    );
    const manifest = { ...createEmptyManifest('p'), catalogs: ['cat/mapping.xml'] };
    const paths = ['schemas/main.xsd', 'schemas/common.xsd', 'cat/mapping.xml'];
    const built = await buildProjectXsdBundle(fs, manifest, paths, 'schemas/main.xsd');
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.bundle.unresolved).toEqual([]);
      expect(built.bundle.entries.size).toBe(2);
    }
  });

  it('detects the schema from xsi:schemaLocation relative to the document', async () => {
    const fs = new MemoryFs();
    const paths = ['docs/a.xml', 'schemas/s.xsd'];
    const { resolver } = await createProjectResolver(fs, createEmptyManifest('p'), paths);
    const text =
      '<r xmlns="urn:x" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
      'xsi:schemaLocation="urn:x ../schemas/s.xsd"/>';
    const found = detectProjectSchema(text, 'docs/a.xml', resolver, new Set(paths));
    expect(found?.path).toBe('schemas/s.xsd');
    expect(detectProjectSchema(text, null, resolver, new Set(paths))).toBeNull();
    const none = detectProjectSchema('<r/>', 'docs/a.xml', resolver, new Set(paths));
    expect(none).toBeNull();
  });
});
