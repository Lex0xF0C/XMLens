import { describe, expect, it } from 'vitest';
import { detectProfiles, parseProfileManifest, profileProjectFolder } from './profile';

const valid = {
  schemaVersion: 1,
  id: 'akn',
  name: { en: 'Akoma Ntoso', ja: 'アコマ・ントソ' },
  standard: 'LegalDocML',
  namespaces: ['urn:x'],
  userSuppliedSchemas: [{ fileName: 'a.xsd', noteKey: 'profile.schemaNote.akn' }],
  files: [{ path: 'schematron/a.sch', role: 'schematron' }],
};

describe('parseProfileManifest', () => {
  it('accepts a valid manifest', () => {
    const r = parseProfileManifest(valid);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.profile.files[0]?.role).toBe('schematron');
  });

  it.each([
    ['null', null, 'not-an-object'],
    ['version', { ...valid, schemaVersion: 2 }, 'unsupported-schema-version'],
    ['id', { ...valid, id: '../x' }, 'invalid-id'],
    ['name', { ...valid, name: { en: 'x' } }, 'invalid-name'],
    ['namespaces', { ...valid, namespaces: [1] }, 'invalid-namespaces'],
    [
      'schema path',
      { ...valid, userSuppliedSchemas: [{ fileName: '../a.xsd', noteKey: 'k' }] },
      'invalid-schemas',
    ],
    ['file path', { ...valid, files: [{ path: '../evil', role: 'sample' }] }, 'invalid-files'],
    ['role', { ...valid, files: [{ path: 'a', role: 'script' }] }, 'invalid-files'],
    [
      'duplicate',
      {
        ...valid,
        files: [
          { path: 'a', role: 'sample' },
          { path: 'a', role: 'sample' },
        ],
      },
      'invalid-files',
    ],
  ])('rejects %s', (_label, input, reason) => {
    expect(parseProfileManifest(input)).toEqual({ ok: false, reason });
  });
});

describe('detectProfiles', () => {
  it('matches by root namespace', () => {
    const r = parseProfileManifest(valid);
    if (!r.ok) throw new Error('fixture');
    expect(detectProfiles([r.profile], 'urn:x')).toHaveLength(1);
    expect(detectProfiles([r.profile], 'urn:y')).toHaveLength(0);
    expect(profileProjectFolder('akn')).toBe('profiles/akn');
  });
});
