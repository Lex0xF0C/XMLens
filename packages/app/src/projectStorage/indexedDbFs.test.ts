import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { createEmptyManifest, loadProjectManifest, saveProjectManifest } from '@xmlens/project';
import {
  createProject,
  deleteProject,
  IndexedDbFs,
  listProjects,
  openProjectDb,
  requestPersistentStorage,
} from './indexedDbFs';

const bytes = (...n: number[]): Uint8Array => new Uint8Array(n);

let db: IDBDatabase;
beforeEach(async () => {
  db = await openProjectDb(new IDBFactory());
});

describe('IndexedDbFs', () => {
  it('writes, stats, reads, lists, and removes with normalized paths', async () => {
    const fs = new IndexedDbFs(db, 'p1');
    expect(await fs.stat('a.xml')).toEqual({ ok: true, stat: null });

    const w = await fs.write('docs\\./日本語.xml', bytes(1, 2, 3));
    expect(w.ok && w.stat).toEqual({ path: 'docs/日本語.xml', size: 3, version: 'v1' });
    await fs.write('docs/b.xml', bytes(9));
    await fs.write('other.xml', bytes(7));

    const r = await fs.read('docs/日本語.xml');
    expect(r.ok && Array.from(r.bytes)).toEqual([1, 2, 3]);

    const list = await fs.list('docs');
    expect(list.ok && list.entries.map((e) => e.path)).toEqual(['docs/b.xml', 'docs/日本語.xml']);
    const all = await fs.list();
    expect(all.ok && all.entries).toHaveLength(3);

    expect((await fs.remove('other.xml')).ok).toBe(true);
    const gone = await fs.read('other.xml');
    expect(!gone.ok && gone.error.code).toBe('not-found');
    const again = await fs.remove('other.xml');
    expect(!again.ok && again.error.code).toBe('not-found');
  });

  it('rejects invalid paths', async () => {
    const fs = new IndexedDbFs(db, 'p1');
    const r = await fs.write('../x', bytes(1));
    expect(!r.ok && r.error.code).toBe('invalid-path');
    const s = await fs.stat('C:\\x');
    expect(!s.ok && s.error.pathErrorCode).toBe('windows-drive');
  });

  it('enforces ifVersion on write and remove, and never reuses version tokens', async () => {
    const fs = new IndexedDbFs(db, 'p1');
    const created = await fs.write('a.xml', bytes(1), { ifVersion: '' });
    expect(created.ok).toBe(true);
    const dup = await fs.write('a.xml', bytes(2), { ifVersion: '' });
    expect(!dup.ok && dup.error.code).toBe('version-conflict');
    const wrong = await fs.write('a.xml', bytes(2), { ifVersion: 'v99' });
    expect(!wrong.ok && wrong.error.actualVersion).toBe('v1');
    const missing = await fs.write('nope.xml', bytes(2), { ifVersion: 'v1' });
    expect(!missing.ok && missing.error.code).toBe('version-conflict');

    // failed writes must not consume counter or change data
    const still = await fs.read('a.xml');
    expect(still.ok && Array.from(still.bytes)).toEqual([1]);

    const rmWrong = await fs.remove('a.xml', { ifVersion: 'v9' });
    expect(!rmWrong.ok && rmWrong.error.code).toBe('version-conflict');
    expect((await fs.remove('a.xml', { ifVersion: 'v1' })).ok).toBe(true);
    const recreated = await fs.write('a.xml', bytes(3));
    expect(recreated.ok && recreated.stat.version).toBe('v2');
  });

  it('isolates projects and copies bytes defensively', async () => {
    const a = new IndexedDbFs(db, 'a');
    const b = new IndexedDbFs(db, 'b');
    const input = bytes(1, 2);
    await a.write('x.xml', input);
    input[0] = 99;
    const r = await a.read('x.xml');
    expect(r.ok && Array.from(r.bytes)).toEqual([1, 2]);
    const list = await b.list();
    expect(list.ok && list.entries).toEqual([]);
    expect((await b.read('x.xml')).ok).toBe(false);
  });

  it('persists the manifest through the shared project helpers', async () => {
    const fs = new IndexedDbFs(db, 'p1');
    const saved = await saveProjectManifest(fs, { ...createEmptyManifest('n'), roots: ['a.xml'] });
    expect(saved.ok).toBe(true);
    const loaded = await loadProjectManifest(fs);
    expect(loaded.ok && loaded.manifest.roots).toEqual(['a.xml']);
  });

  it('registers and deletes projects with their files', async () => {
    await createProject(db, { id: 'old', name: 'Old', createdAt: 1 });
    await createProject(db, { id: 'new', name: 'New', createdAt: 2 });
    expect((await listProjects(db)).map((p) => p.id)).toEqual(['new', 'old']);
    const fs = new IndexedDbFs(db, 'old');
    await fs.write('a.xml', bytes(1));
    await deleteProject(db, 'old');
    expect((await listProjects(db)).map((p) => p.id)).toEqual(['new']);
    const list = await fs.list();
    expect(list.ok && list.entries).toEqual([]);
    const reborn = await fs.write('a.xml', bytes(1));
    expect(reborn.ok && reborn.stat.version).toBe('v1');
  });
});

describe('requestPersistentStorage', () => {
  it('is best-effort', async () => {
    expect(await requestPersistentStorage(undefined)).toBe(false);
    expect(await requestPersistentStorage({ persist: async () => true })).toBe(true);
    expect(
      await requestPersistentStorage({
        persist: async () => {
          throw new Error('x');
        },
      }),
    ).toBe(false);
  });
});
