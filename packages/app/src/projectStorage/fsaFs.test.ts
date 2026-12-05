import { describe, expect, it } from 'vitest';
import { FsaFs, type FsaDirectoryHandle, type FsaFileHandle } from './fsaFs';

class FakeFile implements FsaFileHandle {
  readonly kind = 'file' as const;
  data: Uint8Array = new Uint8Array();
  modified = 1;
  constructor(readonly name: string) {}
  async getFile(): Promise<File> {
    return new File([this.data as BlobPart], this.name, { lastModified: this.modified });
  }
  async createWritable() {
    const chunks: Uint8Array[] = [];
    return {
      write: async (d: Uint8Array): Promise<void> => void chunks.push(d),
      close: async (): Promise<void> => {
        this.data = chunks[0] ?? new Uint8Array();
        this.modified += 1;
      },
    };
  }
}

class FakeDir implements FsaDirectoryHandle {
  readonly kind = 'directory' as const;
  readonly children = new Map<string, FakeFile | FakeDir>();
  constructor(readonly name: string) {}
  async *entries() {
    for (const e of this.children) yield e as readonly [string, FakeFile | FakeDir];
  }
  async getDirectoryHandle(name: string, o?: { create?: boolean }) {
    let c = this.children.get(name);
    if (!c && o?.create) this.children.set(name, (c = new FakeDir(name)));
    if (!c) throw Object.assign(new Error('nf'), { name: 'NotFoundError' });
    if (c.kind !== 'directory') throw Object.assign(new Error('tm'), { name: 'TypeMismatchError' });
    return c;
  }
  async getFileHandle(name: string, o?: { create?: boolean }) {
    let c = this.children.get(name);
    if (!c && o?.create) this.children.set(name, (c = new FakeFile(name)));
    if (!c) throw Object.assign(new Error('nf'), { name: 'NotFoundError' });
    if (c.kind !== 'file') throw Object.assign(new Error('tm'), { name: 'TypeMismatchError' });
    return c;
  }
  async removeEntry(name: string) {
    if (!this.children.delete(name))
      throw Object.assign(new Error('nf'), { name: 'NotFoundError' });
  }
}

const bytes = (...n: number[]): Uint8Array => Uint8Array.from(n);

describe('FsaFs', () => {
  it('writes, reads, lists recursively, and skips ignored folders', async () => {
    const root = new FakeDir('proj');
    const fs = new FsaFs(root);
    expect((await fs.write('a.xml', bytes(60, 97, 47, 62))).ok).toBe(true);
    expect((await fs.write('sub/dir/b.xml', bytes(60, 98, 47, 62))).ok).toBe(true);
    await fs.write('.git/config', bytes(1));
    await fs.write('node_modules/x/y.xml', bytes(1));
    const listed = await fs.list();
    expect(listed.ok && listed.entries.map((e) => e.path)).toEqual(['a.xml', 'sub/dir/b.xml']);
    const read = await fs.read('sub/dir/b.xml');
    expect(read.ok && Array.from(read.bytes)).toEqual([60, 98, 47, 62]);
    const scoped = await fs.list('sub');
    expect(scoped.ok && scoped.entries.map((e) => e.path)).toEqual(['sub/dir/b.xml']);
  });

  it('reports not-found, rejects bad paths, and removes files', async () => {
    const fs = new FsaFs(new FakeDir('p'));
    expect(await fs.read('missing.xml')).toMatchObject({ ok: false, error: { code: 'not-found' } });
    expect(await fs.read('../escape.xml')).toMatchObject({
      ok: false,
      error: { code: 'invalid-path' },
    });
    expect(await fs.stat('missing.xml')).toEqual({ ok: true, stat: null });
    await fs.write('a.xml', bytes(1));
    expect(await fs.remove('a.xml')).toEqual({ ok: true, removed: true });
    expect(await fs.remove('a.xml')).toMatchObject({ ok: false, error: { code: 'not-found' } });
  });

  it('detects version conflicts when the file changed on disk', async () => {
    const root = new FakeDir('p');
    const fs = new FsaFs(root);
    const first = await fs.write('a.xml', bytes(1), { ifVersion: '' });
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    // Another program modifies the file.
    (root.children.get('a.xml') as FakeFile).modified += 5;
    expect(await fs.write('a.xml', bytes(2), { ifVersion: first.stat.version })).toMatchObject({
      ok: false,
      error: { code: 'version-conflict' },
    });
    expect(await fs.write('a.xml', bytes(2), { ifVersion: '' })).toMatchObject({
      ok: false,
      error: { code: 'version-conflict' },
    });
  });
});
