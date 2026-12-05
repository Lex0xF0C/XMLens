import {
  normalizeProjectPath,
  type FileStat,
  type FsError,
  type FsResult,
  type ProjectFileSystem,
  type RemoveOptions,
  type WriteOptions,
} from '@xmlens/project';

/**
 * File System Access API adapter (`ADR-0008`, `ADR-0024`). Only the members XMLens uses are
 * declared, so the adapter can be unit-tested with an in-memory fake and the app still builds
 * where the DOM typings lack the API. Chromium only; other browsers keep IndexedDB + import.
 */
export interface FsaFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }>;
}

export interface FsaDirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  entries(): AsyncIterable<readonly [string, FsaFileHandle | FsaDirectoryHandle]>;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<FsaDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FsaFileHandle>;
  removeEntry(name: string): Promise<void>;
  queryPermission?(descriptor: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?(descriptor: { mode: 'readwrite' }): Promise<'granted' | 'denied' | 'prompt'>;
}

/** Folders that are never listed (VCS metadata and dependency trees, as in `planImport`). */
const SKIPPED_DIRECTORIES: ReadonlySet<string> = new Set(['.git', '.svn', '.hg', 'node_modules']);
export const FSA_MAX_DEPTH = 32;
export const FSA_MAX_FILES = 20_000;

function notFound(path: string): { ok: false; error: FsError } {
  return { ok: false, error: { code: 'not-found', path } };
}

function ioError(path: string, cause: unknown): { ok: false; error: FsError } {
  return {
    ok: false,
    error: {
      code: 'io-error',
      path,
      detail: cause instanceof Error ? cause.message : String(cause),
    },
  };
}

function isNotFound(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'NotFoundError'
  );
}

/** Version token for optimistic concurrency: changes whenever the file is modified on disk. */
function versionOf(file: File): string {
  return `${file.lastModified}-${file.size}`;
}

/** `ProjectFileSystem` over a user-picked directory. Paths are relative to that directory. */
export class FsaFs implements ProjectFileSystem {
  constructor(readonly root: FsaDirectoryHandle) {}

  private async directoryFor(
    segments: readonly string[],
    create: boolean,
  ): Promise<FsaDirectoryHandle> {
    let dir = this.root;
    for (const segment of segments) {
      dir = await dir.getDirectoryHandle(segment, { create });
    }
    return dir;
  }

  private async fileHandle(path: string, create: boolean): Promise<FsaFileHandle> {
    const segments = path.split('/');
    const name = segments.pop() as string;
    const dir = await this.directoryFor(segments, create);
    return dir.getFileHandle(name, { create });
  }

  async stat(path: string): Promise<FsResult<{ readonly stat: FileStat | null }>> {
    const n = normalizeProjectPath(path);
    if (!n.ok) return { ok: false, error: { code: 'invalid-path', path, pathErrorCode: n.code } };
    try {
      const file = await (await this.fileHandle(n.path, false)).getFile();
      return { ok: true, stat: { path: n.path, size: file.size, version: versionOf(file) } };
    } catch (e) {
      return isNotFound(e) || isTypeMismatch(e) ? { ok: true, stat: null } : ioError(n.path, e);
    }
  }

  async list(prefix?: string): Promise<FsResult<{ readonly entries: readonly FileStat[] }>> {
    let start = '';
    if (prefix !== undefined && prefix !== '') {
      const n = normalizeProjectPath(prefix);
      if (!n.ok) {
        return { ok: false, error: { code: 'invalid-path', path: prefix, pathErrorCode: n.code } };
      }
      start = n.path;
    }
    const entries: FileStat[] = [];
    const walk = async (dir: FsaDirectoryHandle, base: string, depth: number): Promise<void> => {
      for await (const [name, handle] of dir.entries()) {
        if (entries.length >= FSA_MAX_FILES) return;
        const path = base === '' ? name : `${base}/${name}`;
        if (handle.kind === 'directory') {
          if (depth < FSA_MAX_DEPTH && !SKIPPED_DIRECTORIES.has(name)) {
            await walk(handle, path, depth + 1);
          }
          continue;
        }
        // Names that the path normalizer rejects cannot be addressed, so they are not listed.
        const normalized = normalizeProjectPath(path);
        if (!normalized.ok || normalized.path !== path) continue;
        const file = await handle.getFile();
        entries.push({ path, size: file.size, version: versionOf(file) });
      }
    };
    try {
      const startDir = start === '' ? this.root : await this.directoryFor(start.split('/'), false);
      await walk(startDir, start, start === '' ? 0 : start.split('/').length);
    } catch (e) {
      if (isNotFound(e)) return { ok: true, entries: [] };
      return ioError(start, e);
    }
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return { ok: true, entries };
  }

  async read(
    path: string,
  ): Promise<FsResult<{ readonly bytes: Uint8Array; readonly stat: FileStat }>> {
    const n = normalizeProjectPath(path);
    if (!n.ok) return { ok: false, error: { code: 'invalid-path', path, pathErrorCode: n.code } };
    try {
      const file = await (await this.fileHandle(n.path, false)).getFile();
      const bytes = new Uint8Array(await file.arrayBuffer());
      return {
        ok: true,
        bytes,
        stat: { path: n.path, size: bytes.length, version: versionOf(file) },
      };
    } catch (e) {
      return isNotFound(e) || isTypeMismatch(e) ? notFound(n.path) : ioError(n.path, e);
    }
  }

  async write(
    path: string,
    bytes: Uint8Array,
    opts?: WriteOptions,
  ): Promise<FsResult<{ readonly stat: FileStat }>> {
    const n = normalizeProjectPath(path);
    if (!n.ok) return { ok: false, error: { code: 'invalid-path', path, pathErrorCode: n.code } };
    try {
      if (opts?.ifVersion !== undefined) {
        const current = await this.stat(n.path);
        if (!current.ok) return current;
        const actual = current.stat?.version ?? '';
        if (actual !== opts.ifVersion) {
          return {
            ok: false,
            error: {
              code: 'version-conflict',
              path: n.path,
              expectedVersion: opts.ifVersion,
              actualVersion: actual,
            },
          };
        }
      }
      const handle = await this.fileHandle(n.path, true);
      const writable = await handle.createWritable();
      await writable.write(bytes);
      await writable.close();
      const file = await handle.getFile();
      return { ok: true, stat: { path: n.path, size: file.size, version: versionOf(file) } };
    } catch (e) {
      return ioError(n.path, e);
    }
  }

  async remove(path: string, opts?: RemoveOptions): Promise<FsResult<{ readonly removed: true }>> {
    const n = normalizeProjectPath(path);
    if (!n.ok) return { ok: false, error: { code: 'invalid-path', path, pathErrorCode: n.code } };
    try {
      if (opts?.ifVersion !== undefined) {
        const current = await this.stat(n.path);
        if (!current.ok) return current;
        if (current.stat === null) return notFound(n.path);
        if (current.stat.version !== opts.ifVersion) {
          return {
            ok: false,
            error: {
              code: 'version-conflict',
              path: n.path,
              expectedVersion: opts.ifVersion,
              actualVersion: current.stat.version,
            },
          };
        }
      }
      const segments = n.path.split('/');
      const name = segments.pop() as string;
      const dir = await this.directoryFor(segments, false);
      await dir.removeEntry(name);
      return { ok: true, removed: true };
    } catch (e) {
      return isNotFound(e) ? notFound(n.path) : ioError(n.path, e);
    }
  }
}

function isTypeMismatch(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { name?: unknown }).name === 'TypeMismatchError'
  );
}

/** `true` when the browser can show a directory picker (Chromium). */
export function isFsaSupported(): boolean {
  return typeof window !== 'undefined' && 'showDirectoryPicker' in window;
}

/** Shows the picker; resolves `null` when the user cancels. */
export async function pickDirectory(): Promise<FsaDirectoryHandle | null> {
  const picker = (
    window as unknown as {
      showDirectoryPicker(options: { mode: 'readwrite' }): Promise<FsaDirectoryHandle>;
    }
  ).showDirectoryPicker;
  try {
    return await picker.call(window, { mode: 'readwrite' });
  } catch (e) {
    if (typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError') {
      return null;
    }
    throw e;
  }
}

/** Permission state of a stored handle; `requestPermission` needs a user gesture. */
export async function ensureReadWrite(
  handle: FsaDirectoryHandle,
  interactive: boolean,
): Promise<boolean> {
  if (!handle.queryPermission) return true;
  if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
  if (!interactive || !handle.requestPermission) return false;
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** Stand-in while a folder Project's permission has not been (re)granted: lists nothing. */
export class UnavailableFs implements ProjectFileSystem {
  private fail(path: string): { ok: false; error: FsError } {
    return { ok: false, error: { code: 'io-error', path, detail: 'permission-required' } };
  }
  async stat(path: string): Promise<FsResult<{ readonly stat: FileStat | null }>> {
    return this.fail(path);
  }
  async list(): Promise<FsResult<{ readonly entries: readonly FileStat[] }>> {
    return { ok: true, entries: [] };
  }
  async read(
    path: string,
  ): Promise<FsResult<{ readonly bytes: Uint8Array; readonly stat: FileStat }>> {
    return this.fail(path);
  }
  async write(path: string): Promise<FsResult<{ readonly stat: FileStat }>> {
    return this.fail(path);
  }
  async remove(path: string): Promise<FsResult<{ readonly removed: true }>> {
    return this.fail(path);
  }
}
