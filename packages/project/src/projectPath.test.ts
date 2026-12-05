import { describe, expect, it } from 'vitest';
import { findCaseCollisions, normalizeProjectPath } from './projectPath';

describe('normalizeProjectPath', () => {
  it('normalizes separators, dot segments, and duplicate slashes', () => {
    expect(normalizeProjectPath('schemas/legal.xsd')).toEqual({
      ok: true,
      path: 'schemas/legal.xsd',
    });
    expect(normalizeProjectPath('schemas\\common\\./types.xsd')).toEqual({
      ok: true,
      path: 'schemas/common/types.xsd',
    });
    expect(normalizeProjectPath('./a//b/./c/../d.xml')).toEqual({
      ok: true,
      path: 'a/b/d.xml',
    });
    expect(normalizeProjectPath('schemas/')).toEqual({
      ok: true,
      path: 'schemas',
    });
  });

  it('normalizes NFD Japanese paths to NFC identically', () => {
    const nfd = 'ホ\u309aケット/カ\u3099イト\u3099/法令.xml';
    const nfc = 'ポケット/ガイド/法令.xml';

    const nfdRes = normalizeProjectPath(nfd);
    const nfcRes = normalizeProjectPath(nfc);

    expect(nfdRes).toEqual({ ok: true, path: nfc });
    expect(nfcRes).toEqual({ ok: true, path: nfc });
  });

  it('rejects empty or self-cancelling paths', () => {
    expect(normalizeProjectPath('')).toEqual({
      ok: false,
      code: 'empty-path',
      input: '',
    });
    expect(normalizeProjectPath('.')).toEqual({
      ok: false,
      code: 'empty-path',
      input: '.',
    });
    expect(normalizeProjectPath('././')).toEqual({
      ok: false,
      code: 'empty-path',
      input: '././',
    });
    expect(normalizeProjectPath('a/..')).toEqual({
      ok: false,
      code: 'empty-path',
      input: 'a/..',
    });
  });

  it('rejects paths escaping the project root with ..', () => {
    expect(normalizeProjectPath('../secret.xml')).toEqual({
      ok: false,
      code: 'path-traversal',
      input: '../secret.xml',
      detail: '..',
    });
    expect(normalizeProjectPath('a/../../secret.xml')).toEqual({
      ok: false,
      code: 'path-traversal',
      input: 'a/../../secret.xml',
      detail: '..',
    });
    expect(normalizeProjectPath('..\\secret.xml')).toEqual({
      ok: false,
      code: 'path-traversal',
      input: '..\\secret.xml',
      detail: '..',
    });
  });

  it('rejects absolute paths, Windows drives, and UNC paths', () => {
    expect(normalizeProjectPath('/etc/passwd')).toEqual({
      ok: false,
      code: 'absolute-path',
      input: '/etc/passwd',
    });
    expect(normalizeProjectPath('\\root.xml')).toEqual({
      ok: false,
      code: 'absolute-path',
      input: '\\root.xml',
    });
    expect(normalizeProjectPath('C:\\schemas\\a.xsd')).toEqual({
      ok: false,
      code: 'windows-drive',
      input: 'C:\\schemas\\a.xsd',
    });
    expect(normalizeProjectPath('d:relative.xml')).toEqual({
      ok: false,
      code: 'windows-drive',
      input: 'd:relative.xml',
    });
    expect(normalizeProjectPath('\\\\server\\share\\doc.xml')).toEqual({
      ok: false,
      code: 'unc-path',
      input: '\\\\server\\share\\doc.xml',
    });
    expect(normalizeProjectPath('//server/share/doc.xml')).toEqual({
      ok: false,
      code: 'unc-path',
      input: '//server/share/doc.xml',
    });
  });

  it('rejects ASCII control characters including NUL', () => {
    expect(normalizeProjectPath('docs/a\u0000b.xml')).toEqual({
      ok: false,
      code: 'control-character',
      input: 'docs/a\u0000b.xml',
    });
    expect(normalizeProjectPath('docs/line\nbreak.xml')).toEqual({
      ok: false,
      code: 'control-character',
      input: 'docs/line\nbreak.xml',
    });
    expect(normalizeProjectPath('docs/del\u007f.xml')).toEqual({
      ok: false,
      code: 'control-character',
      input: 'docs/del\u007f.xml',
    });
  });

  it('rejects Windows reserved device names with or without extensions', () => {
    for (const reserved of ['CON', 'prn', 'Aux', 'NUL', 'COM1', 'com9', 'LPT1', 'lpt9']) {
      expect(normalizeProjectPath(reserved)).toMatchObject({
        ok: false,
        code: 'windows-reserved-name',
      });
      expect(normalizeProjectPath(`schemas/${reserved}.xsd`)).toMatchObject({
        ok: false,
        code: 'windows-reserved-name',
      });
      expect(normalizeProjectPath(`${reserved}.tar.xml/doc.xml`)).toMatchObject({
        ok: false,
        code: 'windows-reserved-name',
      });
    }

    // Non-reserved lookalikes remain valid
    expect(normalizeProjectPath('COM0.xml')).toEqual({ ok: true, path: 'COM0.xml' });
    expect(normalizeProjectPath('mycon/aux1.xml')).toEqual({ ok: true, path: 'mycon/aux1.xml' });
  });
});

describe('findCaseCollisions', () => {
  it('detects case-folded collisions while preserving distinct case-sensitive paths', () => {
    const collisions = findCaseCollisions([
      'schemas/Main.xsd',
      'schemas\\main.xsd',
      'docs/README.md',
      'Docs/readme.md',
      'unique.xml',
      'unique.xml', // exact duplicate is not a collision
      '../ignored-invalid.xml',
    ]);

    expect(collisions).toEqual([
      {
        key: 'schemas/main.xsd',
        paths: ['schemas/Main.xsd', 'schemas/main.xsd'],
      },
      {
        key: 'docs/readme.md',
        paths: ['docs/README.md', 'Docs/readme.md'],
      },
    ]);
  });

  it('normalizes NFD vs NFC before detecting case collisions', () => {
    const nfdUpper = 'か\u3099/Test.xml';
    const collisions = findCaseCollisions([nfdUpper, 'が/test.xml']);
    expect(collisions).toEqual([
      {
        key: 'が/test.xml',
        paths: ['が/Test.xml', 'が/test.xml'],
      },
    ]);
  });
});
