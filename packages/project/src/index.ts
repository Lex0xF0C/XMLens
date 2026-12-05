export {
  mergePaths,
  normalizeUri,
  parseUri,
  recomposeUri,
  removeDotSegments,
  resolveReference,
  type ParsedUri,
  type ResolveReferenceOptions,
} from './uri';

export {
  CATALOG_DIAGNOSTIC_KEYS,
  DEFAULT_MAX_CATALOG_DEPTH,
  DEFAULT_MAX_CATALOG_DIAGNOSTICS,
  DEFAULT_MAX_CATALOG_VISITS,
  normalizeCatalogUri,
  normalizePublicId,
  parseCatalog,
  resolveCatalogEntry,
  unwrapPublicIdUrn,
  XML_CATALOG_NAMESPACE,
  type Catalog,
  type CatalogEntry,
  type CatalogLocateOutcome,
  type CatalogQuery,
  type CatalogTraceStep,
  type NextCatalogEntry,
  type ParseCatalogOptions,
  type ParseCatalogResult,
  type PreferMode,
  type PublicCatalogEntry,
  type ResolveCatalogOptions,
  type RewriteSystemCatalogEntry,
  type RewriteUriCatalogEntry,
  type SystemCatalogEntry,
  type UriCatalogEntry,
} from './catalog';

export {
  findCaseCollisions,
  normalizeProjectPath,
  type CaseCollisionGroup,
  type NormalizeProjectPathResult,
  type ProjectPathErrorCode,
} from './projectPath';

export {
  MemoryFs,
  type FileStat,
  type FsError,
  type FsErrorCode,
  type FsResult,
  type ProjectFileSystem,
  type RemoveOptions,
  type WriteOptions,
} from './projectFileSystem';

export {
  createResourceResolver,
  DEFAULT_PROJECT_BASE_URI,
  normalizeResourceComparisonUri,
  RESOLVER_DIAGNOSTIC_KEYS,
  type CreateResourceResolverOptions,
  type LocateOutcome,
  type ResolverTraceStep,
  type ResourceLayer,
  type ResourceNature,
  type ResourceRequest,
  type ResourceResolver,
} from './resourceResolver';
