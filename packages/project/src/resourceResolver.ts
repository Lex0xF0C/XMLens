import type { Diagnostic } from '@xmlens/core';
import {
  normalizeCatalogUri,
  resolveCatalogEntry,
  type Catalog,
  type CatalogQuery,
  type CatalogTraceStep,
  type ParseCatalogResult,
} from './catalog';
import { normalizeProjectPath } from './projectPath';
import { normalizeUri, parseUri, resolveReference } from './uri';

/**
 * Default project URI base mapping normalized project paths into canonical URIs.
 */
export const DEFAULT_PROJECT_BASE_URI = 'project:/';

/**
 * Semantic diagnostic message keys emitted by `ResourceResolver.locate()`.
 * Registered as string constants here; locale entries in `locales/*.json` are added
 * when UI surfaces render resolver diagnostics.
 */
export const RESOLVER_DIAGNOSTIC_KEYS = {
  EMPTY_REQUEST: 'diagnostics.resolver.emptyRequest',
  INVALID_URI: 'diagnostics.resolver.invalidUri',
  RELATIVE_FROM_UNTITLED: 'diagnostics.resolver.relativeFromUntitled',
  EXTERNAL_NETWORK_DISABLED: 'diagnostics.resolver.externalNetworkDisabled',
  NOT_FOUND: 'diagnostics.resolver.notFound',
} as const;

export type ResourceNature = 'dtd' | 'xsd' | 'schematron' | 'xslt' | 'xml' | 'catalog' | 'other';

export interface ResourceRequest {
  readonly systemId?: string;
  readonly publicId?: string;
  readonly uri?: string;
  readonly baseUri?: string;
  readonly nature: ResourceNature;
}

export type ResourceLayer = 'catalog' | 'project' | 'profile' | 'attached';

export type ResolverTraceStep =
  | {
      readonly layer: 'input';
      readonly status: 'normalized' | 'invalid';
      readonly targetUri?: string;
      readonly baseUri?: string;
      readonly diagnosticCode?: string;
      readonly messageKey?: string;
      readonly params?: Readonly<Record<string, string | number>>;
    }
  | {
      readonly layer: 'catalog';
      readonly status: 'matched' | 'miss' | 'skipped';
      readonly resolvedUri?: string;
      readonly query?: CatalogQuery;
      readonly catalogTrace?: readonly CatalogTraceStep[];
    }
  | {
      readonly layer: 'project' | 'profile' | 'attached';
      readonly status: 'matched' | 'miss' | 'skipped';
      readonly candidateUri?: string;
      readonly matchedUri?: string;
    }
  | {
      readonly layer: 'network-policy';
      readonly status: 'not-fetched';
      readonly uri: string;
      readonly scheme: string;
      readonly diagnosticCode: 'RESOLVER_EXTERNAL_NETWORK_DISABLED';
      readonly messageKey: typeof RESOLVER_DIAGNOSTIC_KEYS.EXTERNAL_NETWORK_DISABLED;
    };

export type LocateOutcome =
  | {
      readonly ok: true;
      readonly uri: string;
      readonly layer: ResourceLayer;
      readonly trace: readonly ResolverTraceStep[];
      readonly diagnostics: readonly Diagnostic[];
    }
  | {
      readonly ok: false;
      readonly reason: 'not-found' | 'blocked' | 'invalid';
      readonly trace: readonly ResolverTraceStep[];
      readonly diagnostics: readonly Diagnostic[];
    };

export interface ResourceResolver {
  locate(req: ResourceRequest): LocateOutcome;
}

export interface CreateResourceResolverOptions {
  /** Parsed OASIS XML Catalogs evaluated in priority order. Failed parse results are ignored. */
  readonly catalogs?: readonly (Catalog | ParseCatalogResult)[];
  /** Optional `nextCatalog` lookup table keyed by catalog URI. */
  readonly catalogsByUri?: ReadonlyMap<string, Catalog | ParseCatalogResult>;
  /** Maximum `nextCatalog` depth passed through to catalog resolution. */
  readonly maxCatalogDepth?: number;
  /** Maximum visited catalogs per query passed through to catalog resolution. */
  readonly maxCatalogVisits?: number;
  /** Preloaded normalized project-relative file paths (from `ProjectFileSystem.list()`). */
  readonly projectFiles?: Iterable<string>;
  /** Base URI used to lift project paths into canonical URIs (default: `'project:/'`). */
  readonly projectBaseUri?: string;
  /** Preloaded read-only Profile Pack resource URIs (`ADR-0008` / `ADR-0009`). */
  readonly profileLayer?: Iterable<string>;
  /** Preloaded user-attached local file URIs or mapped external target URIs. */
  readonly attachedFiles?: Iterable<string>;
}

const EXTERNAL_NETWORK_SCHEMES = new Set(['http', 'https', 'ftp', 'ftps', 'ws', 'wss']);

function hasControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function stripFragment(uri: string): string {
  const hashIdx = uri.indexOf('#');
  return hashIdx >= 0 ? uri.slice(0, hashIdx) : uri;
}

/**
 * Normalizes a URI for cross-layer comparison per `ADR-0016` Decision #1:
 * strips `#fragment`, applies RFC 3986 §6.2.2 minimal syntax normalization (`normalizeUri`),
 * and encodes non-ASCII IRI characters & disallowed ASCII as UTF-8 uppercase `%HH`
 * (`normalizeCatalogUri`) so unencoded Japanese IRIs and `%XX` URIs match identically.
 */
export function normalizeResourceComparisonUri(uri: string): string {
  return normalizeCatalogUri(normalizeUri(stripFragment(uri)));
}

function ensureTrailingSlash(uri: string): string {
  return uri.endsWith('/') ? uri : uri + '/';
}

/**
 * Returns `true` when `baseUri` has a scheme but no authority and a non-root path
 * (e.g. `untitled:1` or `urn:...`), which cannot anchor hierarchical relative paths.
 */
function isNonHierarchicalBaseUri(baseUri: string): boolean {
  const parsed = parseUri(baseUri);
  return (
    parsed.scheme !== undefined && parsed.authority === undefined && !parsed.path.startsWith('/')
  );
}

function isRelativePathOrQueryRef(ref: string): boolean {
  const parsed = parseUri(ref);
  return parsed.scheme === undefined && !ref.startsWith('#');
}

function extractReadyCatalogs(
  input: readonly (Catalog | ParseCatalogResult)[] | undefined,
): Catalog[] {
  if (!input) {
    return [];
  }
  const catalogs: Catalog[] = [];
  for (const item of input) {
    if ('ok' in item) {
      if (item.ok) {
        catalogs.push(item.catalog);
      }
    } else {
      catalogs.push(item);
    }
  }
  return catalogs;
}

function extractReadyCatalogMap(
  input: ReadonlyMap<string, Catalog | ParseCatalogResult> | undefined,
): ReadonlyMap<string, Catalog> | undefined {
  if (!input) {
    return undefined;
  }
  const map = new Map<string, Catalog>();
  for (const [uri, item] of input) {
    if ('ok' in item) {
      if (item.ok) {
        map.set(uri, item.catalog);
      }
    } else {
      map.set(uri, item);
    }
  }
  return map;
}

interface LayerLookupIndex {
  readonly exact: ReadonlyMap<string, string>;
  readonly normalized: ReadonlyMap<string, string>;
}

function buildUriLookupIndex(uris: Iterable<string> | undefined): LayerLookupIndex {
  const exact = new Map<string, string>();
  const normalized = new Map<string, string>();

  if (uris) {
    for (const rawUri of uris) {
      if (rawUri.length === 0 || hasControlChar(rawUri)) {
        continue;
      }
      const cleanUri = stripFragment(rawUri);
      if (!exact.has(cleanUri)) {
        exact.set(cleanUri, rawUri);
      }
      const key = normalizeResourceComparisonUri(rawUri);
      if (!normalized.has(key)) {
        normalized.set(key, rawUri);
      }
    }
  }

  return { exact, normalized };
}

function buildProjectLookupIndex(
  projectFiles: Iterable<string> | undefined,
  projectBaseUri: string,
): LayerLookupIndex {
  const exact = new Map<string, string>();
  const normalized = new Map<string, string>();

  if (projectFiles) {
    for (const rawPath of projectFiles) {
      const normalizedPath = normalizeProjectPath(rawPath);
      if (!normalizedPath.ok) {
        continue;
      }
      const canonicalUri = resolveReference(projectBaseUri, normalizedPath.path);
      if (!exact.has(canonicalUri)) {
        exact.set(canonicalUri, canonicalUri);
      }
      const key = normalizeResourceComparisonUri(canonicalUri);
      if (!normalized.has(key)) {
        normalized.set(key, canonicalUri);
      }
    }
  }

  return { exact, normalized };
}

function lookupInIndex(index: LayerLookupIndex, candidateUri: string): string | undefined {
  const cleanCandidate = stripFragment(candidateUri);
  const direct = index.exact.get(cleanCandidate);
  if (direct !== undefined) {
    return direct;
  }
  return index.normalized.get(normalizeResourceComparisonUri(candidateUri));
}

function tryCatalogLookup(
  catalogs: readonly Catalog[],
  query: CatalogQuery,
  options: {
    readonly catalogsByUri?: ReadonlyMap<string, Catalog>;
    readonly maxDepth?: number;
    readonly maxVisits?: number;
  },
) {
  const primary = resolveCatalogEntry(catalogs, query, options);
  if (primary.ok) {
    return primary;
  }

  // Decision #1 boundary equivalence: also attempt RFC 3986 syntax-normalized query
  // (e.g. lowercase `%e6` -> uppercase `%E6`, scheme/host case) if exact §6.3 lookup missed.
  const altQuery: {
    systemId?: string;
    publicId?: string;
    uri?: string;
  } = {};
  let changed = false;

  if (query.publicId !== undefined) {
    altQuery.publicId = query.publicId;
  }
  if (query.systemId !== undefined) {
    const normSys = normalizeUri(query.systemId);
    altQuery.systemId = normSys;
    if (normSys !== query.systemId) {
      changed = true;
    }
  }
  if (query.uri !== undefined) {
    const normUri = normalizeUri(query.uri);
    altQuery.uri = normUri;
    if (normUri !== query.uri) {
      changed = true;
    }
  }

  if (!changed) {
    return primary;
  }

  const secondary = resolveCatalogEntry(catalogs, altQuery, options);
  if (secondary.ok) {
    return secondary;
  }
  return primary;
}

/**
 * Creates a pure, synchronous `ResourceResolver` operating solely on preloaded catalogs
 * and resource URI sets (`ADR-0009`, `ADR-0016`).
 *
 * Never accesses IndexedDB, File System Access APIs, `fetch`, `Date.now()`, or `Math.random()`.
 */
export function createResourceResolver(
  options: CreateResourceResolverOptions = {},
): ResourceResolver {
  const projectBaseUri = ensureTrailingSlash(options.projectBaseUri ?? DEFAULT_PROJECT_BASE_URI);
  const catalogs = extractReadyCatalogs(options.catalogs);
  const catalogsByUri = extractReadyCatalogMap(options.catalogsByUri);

  const catalogOptions: {
    readonly catalogsByUri?: ReadonlyMap<string, Catalog>;
    readonly maxDepth?: number;
    readonly maxVisits?: number;
  } = {
    ...(catalogsByUri !== undefined ? { catalogsByUri } : {}),
    ...(options.maxCatalogDepth !== undefined ? { maxDepth: options.maxCatalogDepth } : {}),
    ...(options.maxCatalogVisits !== undefined ? { maxVisits: options.maxCatalogVisits } : {}),
  };

  const projectIndex = buildProjectLookupIndex(options.projectFiles, projectBaseUri);
  const profileIndex = buildUriLookupIndex(options.profileLayer);
  const attachedIndex = buildUriLookupIndex(options.attachedFiles);

  return {
    locate(req: ResourceRequest): LocateOutcome {
      const trace: ResolverTraceStep[] = [];
      const diagnostics: Diagnostic[] = [];

      if (req.systemId === undefined && req.publicId === undefined && req.uri === undefined) {
        const diag: Diagnostic = {
          severity: 'error',
          code: 'RESOLVER_EMPTY_REQUEST',
          messageKey: RESOLVER_DIAGNOSTIC_KEYS.EMPTY_REQUEST,
          params: { nature: req.nature },
          source: 'resolver',
        };
        diagnostics.push(diag);
        trace.push({
          layer: 'input',
          status: 'invalid',
          diagnosticCode: diag.code,
          messageKey: diag.messageKey,
          ...(diag.params ? { params: diag.params } : {}),
        });
        return { ok: false, reason: 'invalid', trace, diagnostics };
      }

      if (
        (req.baseUri !== undefined && hasControlChar(req.baseUri)) ||
        (req.uri !== undefined && hasControlChar(req.uri)) ||
        (req.systemId !== undefined && hasControlChar(req.systemId))
      ) {
        const diag: Diagnostic = {
          severity: 'error',
          code: 'RESOLVER_INVALID_URI',
          messageKey: RESOLVER_DIAGNOSTIC_KEYS.INVALID_URI,
          params: {
            uri: req.uri ?? req.systemId ?? req.baseUri ?? '',
          },
          source: 'resolver',
        };
        diagnostics.push(diag);
        trace.push({
          layer: 'input',
          status: 'invalid',
          ...(req.baseUri !== undefined ? { baseUri: req.baseUri } : {}),
          diagnosticCode: diag.code,
          messageKey: diag.messageKey,
          ...(diag.params ? { params: diag.params } : {}),
        });
        return { ok: false, reason: 'invalid', trace, diagnostics };
      }

      const baseIsNonHierarchical =
        req.baseUri !== undefined && isNonHierarchicalBaseUri(req.baseUri);

      let relativeRefFromUntitled: string | undefined;
      if (baseIsNonHierarchical) {
        if (req.uri !== undefined && (req.uri === '' || isRelativePathOrQueryRef(req.uri))) {
          relativeRefFromUntitled = req.uri;
        } else if (
          req.systemId !== undefined &&
          (req.systemId === '' || isRelativePathOrQueryRef(req.systemId))
        ) {
          relativeRefFromUntitled = req.systemId;
        }
      }

      const resolveAgainstBase = (rawRef: string): string => {
        if (req.baseUri !== undefined) {
          return resolveReference(req.baseUri, rawRef);
        }
        return rawRef;
      };

      const resolvedSystemId =
        req.systemId !== undefined ? resolveAgainstBase(req.systemId) : undefined;
      const resolvedUri = req.uri !== undefined ? resolveAgainstBase(req.uri) : undefined;
      const primaryTargetUri = resolvedUri ?? resolvedSystemId;

      trace.push({
        layer: 'input',
        status: 'normalized',
        ...(primaryTargetUri !== undefined ? { targetUri: primaryTargetUri } : {}),
        ...(req.baseUri !== undefined ? { baseUri: req.baseUri } : {}),
      });

      // Decision #2: if the caller provided only a relative path (no publicId / absolute URI)
      // against a non-hierarchical base such as `untitled:1`, reject immediately as `invalid`.
      if (relativeRefFromUntitled !== undefined && req.publicId === undefined) {
        const diag: Diagnostic = {
          severity: 'error',
          code: 'RESOLVER_RELATIVE_FROM_UNTITLED',
          messageKey: RESOLVER_DIAGNOSTIC_KEYS.RELATIVE_FROM_UNTITLED,
          params: {
            ref: relativeRefFromUntitled,
            baseUri: req.baseUri ?? '',
          },
          source: 'resolver',
        };
        diagnostics.push(diag);
        trace.push({
          layer: 'input',
          status: 'invalid',
          ...(req.baseUri !== undefined ? { baseUri: req.baseUri } : {}),
          ...(primaryTargetUri !== undefined ? { targetUri: primaryTargetUri } : {}),
          diagnosticCode: diag.code,
          messageKey: diag.messageKey,
          ...(diag.params ? { params: diag.params } : {}),
        });
        return { ok: false, reason: 'invalid', trace, diagnostics };
      }

      // Layer 1: OASIS XML Catalogs 1.1
      if (catalogs.length === 0) {
        trace.push({ layer: 'catalog', status: 'skipped' });
      } else {
        let catalogMatchedUri: string | undefined;

        if (resolvedSystemId !== undefined || req.publicId !== undefined) {
          const extQuery: CatalogQuery = {
            ...(resolvedSystemId !== undefined ? { systemId: resolvedSystemId } : {}),
            ...(req.publicId !== undefined ? { publicId: req.publicId } : {}),
          };
          const extOutcome = tryCatalogLookup(catalogs, extQuery, catalogOptions);
          if (extOutcome.ok) {
            catalogMatchedUri = extOutcome.uri;
            trace.push({
              layer: 'catalog',
              status: 'matched',
              resolvedUri: extOutcome.uri,
              query: extQuery,
              catalogTrace: extOutcome.trace,
            });
          } else {
            trace.push({
              layer: 'catalog',
              status: 'miss',
              query: extQuery,
              catalogTrace: extOutcome.trace,
            });
          }
        }

        if (catalogMatchedUri === undefined && resolvedUri !== undefined) {
          const uriQuery: CatalogQuery = { uri: resolvedUri };
          const uriOutcome = tryCatalogLookup(catalogs, uriQuery, catalogOptions);
          if (uriOutcome.ok) {
            catalogMatchedUri = uriOutcome.uri;
            trace.push({
              layer: 'catalog',
              status: 'matched',
              resolvedUri: uriOutcome.uri,
              query: uriQuery,
              catalogTrace: uriOutcome.trace,
            });
          } else {
            trace.push({
              layer: 'catalog',
              status: 'miss',
              query: uriQuery,
              catalogTrace: uriOutcome.trace,
            });
          }
        }

        if (catalogMatchedUri !== undefined) {
          return {
            ok: true,
            uri: catalogMatchedUri,
            layer: 'catalog',
            trace,
            diagnostics,
          };
        }
      }

      // Decision #2 (after publicId catalog attempt): if catalog did not resolve the DOCTYPE
      // and the fallback systemId is still a relative path from `untitled:N`, reject as `invalid`.
      if (relativeRefFromUntitled !== undefined) {
        const diag: Diagnostic = {
          severity: 'error',
          code: 'RESOLVER_RELATIVE_FROM_UNTITLED',
          messageKey: RESOLVER_DIAGNOSTIC_KEYS.RELATIVE_FROM_UNTITLED,
          params: {
            ref: relativeRefFromUntitled,
            baseUri: req.baseUri ?? '',
          },
          source: 'resolver',
        };
        diagnostics.push(diag);
        trace.push({
          layer: 'input',
          status: 'invalid',
          ...(req.baseUri !== undefined ? { baseUri: req.baseUri } : {}),
          ...(primaryTargetUri !== undefined ? { targetUri: primaryTargetUri } : {}),
          diagnosticCode: diag.code,
          messageKey: diag.messageKey,
          ...(diag.params ? { params: diag.params } : {}),
        });
        return { ok: false, reason: 'invalid', trace, diagnostics };
      }

      // Layers 2–4: Project files -> Profile Pack -> User-attached files
      if (primaryTargetUri !== undefined) {
        let projectCandidate = primaryTargetUri;
        if (req.baseUri === undefined && parseUri(primaryTargetUri).scheme === undefined) {
          const normalizedRel = normalizeProjectPath(primaryTargetUri);
          if (normalizedRel.ok) {
            projectCandidate = resolveReference(projectBaseUri, normalizedRel.path);
          }
        }

        const projectMatch = lookupInIndex(projectIndex, projectCandidate);
        if (projectMatch !== undefined) {
          trace.push({
            layer: 'project',
            status: 'matched',
            candidateUri: projectCandidate,
            matchedUri: projectMatch,
          });
          return {
            ok: true,
            uri: projectMatch,
            layer: 'project',
            trace,
            diagnostics,
          };
        }
        trace.push({
          layer: 'project',
          status: 'miss',
          candidateUri: projectCandidate,
        });

        const profileMatch = lookupInIndex(profileIndex, primaryTargetUri);
        if (profileMatch !== undefined) {
          trace.push({
            layer: 'profile',
            status: 'matched',
            candidateUri: primaryTargetUri,
            matchedUri: profileMatch,
          });
          return {
            ok: true,
            uri: profileMatch,
            layer: 'profile',
            trace,
            diagnostics,
          };
        }
        trace.push({
          layer: 'profile',
          status: 'miss',
          candidateUri: primaryTargetUri,
        });

        const attachedMatch = lookupInIndex(attachedIndex, primaryTargetUri);
        if (attachedMatch !== undefined) {
          trace.push({
            layer: 'attached',
            status: 'matched',
            candidateUri: primaryTargetUri,
            matchedUri: attachedMatch,
          });
          return {
            ok: true,
            uri: attachedMatch,
            layer: 'attached',
            trace,
            diagnostics,
          };
        }
        trace.push({
          layer: 'attached',
          status: 'miss',
          candidateUri: primaryTargetUri,
        });

        const scheme = parseUri(primaryTargetUri).scheme?.toLowerCase();
        if (scheme !== undefined && EXTERNAL_NETWORK_SCHEMES.has(scheme)) {
          trace.push({
            layer: 'network-policy',
            status: 'not-fetched',
            uri: primaryTargetUri,
            scheme,
            diagnosticCode: 'RESOLVER_EXTERNAL_NETWORK_DISABLED',
            messageKey: RESOLVER_DIAGNOSTIC_KEYS.EXTERNAL_NETWORK_DISABLED,
          });
          diagnostics.push({
            severity: 'warning',
            code: 'RESOLVER_EXTERNAL_NETWORK_DISABLED',
            messageKey: RESOLVER_DIAGNOSTIC_KEYS.EXTERNAL_NETWORK_DISABLED,
            params: { uri: primaryTargetUri, scheme },
            source: 'resolver',
          });
          return {
            ok: false,
            reason: 'not-found',
            trace,
            diagnostics,
          };
        }
      }

      diagnostics.push({
        severity: 'warning',
        code: 'RESOLVER_NOT_FOUND',
        messageKey: RESOLVER_DIAGNOSTIC_KEYS.NOT_FOUND,
        params: {
          uri: primaryTargetUri ?? req.publicId ?? '',
          nature: req.nature,
        },
        source: 'resolver',
      });

      return {
        ok: false,
        reason: 'not-found',
        trace,
        diagnostics,
      };
    },
  };
}
