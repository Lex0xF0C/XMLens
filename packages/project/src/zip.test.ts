import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { utf8 } from './testBytes';
import { crc32, DEFAULT_ZIP_LIMITS, readZip, writeZip } from './zip';

const enc = { encode: utf8 };

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(enc.encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('writeZip / readZip', () => {
  it('round-trips bytes including CJK names and is deterministic', () => {
    const files = [
      { path: 'a.xml', bytes: enc.encode('<a/>') },
      { path: '法令/第一条.xml', bytes: new Uint8Array([0xef, 0xbb, 0xbf, 60, 120, 47, 62]) },
    ];
    const zip = writeZip(files);
    expect(Array.from(writeZip(files))).toEqual(Array.from(zip));
    const read = readZip(zip);
    expect(read.ok).toBe(true);
    if (!read.ok) return;
    expect(read.entries.map((e) => e.name)).toEqual(['a.xml', '法令/第一条.xml']);
    expect(Array.from(read.entries[1]?.bytes ?? [])).toEqual(Array.from(files[1]?.bytes ?? []));
  });

  it('rejects non-zip input', () => {
    const r = readZip(enc.encode('hello, not a zip archive at all'));
    expect(r).toMatchObject({ ok: false, code: 'not-a-zip' });
  });

  it('enforces the entry-count limit before inflating', () => {
    const zip = writeZip([
      { path: 'a.xml', bytes: enc.encode('<a/>') },
      { path: 'b.xml', bytes: enc.encode('<b/>') },
    ]);
    expect(readZip(zip, { ...DEFAULT_ZIP_LIMITS, maxEntries: 1 })).toMatchObject({
      ok: false,
      code: 'too-many-entries',
    });
  });

  it('enforces per-file and total size limits on declared sizes', () => {
    const zip = writeZip([{ path: 'a.xml', bytes: new Uint8Array(100).fill(65) }]);
    expect(readZip(zip, { ...DEFAULT_ZIP_LIMITS, maxBytesPerFile: 50 })).toMatchObject({
      ok: false,
      code: 'file-too-large',
    });
    expect(readZip(zip, { ...DEFAULT_ZIP_LIMITS, maxTotalBytes: 50 })).toMatchObject({
      ok: false,
      code: 'total-too-large',
    });
  });

  it('rejects a high-ratio entry (zip bomb)', () => {
    const zip = zipSync({ 'bomb.xml': [new Uint8Array(8 * 1024 * 1024), { level: 9 }] });
    expect(readZip(zip)).toMatchObject({ ok: false, code: 'ratio-exceeded' });
  });

  it('detects a forged size header', () => {
    const zip = writeZip([{ path: 'a.xml', bytes: enc.encode('<root>0123456789</root>') }]);
    const forged = zip.slice();
    const view = new DataView(forged.buffer);
    // central directory entry: uncompressed size at +24
    let cd = -1;
    for (let i = 0; i < forged.length - 4; i += 1) {
      if (view.getUint32(i, true) === 0x02014b50) cd = i;
    }
    view.setUint32(cd + 24, 5, true);
    const r = readZip(forged);
    expect(r.ok).toBe(false);
  });

  it('detects corrupted content through CRC-32', () => {
    const zip = zipSync({ 'a.xml': [enc.encode('<a>hello world hello world</a>'), { level: 0 }] });
    const bad = zip.slice();
    const idx = Array.from(bad).findIndex((_, i) => bad[i] === 0x68 && bad[i + 1] === 0x65);
    bad[idx] = 0x48;
    expect(readZip(bad)).toMatchObject({ ok: false, code: 'crc-mismatch' });
  });

  it('keeps hostile names for the path normalizer and skips directories', () => {
    const zip = zipSync({ '../evil.xml': enc.encode('<a/>'), 'dir/': new Uint8Array(0) });
    const r = readZip(zip);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.entries.map((e) => e.name)).toEqual(['../evil.xml']);
    expect(r.directories).toBe(1);
  });
});
