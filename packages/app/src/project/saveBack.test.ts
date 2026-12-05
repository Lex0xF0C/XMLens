import { MemoryFs } from '@xmlens/project';
import { describe, expect, it } from 'vitest';
import { saveBackToProject } from './saveBack';

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('saveBackToProject', () => {
  it('creates a new file only when it does not exist', async () => {
    const fs = new MemoryFs();
    const first = await saveBackToProject(fs, 'a/b.xml', bytes('<a/>'), '');
    expect(first.ok).toBe(true);
    const again = await saveBackToProject(fs, 'a/b.xml', bytes('<b/>'), '');
    expect(again).toEqual({ ok: false, reason: 'conflict', path: 'a/b.xml' });
  });

  it('detects a stale version and allows an explicit overwrite', async () => {
    const fs = new MemoryFs();
    const first = await saveBackToProject(fs, 'x.xml', bytes('<a/>'), '');
    if (!first.ok) {
      throw new Error('setup failed');
    }
    await fs.write('x.xml', bytes('<changed/>'));
    const stale = await saveBackToProject(fs, 'x.xml', bytes('<mine/>'), first.version);
    expect(stale.ok).toBe(false);
    expect(stale.ok === false && stale.reason).toBe('conflict');
    const forced = await saveBackToProject(fs, 'x.xml', bytes('<mine/>'), undefined);
    expect(forced.ok).toBe(true);
    const read = await fs.read('x.xml');
    expect(read.ok && new TextDecoder().decode(read.bytes)).toBe('<mine/>');
  });

  it('chains versions on successive saves and rejects invalid paths', async () => {
    const fs = new MemoryFs();
    const a = await saveBackToProject(fs, 'x.xml', bytes('1'), '');
    if (!a.ok) {
      throw new Error('setup failed');
    }
    const b = await saveBackToProject(fs, 'x.xml', bytes('2'), a.version);
    expect(b.ok).toBe(true);
    const bad = await saveBackToProject(fs, '../escape.xml', bytes('x'), '');
    expect(bad.ok === false && bad.reason).toBe('invalid-path');
  });
});
