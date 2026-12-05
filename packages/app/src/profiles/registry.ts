import { parseProfileManifest, type ProfileManifest } from '@xmlens/project';

/**
 * Profile Pack files are XMLens-authored text files under `/profiles` (`ADR-0023`). Vite turns
 * each into a lazy chunk, so nothing is fetched until a pack is used, and nothing leaves the
 * app's own origin.
 */
const PACK_FILES = import.meta.glob('../../../../profiles/*/**/*', {
  query: '?raw',
  import: 'default',
}) as Record<string, () => Promise<string>>;

const PREFIX_RE = /^.*\/profiles\//;

function relativeKey(globKey: string): string {
  return globKey.replace(PREFIX_RE, '');
}

/** Lists the bundled profile packs (manifests that fail validation are skipped). */
export async function listProfiles(): Promise<readonly ProfileManifest[]> {
  const out: ProfileManifest[] = [];
  for (const [key, load] of Object.entries(PACK_FILES)) {
    if (!relativeKey(key).endsWith('/profile.json')) {
      continue;
    }
    try {
      const parsed = parseProfileManifest(JSON.parse(await load()) as unknown);
      if (parsed.ok && relativeKey(key) === `${parsed.profile.id}/profile.json`) {
        out.push(parsed.profile);
      }
    } catch {
      // A broken manifest hides that pack only.
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

export interface ProfileFileContent {
  /** Path relative to the pack folder. */
  readonly path: string;
  readonly bytes: Uint8Array;
}

/** Loads every file named by the manifest (plus `profile.json` itself) as UTF-8 bytes. */
export async function loadProfileFiles(
  profile: ProfileManifest,
): Promise<readonly ProfileFileContent[]> {
  const encoder = new TextEncoder();
  const wanted = ['profile.json', ...profile.files.map((f) => f.path)];
  const out: ProfileFileContent[] = [];
  for (const path of wanted) {
    const loader = Object.entries(PACK_FILES).find(
      ([key]) => relativeKey(key) === `${profile.id}/${path}`,
    );
    if (!loader) {
      throw new Error(`Profile pack "${profile.id}" is missing "${path}".`);
    }
    out.push({ path, bytes: encoder.encode(await loader[1]()) });
  }
  return out;
}

/** Reads a pack file as text (used by tests and previews). */
export async function readProfileText(profile: ProfileManifest, path: string): Promise<string> {
  const entry = Object.entries(PACK_FILES).find(
    ([key]) => relativeKey(key) === `${profile.id}/${path}`,
  );
  if (!entry) {
    throw new Error(`Profile pack "${profile.id}" is missing "${path}".`);
  }
  return entry[1]();
}
