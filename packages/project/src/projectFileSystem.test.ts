import { describe, expect, it } from 'vitest';
import { MemoryFs, type ProjectFileSystem } from './projectFileSystem';

function utf8(text: string): Uint8Array {
  // Pure ASCII/BMP UTF-8 test helper avoiding DOM TextEncoder in ES2022 tests.
  const bytes: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const cp = text.codePointAt(i) ?? 0;
    if (cp > 0xffff) {
      i += 1;
    }
    if (cp <= 0x7f) {
      bytes.push(cp);
    } else if (cp <= 0x7ff) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp <= 0xffff) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}

describe('MemoryFs (ProjectFileSystem)', () => {
  it('supports write, stat, read, list, and remove with normalized paths', async () => {
    const fs: ProjectFileSystem = new MemoryFs();

    const emptyStat = await fs.stat('schemas/main.xsd');
    expect(emptyStat).toEqual({ ok: true, stat: null });

    const w1 = await fs.write('schemas\\./main.xsd', utf8('<xs:schema/>'));
    expect(w1.ok).toBe(true);
    if (!w1.ok) {
      return;
    }
    expect(w1.stat.path).toBe('schemas/main.xsd');
    expect(w1.stat.size).toBe(12);
    expect(w1.stat.version).toBe('v1');

    const w2 = await fs.write('schemas-v2/extra.xsd', utf8('<xs:schema/>'));
    expect(w2.ok).toBe(true);

    const w3 = await fs.write('main.xml', utf8('<root/>'));
    expect(w3.ok).toBe(true);

    const r1 = await fs.read('schemas/main.xsd');
    expect(r1).toEqual({
      ok: true,
      bytes: utf8('<xs:schema/>'),
      stat: { path: 'schemas/main.xsd', size: 12, version: 'v1' },
    });

    const listSchemas = await fs.list('schemas/');
    expect(listSchemas).toEqual({
      ok: true,
      entries: [{ path: 'schemas/main.xsd', size: 12, version: 'v1' }],
    });

    const listAll = await fs.list();
    expect(listAll.ok).toBe(true);
    if (listAll.ok) {
      expect(listAll.entries.map((e) => e.path)).toEqual([
        'main.xml',
        'schemas-v2/extra.xsd',
        'schemas/main.xsd',
      ]);
    }

    const removed = await fs.remove('schemas/main.xsd');
    expect(removed).toEqual({ ok: true, removed: true });
    expect(await fs.stat('schemas/main.xsd')).toEqual({ ok: true, stat: null });
    expect(await fs.read('schemas/main.xsd')).toEqual({
      ok: false,
      error: { code: 'not-found', path: 'schemas/main.xsd' },
    });
  });

  it('enforces ifVersion optimistic concurrency checks on write and remove', async () => {
    const fs = new MemoryFs();

    // Expecting an existing version when file does not exist -> version-conflict
    expect(await fs.write('doc.xml', utf8('<a/>'), { ifVersion: 'v1' })).toEqual({
      ok: false,
      error: {
        code: 'version-conflict',
        path: 'doc.xml',
        expectedVersion: 'v1',
      },
    });

    // Create-only with ifVersion: "" succeeds on missing file
    const created = await fs.write('doc.xml', utf8('<a/>'), { ifVersion: '' });
    expect(created.ok).toBe(true);
    if (!created.ok) {
      return;
    }

    // Create-only fails if file already exists
    expect(await fs.write('doc.xml', utf8('<b/>'), { ifVersion: '' })).toEqual({
      ok: false,
      error: {
        code: 'version-conflict',
        path: 'doc.xml',
        expectedVersion: '',
        actualVersion: created.stat.version,
      },
    });

    // Matching ifVersion succeeds and issues a new version token
    const updated = await fs.write('doc.xml', utf8('<b/>'), {
      ifVersion: created.stat.version,
    });
    expect(updated.ok).toBe(true);
    if (!updated.ok) {
      return;
    }
    expect(updated.stat.version).not.toBe(created.stat.version);

    // Stale version fails on write and remove
    expect(await fs.write('doc.xml', utf8('<c/>'), { ifVersion: created.stat.version })).toEqual({
      ok: false,
      error: {
        code: 'version-conflict',
        path: 'doc.xml',
        expectedVersion: created.stat.version,
        actualVersion: updated.stat.version,
      },
    });

    expect(await fs.remove('doc.xml', { ifVersion: created.stat.version })).toEqual({
      ok: false,
      error: {
        code: 'version-conflict',
        path: 'doc.xml',
        expectedVersion: created.stat.version,
        actualVersion: updated.stat.version,
      },
    });

    expect(await fs.remove('doc.xml', { ifVersion: updated.stat.version })).toEqual({
      ok: true,
      removed: true,
    });
  });

  it('defensively copies Uint8Array buffers on write and read', async () => {
    const fs = new MemoryFs();
    const input = new Uint8Array([0xff, 0xfe, 0x3c, 0x00, 0x61, 0x00]); // UTF-16LE BOM bytes

    const written = await fs.write('utf16.xml', input);
    expect(written.ok).toBe(true);

    // Mutate input buffer after write
    input[2] = 0x00;

    const firstRead = await fs.read('utf16.xml');
    expect(firstRead.ok).toBe(true);
    if (!firstRead.ok) {
      return;
    }
    expect(Array.from(firstRead.bytes)).toEqual([0xff, 0xfe, 0x3c, 0x00, 0x61, 0x00]);

    // Mutate buffer returned by read
    firstRead.bytes[0] = 0x00;

    const secondRead = await fs.read('utf16.xml');
    expect(secondRead.ok).toBe(true);
    if (!secondRead.ok) {
      return;
    }
    expect(Array.from(secondRead.bytes)).toEqual([0xff, 0xfe, 0x3c, 0x00, 0x61, 0x00]);
  });

  it('unifies NFD and NFC Japanese filenames and rejects invalid paths without throwing', async () => {
    const fs = new MemoryFs();
    await fs.write('ホ\u309aケット/法令.xml', utf8('<law/>'));

    const statRes = await fs.stat('ポケット/法令.xml');
    expect(statRes.ok).toBe(true);
    if (statRes.ok) {
      expect(statRes.stat?.path).toBe('ポケット/法令.xml');
    }

    expect(await fs.write('../escape.xml', utf8('<x/>'))).toEqual({
      ok: false,
      error: {
        code: 'invalid-path',
        path: '../escape.xml',
        pathErrorCode: 'path-traversal',
      },
    });

    expect(await fs.read('CON.xml')).toEqual({
      ok: false,
      error: {
        code: 'invalid-path',
        path: 'CON.xml',
        pathErrorCode: 'windows-reserved-name',
      },
    });

    expect(await fs.list('../bad')).toEqual({
      ok: false,
      error: {
        code: 'invalid-path',
        path: '../bad',
        pathErrorCode: 'path-traversal',
      },
    });
  });
});
