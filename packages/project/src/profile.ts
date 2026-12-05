/**
 * Profile Pack manifest (`profiles/<id>/profile.json`, `ADR-0023`).
 *
 * Pure and DOM-free. A pack ships only XMLens-authored files; schemas of third-party standards
 * are listed under `userSuppliedSchemas` so the app can tell the user which file to add.
 */

export type ProfileFileRole = 'schematron' | 'sample' | 'provenance';

export interface ProfileFile {
  /** Path relative to the pack folder, normalized with `/` separators. */
  readonly path: string;
  readonly role: ProfileFileRole;
}

export interface ProfileSchemaRequirement {
  /** File name the user should add (for example `akomantoso30.xsd`). */
  readonly fileName: string;
  /** Message key (`locales/*.json`) explaining where the file comes from. */
  readonly noteKey: string;
}

export interface ProfileManifest {
  readonly schemaVersion: 1;
  readonly id: string;
  readonly name: { readonly en: string; readonly ja: string };
  readonly standard: string;
  /** Root-element namespaces that identify documents of this profile. */
  readonly namespaces: readonly string[];
  readonly userSuppliedSchemas: readonly ProfileSchemaRequirement[];
  readonly files: readonly ProfileFile[];
}

export type ParseProfileResult =
  | { readonly ok: true; readonly profile: ProfileManifest }
  | { readonly ok: false; readonly reason: string };

const ID_RE = /^[a-z][a-z0-9-]{0,31}$/;
const ROLES: ReadonlySet<string> = new Set(['schematron', 'sample', 'provenance']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeRelativePath(path: string): boolean {
  return (
    path.length > 0 &&
    !path.startsWith('/') &&
    !path.includes('\\') &&
    !path.split('/').some((seg) => seg === '' || seg === '.' || seg === '..')
  );
}

function strings(value: unknown): readonly string[] | null {
  return Array.isArray(value) && value.every((v) => typeof v === 'string')
    ? (value as string[])
    : null;
}

/** Validates an already-parsed `profile.json` value. Never throws. */
export function parseProfileManifest(raw: unknown): ParseProfileResult {
  if (!isRecord(raw)) {
    return { ok: false, reason: 'not-an-object' };
  }
  if (raw['schemaVersion'] !== 1) {
    return { ok: false, reason: 'unsupported-schema-version' };
  }
  const id = raw['id'];
  if (typeof id !== 'string' || !ID_RE.test(id)) {
    return { ok: false, reason: 'invalid-id' };
  }
  const name = raw['name'];
  if (
    !isRecord(name) ||
    typeof name['en'] !== 'string' ||
    typeof name['ja'] !== 'string' ||
    name['en'] === '' ||
    name['ja'] === ''
  ) {
    return { ok: false, reason: 'invalid-name' };
  }
  if (typeof raw['standard'] !== 'string') {
    return { ok: false, reason: 'invalid-standard' };
  }
  const namespaces = strings(raw['namespaces']);
  if (namespaces === null) {
    return { ok: false, reason: 'invalid-namespaces' };
  }
  const schemasRaw = raw['userSuppliedSchemas'];
  if (!Array.isArray(schemasRaw)) {
    return { ok: false, reason: 'invalid-schemas' };
  }
  const userSuppliedSchemas: ProfileSchemaRequirement[] = [];
  for (const item of schemasRaw) {
    if (
      !isRecord(item) ||
      typeof item['fileName'] !== 'string' ||
      !isSafeRelativePath(item['fileName']) ||
      typeof item['noteKey'] !== 'string'
    ) {
      return { ok: false, reason: 'invalid-schemas' };
    }
    userSuppliedSchemas.push({ fileName: item['fileName'], noteKey: item['noteKey'] });
  }
  const filesRaw = raw['files'];
  if (!Array.isArray(filesRaw)) {
    return { ok: false, reason: 'invalid-files' };
  }
  const files: ProfileFile[] = [];
  const seen = new Set<string>();
  for (const item of filesRaw) {
    if (
      !isRecord(item) ||
      typeof item['path'] !== 'string' ||
      !isSafeRelativePath(item['path']) ||
      typeof item['role'] !== 'string' ||
      !ROLES.has(item['role']) ||
      seen.has(item['path'])
    ) {
      return { ok: false, reason: 'invalid-files' };
    }
    seen.add(item['path']);
    files.push({ path: item['path'], role: item['role'] as ProfileFileRole });
  }
  return {
    ok: true,
    profile: {
      schemaVersion: 1,
      id,
      name: { en: name['en'], ja: name['ja'] },
      standard: raw['standard'],
      namespaces,
      userSuppliedSchemas,
      files,
    },
  };
}

/** Returns the profiles whose namespaces include `namespaceUri` (a root element's namespace). */
export function detectProfiles(
  profiles: readonly ProfileManifest[],
  namespaceUri: string,
): readonly ProfileManifest[] {
  return profiles.filter((p) => p.namespaces.includes(namespaceUri));
}

/** Project folder that holds a copied pack, for example `profiles/akn`. */
export function profileProjectFolder(id: string): string {
  return `profiles/${id}`;
}
