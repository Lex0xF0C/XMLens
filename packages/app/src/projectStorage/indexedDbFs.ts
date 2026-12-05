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
 * IndexedDB-backed `ProjectFileSystem` (`ADR-0008` §5). Lives in `packages/app` so that
 * `@xmlens/project` stays DOM-free. Engines and Workers never open this database; they receive
 * `ResourceBundle` snapshots instead (`AGENTS.md` §4.2.8).
 *
 * Layout: one database, three object stores.
 *  - `projects`: `{ id, name, createdAt }` registry.
 *  - `files`: `{ projectId, path, bytes, size, version }`, keyed by `[projectId, path]`.
 *  - `counters`: per-project monotonic version counter, so a version token is never reused
 *    after delete + recreate (avoids ABA with `ifVersion`).
 */
export const PROJECT_DB_NAME = 'xmlens-projects';
const DB_VERSION = 2;
const STORE_PROJECTS = 'projects';
const STORE_FILES = 'files';
const STORE_COUNTERS = 'counters';
const STORE_HANDLES = 'handles';

interface FileRecord {
  readonly projectId: string;
  readonly path: string;
  readonly bytes: Uint8Array;
  readonly size: number;
  readonly version: string;
}

export interface ProjectInfo {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  /** `'fsa'` Projects live in a user-picked folder (File System Access API), not in IndexedDB. */
  readonly storage?: 'fsa';
}

/** Subset of `IDBFactory` used here, injectable for tests. */
export type IdbFactoryLike = Pick<IDBFactory, 'open' | 'deleteDatabase'>;

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = (): void => resolve(request.result);
    request.onerror = (): void => reject(request.error ?? new Error('IndexedDB request failed'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = (): void => resolve();
    tx.onerror = (): void => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = (): void => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

/** Opens (and upgrades) the Project database. */
export function openProjectDb(factory: IdbFactoryLike = indexedDB): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(PROJECT_DB_NAME, DB_VERSION);
    request.onupgradeneeded = (): void => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_FILES)) {
        db.createObjectStore(STORE_FILES, { keyPath: ['projectId', 'path'] });
      }
      if (!db.objectStoreNames.contains(STORE_COUNTERS)) {
        db.createObjectStore(STORE_COUNTERS);
      }
      if (!db.objectStoreNames.contains(STORE_HANDLES)) {
        db.createObjectStore(STORE_HANDLES);
      }
    };
    request.onsuccess = (): void => resolve(request.result);
    request.onerror = (): void => reject(request.error ?? new Error('IndexedDB open failed'));
    request.onblocked = (): void => reject(new Error('IndexedDB open blocked'));
  });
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

function invalidPath(path: string, code: FsError['pathErrorCode']): { ok: false; error: FsError } {
  return code === undefined
    ? { ok: false, error: { code: 'invalid-path', path } }
    : { ok: false, error: { code: 'invalid-path', path, pathErrorCode: code } };
}

function toStat(record: FileRecord): FileStat {
  return { path: record.path, size: record.size, version: record.version };
}

/** `ProjectFileSystem` for a single Project stored in IndexedDB. */
export class IndexedDbFs implements ProjectFileSystem {
  constructor(
    private readonly db: IDBDatabase,
    private readonly projectId: string,
  ) {}

  private key(path: string): [string, string] {
    return [this.projectId, path];
  }

  async stat(path: string): Promise<FsResult<{ readonly stat: FileStat | null }>> {
    const n = normalizeProjectPath(path);
    if (!n.ok) return invalidPath(path, n.code);
    try {
      const tx = this.db.transaction(STORE_FILES, 'readonly');
      const record = (await requestToPromise(tx.objectStore(STORE_FILES).get(this.key(n.path)))) as
        FileRecord | undefined;
      return { ok: true, stat: record ? toStat(record) : null };
    } catch (e) {
      return ioError(n.path, e);
    }
  }

  async list(prefix?: string): Promise<FsResult<{ readonly entries: readonly FileStat[] }>> {
    let normalizedPrefix: string | undefined;
    if (prefix !== undefined && prefix !== '') {
      const n = normalizeProjectPath(prefix);
      if (!n.ok) return invalidPath(prefix, n.code);
      normalizedPrefix = n.path;
    }
    try {
      const tx = this.db.transaction(STORE_FILES, 'readonly');
      const range = IDBKeyRange.bound([this.projectId, ''], [this.projectId, '\uffff']);
      const records = (await requestToPromise(
        tx.objectStore(STORE_FILES).getAll(range),
      )) as FileRecord[];
      const entries = records
        .filter(
          (r) =>
            normalizedPrefix === undefined ||
            r.path === normalizedPrefix ||
            r.path.startsWith(normalizedPrefix + '/'),
        )
        .map(toStat)
        .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      return { ok: true, entries };
    } catch (e) {
      return ioError(prefix ?? '', e);
    }
  }

  async read(
    path: string,
  ): Promise<FsResult<{ readonly bytes: Uint8Array; readonly stat: FileStat }>> {
    const n = normalizeProjectPath(path);
    if (!n.ok) return invalidPath(path, n.code);
    try {
      const tx = this.db.transaction(STORE_FILES, 'readonly');
      const record = (await requestToPromise(tx.objectStore(STORE_FILES).get(this.key(n.path)))) as
        FileRecord | undefined;
      if (!record) return { ok: false, error: { code: 'not-found', path: n.path } };
      return { ok: true, bytes: new Uint8Array(record.bytes), stat: toStat(record) };
    } catch (e) {
      return ioError(n.path, e);
    }
  }

  async write(
    path: string,
    bytes: Uint8Array,
    opts?: WriteOptions,
  ): Promise<FsResult<{ readonly stat: FileStat }>> {
    const n = normalizeProjectPath(path);
    if (!n.ok) return invalidPath(path, n.code);
    try {
      const tx = this.db.transaction([STORE_FILES, STORE_COUNTERS], 'readwrite');
      const done = transactionDone(tx);
      const files = tx.objectStore(STORE_FILES);
      const counters = tx.objectStore(STORE_COUNTERS);
      const existing = (await requestToPromise(files.get(this.key(n.path)))) as
        FileRecord | undefined;

      if (opts?.ifVersion !== undefined) {
        const actual = existing?.version ?? '';
        if (actual !== opts.ifVersion) {
          tx.abort();
          await done.catch(() => undefined);
          const error: FsError =
            existing === undefined
              ? { code: 'version-conflict', path: n.path, expectedVersion: opts.ifVersion }
              : {
                  code: 'version-conflict',
                  path: n.path,
                  expectedVersion: opts.ifVersion,
                  actualVersion: actual,
                };
          return { ok: false, error };
        }
      }

      const counter =
        ((await requestToPromise(counters.get(this.projectId))) as number | undefined) ?? 0;
      const next = counter + 1;
      counters.put(next, this.projectId);
      const stored = new Uint8Array(bytes);
      const record: FileRecord = {
        projectId: this.projectId,
        path: n.path,
        bytes: stored,
        size: stored.byteLength,
        version: `v${next}`,
      };
      files.put(record);
      await done;
      return { ok: true, stat: toStat(record) };
    } catch (e) {
      return ioError(n.path, e);
    }
  }

  async remove(path: string, opts?: RemoveOptions): Promise<FsResult<{ readonly removed: true }>> {
    const n = normalizeProjectPath(path);
    if (!n.ok) return invalidPath(path, n.code);
    try {
      const tx = this.db.transaction(STORE_FILES, 'readwrite');
      const done = transactionDone(tx);
      const files = tx.objectStore(STORE_FILES);
      const existing = (await requestToPromise(files.get(this.key(n.path)))) as
        FileRecord | undefined;
      if (!existing) {
        tx.abort();
        await done.catch(() => undefined);
        return { ok: false, error: { code: 'not-found', path: n.path } };
      }
      if (opts?.ifVersion !== undefined && existing.version !== opts.ifVersion) {
        tx.abort();
        await done.catch(() => undefined);
        return {
          ok: false,
          error: {
            code: 'version-conflict',
            path: n.path,
            expectedVersion: opts.ifVersion,
            actualVersion: existing.version,
          },
        };
      }
      files.delete(this.key(n.path));
      await done;
      return { ok: true, removed: true };
    } catch (e) {
      return ioError(n.path, e);
    }
  }
}

/** Lists registered Projects, newest first. */
export async function listProjects(db: IDBDatabase): Promise<ProjectInfo[]> {
  const tx = db.transaction(STORE_PROJECTS, 'readonly');
  const all = (await requestToPromise(tx.objectStore(STORE_PROJECTS).getAll())) as ProjectInfo[];
  return all.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? -1 : 1));
}

/** Registers a Project (idempotent on `id`). */
export async function createProject(db: IDBDatabase, info: ProjectInfo): Promise<void> {
  const tx = db.transaction(STORE_PROJECTS, 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore(STORE_PROJECTS).put(
    info.storage === undefined
      ? { id: info.id, name: info.name, createdAt: info.createdAt }
      : { id: info.id, name: info.name, createdAt: info.createdAt, storage: info.storage },
  );
  await done;
}

/** Deletes a Project registration and all of its files and counter. */
export async function deleteProject(db: IDBDatabase, projectId: string): Promise<void> {
  const tx = db.transaction(
    [STORE_PROJECTS, STORE_FILES, STORE_COUNTERS, STORE_HANDLES],
    'readwrite',
  );
  const done = transactionDone(tx);
  tx.objectStore(STORE_PROJECTS).delete(projectId);
  tx.objectStore(STORE_FILES).delete(IDBKeyRange.bound([projectId, ''], [projectId, '\uffff']));
  tx.objectStore(STORE_COUNTERS).delete(projectId);
  tx.objectStore(STORE_HANDLES).delete(projectId);
  await done;
}

/** Remembers a picked directory handle (structured-cloneable) for an `'fsa'` Project. */
export async function saveDirectoryHandle(
  db: IDBDatabase,
  projectId: string,
  handle: unknown,
): Promise<void> {
  const tx = db.transaction(STORE_HANDLES, 'readwrite');
  const done = transactionDone(tx);
  tx.objectStore(STORE_HANDLES).put(handle, projectId);
  await done;
}

export async function loadDirectoryHandle(
  db: IDBDatabase,
  projectId: string,
): Promise<unknown | undefined> {
  const tx = db.transaction(STORE_HANDLES, 'readonly');
  return requestToPromise(tx.objectStore(STORE_HANDLES).get(projectId));
}

/**
 * Asks the browser to keep storage from being evicted. Best-effort; never throws.
 * Must be called from an explicit user action.
 */
export async function requestPersistentStorage(
  storage: Pick<StorageManager, 'persist'> | undefined = typeof navigator === 'undefined'
    ? undefined
    : navigator.storage,
): Promise<boolean> {
  try {
    return storage ? await storage.persist() : false;
  } catch {
    return false;
  }
}
