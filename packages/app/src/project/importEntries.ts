import { findCaseCollisions, normalizeProjectPath, PROJECT_MANIFEST_PATH } from '@xmlens/project';

/** Caps applied to every import (untrusted input; `AGENTS.md` §4.2.11). */
export const IMPORT_LIMITS = Object.freeze({
  maxFiles: 5000,
  maxBytesPerFile: 16 * 1024 * 1024,
  maxTotalBytes: 256 * 1024 * 1024,
});

/** Directories that are never imported (VCS metadata and dependency trees). */
const SKIPPED_SEGMENTS: ReadonlySet<string> = new Set(['.git', '.svn', '.hg', 'node_modules']);

export interface RawImportEntry {
  /** Path relative to the picked folder, usually `File.webkitRelativePath`. */
  readonly path: string;
  readonly size: number;
}

export type SkipReason = 'invalid-path' | 'ignored' | 'too-large' | 'file-limit' | 'byte-limit';

export interface ImportPlan {
  /** Accepted entries with normalized Project paths, in input order. */
  readonly accepted: readonly { readonly index: number; readonly path: string }[];
  readonly skipped: Readonly<Record<SkipReason, number>>;
  /** Number of case-folded collision groups among accepted paths (warning only). */
  readonly caseCollisionGroups: number;
  /** `true` if the shared top-level folder name was removed from every path. */
  readonly strippedRoot: string | null;
}

/**
 * Decides which picked files enter a Project. Pure so it can be unit-tested without a DOM.
 * `stripSharedRoot` removes a single folder name common to all paths (what
 * `<input webkitdirectory>` reports as the picked folder).
 */
export function planImport(
  entries: readonly RawImportEntry[],
  options: { readonly stripSharedRoot: boolean },
): ImportPlan {
  const skipped: Record<SkipReason, number> = {
    'invalid-path': 0,
    ignored: 0,
    'too-large': 0,
    'file-limit': 0,
    'byte-limit': 0,
  };

  let strippedRoot: string | null = null;
  let rawPaths = entries.map((e) => e.path.replace(/\\/g, '/'));
  if (options.stripSharedRoot && rawPaths.length > 0) {
    const firstSegs = rawPaths.map((p) => p.split('/'));
    const head = firstSegs[0]?.[0];
    if (
      head !== undefined &&
      head !== '' &&
      firstSegs.every((segs) => segs.length > 1 && segs[0] === head)
    ) {
      strippedRoot = head;
      rawPaths = rawPaths.map((p) => p.slice(head.length + 1));
    }
  }

  const accepted: { index: number; path: string }[] = [];
  const seen = new Set<string>();
  let totalBytes = 0;
  entries.forEach((entry, index) => {
    const raw = rawPaths[index] as string;
    const normalized = normalizeProjectPath(raw);
    if (!normalized.ok) {
      skipped['invalid-path']++;
      return;
    }
    const path = normalized.path;
    if (path.split('/').some((seg) => SKIPPED_SEGMENTS.has(seg))) {
      skipped.ignored++;
      return;
    }
    if (seen.has(path)) {
      skipped['invalid-path']++;
      return;
    }
    if (entry.size > IMPORT_LIMITS.maxBytesPerFile) {
      skipped['too-large']++;
      return;
    }
    if (accepted.length >= IMPORT_LIMITS.maxFiles) {
      skipped['file-limit']++;
      return;
    }
    if (totalBytes + entry.size > IMPORT_LIMITS.maxTotalBytes) {
      skipped['byte-limit']++;
      return;
    }
    seen.add(path);
    totalBytes += entry.size;
    accepted.push({ index, path });
  });

  return {
    accepted,
    skipped,
    caseCollisionGroups: findCaseCollisions(accepted.map((a) => a.path)).length,
    strippedRoot,
  };
}

/** `true` when the imported path is the Project manifest (handled separately). */
export function isManifestPath(path: string): boolean {
  return path === PROJECT_MANIFEST_PATH;
}

export function totalSkipped(plan: ImportPlan): number {
  return Object.values(plan.skipped).reduce((a, b) => a + b, 0);
}
