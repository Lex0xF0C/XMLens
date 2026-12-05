/** Writes edited bytes back into a Project with optimistic-concurrency handling. */
import {
  normalizeProjectPath,
  type FsError,
  type ProjectFileSystem,
  type ProjectPathErrorCode,
} from '@xmlens/project';

export type SaveBackResult =
  | { readonly ok: true; readonly path: string; readonly version: string }
  | { readonly ok: false; readonly reason: 'invalid-path'; readonly code: ProjectPathErrorCode }
  | { readonly ok: false; readonly reason: 'conflict'; readonly path: string }
  | { readonly ok: false; readonly reason: 'io-error'; readonly path: string };

/**
 * Saves `bytes` to `rawPath`. `expectedVersion` is the version this document last read or wrote
 * (`''` for a file that must not exist yet, `undefined` to overwrite whatever is stored). A
 * mismatch yields `conflict` instead of silently replacing a newer copy.
 */
export async function saveBackToProject(
  fs: ProjectFileSystem,
  rawPath: string,
  bytes: Uint8Array,
  expectedVersion: string | undefined,
): Promise<SaveBackResult> {
  const normalized = normalizeProjectPath(rawPath);
  if (!normalized.ok) {
    return { ok: false, reason: 'invalid-path', code: normalized.code };
  }
  const path = normalized.path;
  const written = await fs.write(
    path,
    bytes,
    expectedVersion === undefined ? undefined : { ifVersion: expectedVersion },
  );
  if (written.ok) {
    return { ok: true, path, version: written.stat.version };
  }
  const error: FsError = written.error;
  if (error.code === 'version-conflict') {
    return { ok: false, reason: 'conflict', path };
  }
  return { ok: false, reason: 'io-error', path };
}
