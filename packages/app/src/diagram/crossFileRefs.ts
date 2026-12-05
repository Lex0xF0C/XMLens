import { buildReferenceGraph, type ExternalReference } from '@xmlens/core';
import { resolveReference } from '@xmlens/project';

export type CrossFileStatus =
  'ok' | 'missing-file' | 'missing-fragment' | 'external-url' | 'unsupported';

export interface CrossFileRow {
  readonly reference: ExternalReference;
  readonly status: CrossFileStatus;
  /** Project path of the target document when it resolved inside the Project. */
  readonly targetPath?: string;
}

const NETWORK_OR_OTHER_SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Checks `href`-style references that leave the document against the files of a Project: the target
 * path is resolved with RFC 3986 against the document's Project path, and a `#fragment` is looked up
 * among the identifiers that the target declares. URLs with a scheme are never fetched and are only
 * reported as `external-url`; non-XML targets are `unsupported` for fragment checks.
 */
export async function checkCrossFileReferences(
  refs: readonly ExternalReference[],
  documentPath: string,
  projectPaths: ReadonlySet<string>,
  readText: (path: string) => Promise<string | undefined>,
): Promise<CrossFileRow[]> {
  const idCache = new Map<string, ReadonlySet<string> | null>();
  const idsOf = async (path: string): Promise<ReadonlySet<string> | null> => {
    const cached = idCache.get(path);
    if (cached !== undefined) {
      return cached;
    }
    const text = await readText(path);
    const graph = text === undefined ? undefined : buildReferenceGraph(text);
    const ids = graph?.ok === true ? new Set(graph.targets.map((t) => t.id)) : null;
    idCache.set(path, ids);
    return ids;
  };
  const rows: CrossFileRow[] = [];
  for (const reference of refs) {
    if (NETWORK_OR_OTHER_SCHEME.test(reference.href)) {
      rows.push({ reference, status: 'external-url' });
      continue;
    }
    const resolved = resolveReference(`project:/${documentPath}`, reference.href);
    const hash = resolved.indexOf('#');
    const withoutFragment = hash >= 0 ? resolved.slice(0, hash) : resolved;
    const fragment = hash >= 0 ? decodeURIComponent(resolved.slice(hash + 1)) : '';
    let targetPath: string;
    try {
      targetPath = decodeURIComponent(
        withoutFragment.replace(/^project:\/+/, '').split('?')[0] ?? '',
      );
    } catch {
      rows.push({ reference, status: 'unsupported' });
      continue;
    }
    if (!withoutFragment.startsWith('project:/') || !projectPaths.has(targetPath)) {
      rows.push({ reference, status: 'missing-file' });
      continue;
    }
    if (fragment === '') {
      rows.push({ reference, status: 'ok', targetPath });
      continue;
    }
    const ids = await idsOf(targetPath);
    rows.push({
      reference,
      targetPath,
      status: ids === null ? 'unsupported' : ids.has(fragment) ? 'ok' : 'missing-fragment',
    });
  }
  return rows;
}
