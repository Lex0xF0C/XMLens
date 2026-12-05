import { normalizeProjectPath, type ProjectPathErrorCode } from './projectPath';

/**
 * Metadata for a file stored in a `ProjectFileSystem`.
 */
export interface FileStat {
  readonly path: string;
  readonly size: number;
  readonly version: string;
}

export type FsErrorCode = 'not-found' | 'version-conflict' | 'invalid-path' | 'io-error';

export interface FsError {
  readonly code: FsErrorCode;
  readonly path: string;
  readonly pathErrorCode?: ProjectPathErrorCode;
  readonly expectedVersion?: string;
  readonly actualVersion?: string;
  readonly detail?: string;
}

export type FsResult<T extends object> =
  | ({ readonly ok: true } & T)
  | {
      readonly ok: false;
      readonly error: FsError;
    };

export interface WriteOptions {
  /**
   * Optimistic concurrency token. When supplied, `write` fails with `version-conflict`
   * unless the existing entry's version matches (or `""` when expecting a new file).
   */
  readonly ifVersion?: string;
}

export interface RemoveOptions {
  /**
   * Optimistic concurrency token. When supplied, `remove` fails with `version-conflict`
   * if the stored file's version does not match.
   */
  readonly ifVersion?: string;
}

/**
 * Storage-agnostic async virtual filesystem boundary for XML Projects (`ADR-0008` §5).
 *
 * Implementations store raw `Uint8Array` bytes without decoding XML strings so declared
 * encodings remain intact, and report expected failures via typed `FsResult` values.
 */
export interface ProjectFileSystem {
  stat(path: string): Promise<FsResult<{ readonly stat: FileStat | null }>>;
  list(prefix?: string): Promise<FsResult<{ readonly entries: readonly FileStat[] }>>;
  read(path: string): Promise<FsResult<{ readonly bytes: Uint8Array; readonly stat: FileStat }>>;
  write(
    path: string,
    bytes: Uint8Array,
    opts?: WriteOptions,
  ): Promise<FsResult<{ readonly stat: FileStat }>>;
  remove(path: string, opts?: RemoveOptions): Promise<FsResult<{ readonly removed: true }>>;
}

interface MemoryFileRecord {
  readonly bytes: Uint8Array;
  readonly stat: FileStat;
}

function compareLexicographic(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  if (a > b) {
    return 1;
  }
  return 0;
}

function invalidPathError(input: string, pathErrorCode: ProjectPathErrorCode): FsError {
  return {
    code: 'invalid-path',
    path: input,
    pathErrorCode,
  };
}

/**
 * Pure ES2022 in-memory `ProjectFileSystem` implementation for testing and headless execution.
 *
 * Normalizes every path via `normalizeProjectPath` and performs defensive `Uint8Array` copies
 * on both `write` and `read` so caller mutations cannot corrupt stored bytes.
 */
export class MemoryFs implements ProjectFileSystem {
  private readonly files = new Map<string, MemoryFileRecord>();
  private versionCounter = 0;

  async stat(path: string): Promise<FsResult<{ readonly stat: FileStat | null }>> {
    const normalized = normalizeProjectPath(path);
    if (!normalized.ok) {
      return { ok: false, error: invalidPathError(path, normalized.code) };
    }

    const record = this.files.get(normalized.path);
    return {
      ok: true,
      stat: record ? { ...record.stat } : null,
    };
  }

  async list(prefix?: string): Promise<FsResult<{ readonly entries: readonly FileStat[] }>> {
    let normalizedPrefix: string | undefined;
    if (prefix !== undefined && prefix !== '') {
      const normalized = normalizeProjectPath(prefix);
      if (!normalized.ok) {
        return { ok: false, error: invalidPathError(prefix, normalized.code) };
      }
      normalizedPrefix = normalized.path;
    }

    const matched: FileStat[] = [];
    for (const record of this.files.values()) {
      if (
        normalizedPrefix === undefined ||
        record.stat.path === normalizedPrefix ||
        record.stat.path.startsWith(normalizedPrefix + '/')
      ) {
        matched.push({ ...record.stat });
      }
    }

    matched.sort((a, b) => compareLexicographic(a.path, b.path));
    return { ok: true, entries: matched };
  }

  async read(
    path: string,
  ): Promise<FsResult<{ readonly bytes: Uint8Array; readonly stat: FileStat }>> {
    const normalized = normalizeProjectPath(path);
    if (!normalized.ok) {
      return { ok: false, error: invalidPathError(path, normalized.code) };
    }

    const record = this.files.get(normalized.path);
    if (!record) {
      return {
        ok: false,
        error: { code: 'not-found', path: normalized.path },
      };
    }

    return {
      ok: true,
      bytes: new Uint8Array(record.bytes),
      stat: { ...record.stat },
    };
  }

  async write(
    path: string,
    bytes: Uint8Array,
    opts?: WriteOptions,
  ): Promise<FsResult<{ readonly stat: FileStat }>> {
    const normalized = normalizeProjectPath(path);
    if (!normalized.ok) {
      return { ok: false, error: invalidPathError(path, normalized.code) };
    }

    const existing = this.files.get(normalized.path);
    if (opts?.ifVersion !== undefined) {
      if (existing === undefined) {
        if (opts.ifVersion !== '') {
          return {
            ok: false,
            error: {
              code: 'version-conflict',
              path: normalized.path,
              expectedVersion: opts.ifVersion,
            },
          };
        }
      } else if (existing.stat.version !== opts.ifVersion) {
        return {
          ok: false,
          error: {
            code: 'version-conflict',
            path: normalized.path,
            expectedVersion: opts.ifVersion,
            actualVersion: existing.stat.version,
          },
        };
      }
    }

    this.versionCounter += 1;
    const storedBytes = new Uint8Array(bytes);
    const stat: FileStat = {
      path: normalized.path,
      size: storedBytes.byteLength,
      version: `v${this.versionCounter}`,
    };

    this.files.set(normalized.path, { bytes: storedBytes, stat });
    return { ok: true, stat: { ...stat } };
  }

  async remove(path: string, opts?: RemoveOptions): Promise<FsResult<{ readonly removed: true }>> {
    const normalized = normalizeProjectPath(path);
    if (!normalized.ok) {
      return { ok: false, error: invalidPathError(path, normalized.code) };
    }

    const existing = this.files.get(normalized.path);
    if (!existing) {
      return {
        ok: false,
        error: { code: 'not-found', path: normalized.path },
      };
    }

    if (opts?.ifVersion !== undefined && existing.stat.version !== opts.ifVersion) {
      return {
        ok: false,
        error: {
          code: 'version-conflict',
          path: normalized.path,
          expectedVersion: opts.ifVersion,
          actualVersion: existing.stat.version,
        },
      };
    }

    this.files.delete(normalized.path);
    return { ok: true, removed: true };
  }
}
