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

export {
  createGenericReferenceExtractor,
  REFERENCE_DIAGNOSTIC_KEYS,
  SCHEMATRON_NAMESPACE,
  XSD_NAMESPACE,
  XSI_NAMESPACE,
  XSLT_NAMESPACE,
  type DeclaredReference,
  type ExtractReferencesResult,
  type ReferenceExtractor,
  type ReferenceExtractorInput,
  type ReferenceKind,
} from './referenceExtractor';

export {
  decodeDocumentBytes,
  XML_BYTES_DIAGNOSTIC_KEYS,
  type DecodeDocumentBytesResult,
  type DecodeTextFn,
} from './xmlBytes';

export {
  BUNDLE_DIAGNOSTIC_KEYS,
  BUNDLE_HARD_LIMITS,
  buildResourceBundle,
  DEFAULT_BUNDLE_LIMITS,
  projectUriForPath,
  type AbortSignalLike,
  type BuildResourceBundleOptions,
  type BuildResourceBundleResult,
  type BundleLimits,
  type LayerBytesProvider,
  type ResourceBundle,
  type ResourceBundleEdge,
  type UnresolvedReason,
  type UnresolvedReference,
} from './resourceBundle';

export {
  createEmptyManifest,
  loadProjectManifest,
  MANIFEST_DIAGNOSTIC_KEYS,
  MAX_MANIFEST_BYTES,
  parseProjectManifest,
  parseProjectManifestBytes,
  PROJECT_MANIFEST_PATH,
  PROJECT_MANIFEST_SCHEMA_VERSION,
  saveProjectManifest,
  serializeProjectManifest,
  validateProjectManifest,
  type LoadManifestResult,
  type ParseManifestResult,
  type ProjectManifest,
  type ProjectScenario,
  type ScenarioKind,
} from './manifest';

export {
  ENGINE_FILE_MAP_DIAGNOSTIC_KEYS,
  findNonAsciiSchemaReferences,
  toEngineFileMap,
} from './engineFileMap';

export {
  crc32,
  DEFAULT_ZIP_LIMITS,
  readZip,
  writeZip,
  type ReadZipResult,
  type ZipEntry,
  type ZipErrorCode,
  type ZipInputFile,
  type ZipLimits,
} from './zip';

export {
  detectProfiles,
  parseProfileManifest,
  profileProjectFolder,
  type ParseProfileResult,
  type ProfileFile,
  type ProfileFileRole,
  type ProfileManifest,
  type ProfileSchemaRequirement,
} from './profile';

export {
  LINE_PREVIEW_MAX,
  findOffsets,
  replaceText,
  searchText,
  type TextMatch,
  type TextSearchOptions,
} from './search';
