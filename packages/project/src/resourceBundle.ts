import type { Diagnostic } from '@xmlens/core';
import {
  createGenericReferenceExtractor,
  type DeclaredReference,
  type ReferenceExtractor,
  type ReferenceKind,
} from './referenceExtractor';
import { normalizeProjectPath } from './projectPath';
import type { ProjectFileSystem } from './projectFileSystem';
import {
  DEFAULT_PROJECT_BASE_URI,
  type ResourceLayer,
  type ResourceNature,
  type ResourceResolver,
} from './resourceResolver';
import { parseUri, resolveReference } from './uri';
import { decodeDocumentBytes, type DecodeTextFn } from './xmlBytes';

/**
 * Semantic diagnostic message keys emitted by `buildResourceBundle`. Locale entries in
 * `locales/*.json` are added when UI surfaces render these diagnostics.
 */
export const BUNDLE_DIAGNOSTIC_KEYS = {
  ROOT_UNAVAILABLE: 'diagnostics.bundle.rootUnavailable',
  UNRESOLVED_REFERENCE: 'diagnostics.bundle.unresolvedReference',
  LIMIT_REACHED: 'diagnostics.bundle.limitReached',
  LIMIT_CLAMPED: 'diagnostics.bundle.limitClamped',
  CYCLE_DETECTED: 'diagnostics.bundle.cycleDetected',
  READ_FAILED: 'diagnostics.bundle.readFailed',
  ABORTED: 'diagnostics.bundle.aborted',
} as const;

/** Resource caps applied while building a bundle (`AGENTS.md` §4.2-10, §4.2-11). */
export interface BundleLimits {
  /** Maximum reference-chain depth from the root (root = 0). */
  readonly maxDepth: number;
  /** Maximum number of files in the bundle, including the root. */
  readonly maxFiles: number;
  /** Maximum summed byte length of all entries. */
  readonly maxTotalBytes: number;
  /** Maximum byte length of a single entry. */
  readonly maxBytesPerFile: number;
}

/**
 * Application hard limits. Callers (and, later, imported manifests) may only lower them;
 * higher values are clamped with a diagnostic. Chosen so a worker clone of a bundle stays
 * bounded for typical multi-file schema sets; real-device memory behavior is `unverified`.
 */
export const BUNDLE_HARD_LIMITS: BundleLimits = Object.freeze({
  maxDepth: 32,
  maxFiles: 512,
  maxTotalBytes: 64 * 1024 * 1024,
  maxBytesPerFile: 16 * 1024 * 1024,
});

/** Default limits (equal to the hard limits; lowering is always allowed). */
export const DEFAULT_BUNDLE_LIMITS: BundleLimits = BUNDLE_HARD_LIMITS;

export type UnresolvedReason =
  | 'not-found'
  | 'invalid'
  | 'blocked'
  | 'external-network'
  | 'read-failed'
  | 'layer-bytes-unavailable'
  | 'depth-limit'
  | 'file-limit'
  | 'byte-limit';

export interface UnresolvedReference {
  /** URI of the document containing the reference. */
  readonly from: string;
  /** Raw reference text. */
  readonly ref: string;
  /** Machine-readable reason (a string code, compatible with `ADR-0009`'s `reason: string`). */
  readonly reason: UnresolvedReason;
  readonly kind: ReferenceKind;
}

export interface ResourceBundleEdge {
  readonly from: string;
  readonly ref: string;
  readonly to: string;
  readonly kind: ReferenceKind;
}

/**
 * Immutable-by-contract snapshot handed to workers and engines (`ADR-0009`). Contains only
 * plain objects, arrays, `Map`, and `Uint8Array`, so it survives `structuredClone`.
 */
export interface ResourceBundle {
  readonly rootUri: string;
  readonly entries: ReadonlyMap<string, Uint8Array>;
  readonly unresolved: readonly UnresolvedReference[];
  /** Dependency graph in deterministic discovery order. */
  readonly edges: readonly ResourceBundleEdge[];
  /** `ProjectFileSystem` version tokens recorded at read time (absent for non-project entries). */
  readonly versions: ReadonlyMap<string, string>;
}

/** Minimal structural subset of `AbortSignal` (the DOM lib is unavailable in this package). */
export interface AbortSignalLike {
  readonly aborted: boolean;
}

export type LayerBytesProvider = (
  layer: Exclude<ResourceLayer, 'project'>,
  uri: string,
) => Promise<Uint8Array | undefined> | Uint8Array | undefined;

export interface BuildResourceBundleOptions {
  /** Canonical URI of the start document (for project files: `project:/path/to/file.xml`). */
  readonly rootUri: string;
  readonly fs: ProjectFileSystem;
  /** Synchronous resolver built from the same project file listing. */
  readonly resolver: ResourceResolver;
  /** Defaults to the generic extractor. Results of all extractors are merged. */
  readonly extractors?: readonly ReferenceExtractor[];
  /** May only lower the hard limits. */
  readonly limits?: Partial<BundleLimits>;
  readonly signal?: AbortSignalLike;
  /** Must match the resolver's `projectBaseUri` (default `'project:/'`). */
  readonly projectBaseUri?: string;
  /** Bytes of an unsaved root document (for example an `untitled:N` editor buffer). */
  readonly rootBytes?: Uint8Array;
  /**
   * Supplies bytes for non-project layers (profile pack, user-attached files, catalog
   * mappings outside the project). Never called for `http(s):` URIs resolved by a catalog.
   */
  readonly loadLayerBytes?: LayerBytesProvider;
  /** Decoder for encodings other than UTF-8 / UTF-16 (used only for reference extraction). */
  readonly decodeText?: DecodeTextFn;
}

export type BuildResourceBundleResult =
  | {
      readonly ok: true;
      /** `false` when something was left out (unresolved reference, limit hit). */
      readonly complete: boolean;
      readonly bundle: ResourceBundle;
      readonly diagnostics: readonly Diagnostic[];
    }
  | {
      readonly ok: false;
      readonly reason: 'aborted' | 'root-unavailable';
      readonly diagnostics: readonly Diagnostic[];
    };

const EXTERNAL_SCHEMES = new Set(['http', 'https', 'ftp', 'ftps', 'ws', 'wss']);
const EXTRACTABLE_NATURES: ReadonlySet<ResourceNature> = new Set([
  'xsd',
  'xslt',
  'schematron',
  'xml',
]);

function ensureTrailingSlash(uri: string): string {
  return uri.endsWith('/') ? uri : uri + '/';
}

/**
 * Maps a canonical project URI back to a normalized project path, or `undefined` when the
 * URI is outside the project. No percent-decoding is applied: the resolver lifts project
 * paths into URIs verbatim, so the URI tail already is the path (a file name containing `?`
 * or `#` is therefore unsupported).
 */
function projectPathFromUri(uri: string, projectBaseUri: string): string | undefined {
  const clean = stripQueryAndFragment(uri);
  if (!clean.startsWith(projectBaseUri)) {
    return undefined;
  }
  const normalized = normalizeProjectPath(clean.slice(projectBaseUri.length));
  return normalized.ok ? normalized.path : undefined;
}

function stripQueryAndFragment(uri: string): string {
  let end = uri.length;
  const hash = uri.indexOf('#');
  if (hash >= 0) {
    end = hash;
  }
  const q = uri.indexOf('?');
  if (q >= 0 && q < end) {
    end = q;
  }
  return uri.slice(0, end);
}

function clampLimits(
  requested: Partial<BundleLimits> | undefined,
  diagnostics: Diagnostic[],
): BundleLimits {
  const out: Record<keyof BundleLimits, number> = { ...DEFAULT_BUNDLE_LIMITS };
  if (requested) {
    for (const key of Object.keys(out) as (keyof BundleLimits)[]) {
      const value = requested[key];
      if (value === undefined) {
        continue;
      }
      const hard = BUNDLE_HARD_LIMITS[key];
      if (!Number.isFinite(value) || value < 0 || value > hard) {
        diagnostics.push({
          severity: 'warning',
          code: 'BUNDLE_LIMIT_CLAMPED',
          messageKey: BUNDLE_DIAGNOSTIC_KEYS.LIMIT_CLAMPED,
          params: { limit: key, requested: String(value), applied: hard },
          source: 'resolver',
        });
        out[key] = hard;
      } else {
        out[key] = Math.floor(value);
      }
    }
  }
  return out;
}

interface QueueItem {
  readonly uri: string;
  readonly depth: number;
  readonly nature: ResourceNature;
}

/** Iterative DFS over `edges`; returns one representative back edge per cycle found. */
function findCycleEdges(edges: readonly ResourceBundleEdge[]): ResourceBundleEdge[] {
  const adjacency = new Map<string, ResourceBundleEdge[]>();
  for (const edge of edges) {
    const list = adjacency.get(edge.from);
    if (list) {
      list.push(edge);
    } else {
      adjacency.set(edge.from, [edge]);
    }
  }
  const state = new Map<string, 1 | 2>();
  const back: ResourceBundleEdge[] = [];
  for (const start of adjacency.keys()) {
    if (state.has(start)) {
      continue;
    }
    const stack: { node: string; idx: number }[] = [{ node: start, idx: 0 }];
    state.set(start, 1);
    while (stack.length > 0) {
      const top = stack[stack.length - 1] as { node: string; idx: number };
      const out = adjacency.get(top.node) ?? [];
      if (top.idx >= out.length) {
        state.set(top.node, 2);
        stack.pop();
        continue;
      }
      const edge = out[top.idx] as ResourceBundleEdge;
      top.idx += 1;
      const s = state.get(edge.to);
      if (s === 1) {
        back.push(edge);
      } else if (s === undefined) {
        state.set(edge.to, 1);
        stack.push({ node: edge.to, idx: 0 });
      }
    }
  }
  return back;
}

/**
 * Builds an immutable `ResourceBundle` (`ADR-0009` async phase): reads the root document,
 * extracts its declared references, locates each target with the synchronous resolver, reads
 * the bytes through `ProjectFileSystem`, and walks the closure breadth-first.
 *
 * Properties:
 * - Deterministic: sequential reads, references processed in document order, stable output.
 * - Bounded: depth / file count / total bytes / per-file bytes; visited set prevents loops
 *   (cycles are legal for `xs:include` and are reported as `info`, not followed twice).
 * - Offline: external network URIs are never fetched (`unresolved: 'external-network'`).
 * - Cancellable: `signal.aborted` is checked between steps; an abort yields
 *   `{ ok: false, reason: 'aborted' }`, never a partial success.
 * - Never throws for expected failures.
 */
export async function buildResourceBundle(
  options: BuildResourceBundleOptions,
): Promise<BuildResourceBundleResult> {
  const diagnostics: Diagnostic[] = [];
  const limits = clampLimits(options.limits, diagnostics);
  const projectBaseUri = ensureTrailingSlash(options.projectBaseUri ?? DEFAULT_PROJECT_BASE_URI);
  const extractors = options.extractors ?? [createGenericReferenceExtractor()];
  const signal = options.signal;

  const entries = new Map<string, Uint8Array>();
  const versions = new Map<string, string>();
  const unresolved: UnresolvedReference[] = [];
  const edges: ResourceBundleEdge[] = [];
  const seenEdges = new Set<string>();
  const queued = new Set<string>();
  let totalBytes = 0;
  let complete = true;

  const aborted = (): BuildResourceBundleResult => ({
    ok: false,
    reason: 'aborted',
    diagnostics: [
      ...diagnostics,
      {
        severity: 'info',
        code: 'BUNDLE_ABORTED',
        messageKey: BUNDLE_DIAGNOSTIC_KEYS.ABORTED,
        params: { rootUri: options.rootUri },
        source: 'resolver',
      },
    ],
  });

  type LoadOutcome =
    | { readonly ok: true; readonly bytes: Uint8Array; readonly version?: string }
    | { readonly ok: false; readonly reason: UnresolvedReason };

  const loadBytes = async (uri: string, layer: ResourceLayer | 'root'): Promise<LoadOutcome> => {
    const path =
      layer === 'root' || layer === 'project' || layer === 'catalog'
        ? projectPathFromUri(uri, projectBaseUri)
        : undefined;
    if (path !== undefined) {
      const stat = await options.fs.stat(path);
      if (!stat.ok || stat.stat === null) {
        return { ok: false, reason: stat.ok ? 'not-found' : 'read-failed' };
      }
      if (stat.stat.size > limits.maxBytesPerFile) {
        return { ok: false, reason: 'byte-limit' };
      }
      const read = await options.fs.read(path);
      if (!read.ok) {
        return { ok: false, reason: read.error.code === 'not-found' ? 'not-found' : 'read-failed' };
      }
      return { ok: true, bytes: read.bytes.slice(), version: read.stat.version };
    }
    if (layer === 'root' || layer === 'project') {
      return { ok: false, reason: 'not-found' };
    }
    const scheme = parseUri(uri).scheme?.toLowerCase();
    if (layer === 'catalog' && scheme !== undefined && EXTERNAL_SCHEMES.has(scheme)) {
      return { ok: false, reason: 'external-network' };
    }
    if (!options.loadLayerBytes) {
      return { ok: false, reason: 'layer-bytes-unavailable' };
    }
    try {
      const supplied = await options.loadLayerBytes(layer, uri);
      if (supplied === undefined) {
        return { ok: false, reason: 'not-found' };
      }
      if (supplied.length > limits.maxBytesPerFile) {
        return { ok: false, reason: 'byte-limit' };
      }
      return { ok: true, bytes: supplied.slice() };
    } catch {
      return { ok: false, reason: 'read-failed' };
    }
  };

  const recordUnresolved = (
    from: string,
    ref: DeclaredReference,
    reason: UnresolvedReason,
    extra?: readonly Diagnostic[],
  ): void => {
    complete = false;
    unresolved.push({ from, ref: ref.ref, reason, kind: ref.kind });
    if (extra) {
      diagnostics.push(...extra);
    }
    const isLimit = reason === 'depth-limit' || reason === 'file-limit' || reason === 'byte-limit';
    diagnostics.push({
      severity: reason === 'external-network' ? 'warning' : isLimit ? 'warning' : 'error',
      code: isLimit ? 'BUNDLE_LIMIT_REACHED' : 'BUNDLE_UNRESOLVED_REFERENCE',
      messageKey: isLimit
        ? BUNDLE_DIAGNOSTIC_KEYS.LIMIT_REACHED
        : BUNDLE_DIAGNOSTIC_KEYS.UNRESOLVED_REFERENCE,
      params: { documentUri: from, ref: ref.ref, reason, kind: ref.kind },
      range: ref.range,
      source: 'resolver',
    });
  };

  // ---- Root ------------------------------------------------------------------------------
  if (signal?.aborted) {
    return aborted();
  }
  const rootUri = options.rootUri;
  if (options.rootBytes !== undefined) {
    if (options.rootBytes.length > limits.maxBytesPerFile) {
      diagnostics.push({
        severity: 'error',
        code: 'BUNDLE_ROOT_UNAVAILABLE',
        messageKey: BUNDLE_DIAGNOSTIC_KEYS.ROOT_UNAVAILABLE,
        params: { rootUri, reason: 'byte-limit' },
        source: 'resolver',
      });
      return { ok: false, reason: 'root-unavailable', diagnostics };
    }
    entries.set(rootUri, options.rootBytes.slice());
    totalBytes += options.rootBytes.length;
  } else {
    const root = await loadBytes(rootUri, 'root');
    if (signal?.aborted) {
      return aborted();
    }
    if (!root.ok) {
      diagnostics.push({
        severity: 'error',
        code: 'BUNDLE_ROOT_UNAVAILABLE',
        messageKey: BUNDLE_DIAGNOSTIC_KEYS.ROOT_UNAVAILABLE,
        params: { rootUri, reason: root.reason },
        source: 'resolver',
      });
      return { ok: false, reason: 'root-unavailable', diagnostics };
    }
    entries.set(rootUri, root.bytes);
    totalBytes += root.bytes.length;
    if (root.version !== undefined) {
      versions.set(rootUri, root.version);
    }
  }
  queued.add(rootUri);

  // ---- Breadth-first closure ---------------------------------------------------------------
  const queue: QueueItem[] = [{ uri: rootUri, depth: 0, nature: 'xml' }];
  for (let head = 0; head < queue.length; head += 1) {
    if (signal?.aborted) {
      return aborted();
    }
    const item = queue[head] as QueueItem;
    if (!EXTRACTABLE_NATURES.has(item.nature)) {
      continue;
    }
    const bytes = entries.get(item.uri) as Uint8Array;
    const decoded = decodeDocumentBytes(bytes, options.decodeText);
    if (!decoded.ok) {
      diagnostics.push(...decoded.diagnostics.map((d) => withDocumentUri(d, item.uri)));
      continue;
    }

    const refs: DeclaredReference[] = [];
    const seenRef = new Set<string>();
    for (const extractor of extractors) {
      const result = extractor.extract({ text: decoded.text, documentUri: item.uri });
      diagnostics.push(...result.diagnostics);
      for (const ref of result.references) {
        const key = `${ref.kind}|${ref.ref}|${ref.range.offset}`;
        if (!seenRef.has(key)) {
          seenRef.add(key);
          refs.push(ref);
        }
      }
    }
    refs.sort((a, b) => a.range.offset - b.range.offset);

    for (const ref of refs) {
      if (signal?.aborted) {
        return aborted();
      }
      const located = options.resolver.locate({
        ...(ref.kind === 'doctype'
          ? {
              systemId: ref.ref,
              ...(ref.publicId !== undefined ? { publicId: ref.publicId } : {}),
            }
          : { uri: ref.ref }),
        baseUri: item.uri,
        nature: ref.nature,
      });
      diagnostics.push(...located.diagnostics);
      if (!located.ok) {
        const reason: UnresolvedReason = located.diagnostics.some(
          (d) => d.code === 'RESOLVER_EXTERNAL_NETWORK_DISABLED',
        )
          ? 'external-network'
          : located.reason;
        recordUnresolved(item.uri, ref, reason);
        continue;
      }

      const targetUri = located.uri;
      const edgeKey = `${item.uri}\u0000${ref.kind}\u0000${ref.ref}\u0000${targetUri}`;
      const recordEdge = (): void => {
        if (!seenEdges.has(edgeKey)) {
          seenEdges.add(edgeKey);
          edges.push({ from: item.uri, ref: ref.ref, to: targetUri, kind: ref.kind });
        }
      };
      if (queued.has(targetUri)) {
        recordEdge();
        continue;
      }

      if (item.depth + 1 > limits.maxDepth) {
        recordUnresolved(item.uri, ref, 'depth-limit');
        continue;
      }
      if (entries.size >= limits.maxFiles) {
        recordUnresolved(item.uri, ref, 'file-limit');
        continue;
      }
      const loaded = await loadBytes(targetUri, located.layer);
      if (signal?.aborted) {
        return aborted();
      }
      if (!loaded.ok) {
        recordUnresolved(item.uri, ref, loaded.reason);
        continue;
      }
      if (totalBytes + loaded.bytes.length > limits.maxTotalBytes) {
        recordUnresolved(item.uri, ref, 'byte-limit');
        continue;
      }
      totalBytes += loaded.bytes.length;
      entries.set(targetUri, loaded.bytes);
      if (loaded.version !== undefined) {
        versions.set(targetUri, loaded.version);
      }
      recordEdge();
      queued.add(targetUri);
      queue.push({ uri: targetUri, depth: item.depth + 1, nature: ref.nature });
    }
  }

  for (const edge of findCycleEdges(edges)) {
    diagnostics.push({
      severity: 'info',
      code: 'BUNDLE_CYCLE_DETECTED',
      messageKey: BUNDLE_DIAGNOSTIC_KEYS.CYCLE_DETECTED,
      params: { from: edge.from, to: edge.to, kind: edge.kind },
      source: 'resolver',
    });
  }

  const bundle: ResourceBundle = Object.freeze({
    rootUri,
    entries,
    unresolved: Object.freeze(unresolved.map((u) => Object.freeze(u))),
    edges: Object.freeze(edges.map((e) => Object.freeze(e))),
    versions,
  });
  return { ok: true, complete, bundle, diagnostics };
}

function withDocumentUri(diag: Diagnostic, documentUri: string): Diagnostic {
  return { ...diag, params: { ...(diag.params ?? {}), documentUri } };
}

// Re-exported so callers can build project URIs consistently with the resolver.
export function projectUriForPath(path: string, projectBaseUri = DEFAULT_PROJECT_BASE_URI): string {
  return resolveReference(ensureTrailingSlash(projectBaseUri), path);
}
