import type { FileStat, ProjectManifest } from '@xmlens/project';

/** Display role of a Project file (derived; never stored except via manifest roots/catalogs). */
export type FileKind = 'xml' | 'schema' | 'stylesheet' | 'schematron' | 'catalog' | 'other';

export interface FileRoles {
  readonly kind: FileKind;
  readonly isRoot: boolean;
  readonly isCatalog: boolean;
  /** Free-form label from `roleOverrides`, shown verbatim. */
  readonly override: string | undefined;
}

export interface ExplorerRow {
  readonly type: 'folder' | 'file';
  /** Full Project path (folder paths have no trailing slash). */
  readonly path: string;
  readonly name: string;
  /** 1-based nesting level for `aria-level`. */
  readonly level: number;
  readonly size: number;
}

const EDITABLE_EXTENSIONS: ReadonlySet<string> = new Set([
  'xml',
  'xsd',
  'xsl',
  'xslt',
  'sch',
  'rng',
  'svg',
  'dtd',
  'ent',
  'xlf',
  'xliff',
]);

/** Final path segment. */
export function baseName(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? path : path.slice(i + 1);
}

function extensionOf(path: string): string {
  const name = baseName(path);
  const i = name.lastIndexOf('.');
  return i <= 0 ? '' : name.slice(i + 1).toLowerCase();
}

/** `true` for file types that can be decoded as text and opened in an editor tab. */
export function isOpenableInEditor(path: string): boolean {
  return EDITABLE_EXTENSIONS.has(extensionOf(path));
}

/** Infers a kind from the file name only (content is never sniffed here). */
export function inferFileKind(path: string): FileKind {
  const ext = extensionOf(path);
  const name = baseName(path).toLowerCase();
  if (ext === 'xsd') {
    return 'schema';
  }
  if (ext === 'xsl' || ext === 'xslt') {
    return 'stylesheet';
  }
  if (ext === 'sch') {
    return 'schematron';
  }
  if (ext === 'xml' && (name === 'catalog.xml' || name.endsWith('.catalog.xml'))) {
    return 'catalog';
  }
  if (ext === 'xml' || ext === 'xlf' || ext === 'xliff' || ext === 'rng' || ext === 'svg') {
    return 'xml';
  }
  return 'other';
}

/** Combines the name-based kind with manifest `roots`, `catalogs`, and `roleOverrides`. */
export function computeFileRoles(path: string, manifest: ProjectManifest): FileRoles {
  const isCatalog = manifest.catalogs.includes(path);
  const kind = isCatalog ? 'catalog' : inferFileKind(path);
  return {
    kind,
    isRoot: manifest.roots.includes(path),
    isCatalog,
    override: Object.prototype.hasOwnProperty.call(manifest.roleOverrides, path)
      ? manifest.roleOverrides[path]
      : undefined,
  };
}

/** Adds or removes `path` in `list`, keeping order stable and avoiding duplicates. */
function toggled(list: readonly string[], path: string, on: boolean): readonly string[] {
  const without = list.filter((p) => p !== path);
  return on ? [...without, path] : without;
}

export function setRoot(manifest: ProjectManifest, path: string, on: boolean): ProjectManifest {
  return { ...manifest, roots: toggled(manifest.roots, path, on) };
}

export function setCatalog(manifest: ProjectManifest, path: string, on: boolean): ProjectManifest {
  return { ...manifest, catalogs: toggled(manifest.catalogs, path, on) };
}

/** Drops every manifest reference to a removed file. */
export function forgetPath(manifest: ProjectManifest, path: string): ProjectManifest {
  const overrides = Object.fromEntries(
    Object.entries(manifest.roleOverrides).filter(([key]) => key !== path),
  );
  return {
    ...manifest,
    roots: manifest.roots.filter((p) => p !== path),
    catalogs: manifest.catalogs.filter((p) => p !== path),
    roleOverrides: overrides,
    scenarios: manifest.scenarios.filter((s) => s.input !== path && !s.resources.includes(path)),
  };
}

/**
 * Flattens file stats into depth-first explorer rows (folders before files, then locale-neutral
 * code-point order so output is deterministic). Rows under collapsed folders are omitted.
 * The manifest file is hidden: it is managed through role actions, not edited as a document.
 */
export function buildExplorerRows(
  entries: readonly FileStat[],
  collapsed: ReadonlySet<string>,
  hiddenPaths: ReadonlySet<string> = new Set(),
): readonly ExplorerRow[] {
  interface Node {
    readonly name: string;
    readonly path: string;
    readonly folders: Map<string, Node>;
    readonly files: { name: string; path: string; size: number }[];
  }
  const root: Node = { name: '', path: '', folders: new Map(), files: [] };
  for (const entry of entries) {
    if (hiddenPaths.has(entry.path)) {
      continue;
    }
    const parts = entry.path.split('/');
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i] as string;
      let next = node.folders.get(seg);
      if (!next) {
        next = {
          name: seg,
          path: node.path ? `${node.path}/${seg}` : seg,
          folders: new Map(),
          files: [],
        };
        node.folders.set(seg, next);
      }
      node = next;
    }
    node.files.push({
      name: parts[parts.length - 1] as string,
      path: entry.path,
      size: entry.size,
    });
  }

  const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  const rows: ExplorerRow[] = [];
  const walk = (node: Node, level: number): void => {
    for (const name of [...node.folders.keys()].sort(cmp)) {
      const child = node.folders.get(name) as Node;
      rows.push({ type: 'folder', path: child.path, name, level, size: 0 });
      if (!collapsed.has(child.path)) {
        walk(child, level + 1);
      }
    }
    for (const f of [...node.files].sort((a, b) => cmp(a.name, b.name))) {
      rows.push({ type: 'file', path: f.path, name: f.name, level, size: f.size });
    }
  };
  walk(root, 1);
  return rows;
}

/** Cheap collision-resistant-enough id for a locally created Project. */
export function generateProjectId(
  now: number = Date.now(),
  random: () => number = Math.random,
): string {
  return `p-${now.toString(36)}-${Math.floor(random() * 0x100000000)
    .toString(36)
    .padStart(6, '0')}`;
}
