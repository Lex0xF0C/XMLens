/**
 * Pure TypeScript core module for XMLens.
 * Intentionally free of DOM and browser globals so it can run in workers, CLI, or extensions.
 */

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface SourceRange {
  readonly line: number;
  readonly column: number;
  readonly offset: number;
}

export interface Diagnostic {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly messageKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
  readonly range?: SourceRange;
  readonly xpath?: string;
  readonly source: 'parser' | 'xsd' | 'dtd' | 'xslt' | 'schematron' | 'core' | 'resolver';
}

export const DTD_DIAGNOSTIC_KEYS = {
  VALID: 'diagnostics.dtd.valid',
  VALIDATION_ERROR: 'diagnostics.dtd.validationError',
  DTD_ERROR: 'diagnostics.dtd.dtdError',
  INSTANCE_NOT_WELL_FORMED: 'diagnostics.dtd.instanceNotWellFormed',
  ENGINE_ERROR: 'diagnostics.dtd.engineError',
  UNRESOLVED_REFERENCE: 'diagnostics.dtd.unresolvedReference',
  DTD_MISSING: 'diagnostics.dtd.dtdMissing',
} as const;

export type LocaleCode = 'en' | 'ja';
export type MessageCatalog = Readonly<Record<string, string>>;

/**
 * Formats a localized message template by replacing `{key}` placeholders with parameter values.
 * Falls back to the English catalog when a key is missing in the active locale.
 */
export function formatMessage(
  catalog: MessageCatalog,
  fallbackCatalog: MessageCatalog,
  key: string,
  params?: Readonly<Record<string, string | number>>,
): string {
  const template = catalog[key] ?? fallbackCatalog[key] ?? key;
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, paramName: string) => {
    const value = params[paramName];
    return value !== undefined ? String(value) : match;
  });
}

export {
  diffXml,
  type XmlDiffKind,
  type XmlDiffNodeType,
  type XmlDiffOptions,
  type XmlDiffResult,
  type XmlDiffSpan,
  type XmlDifference,
} from './diff/diffXml';

export {
  checkWellFormedness,
  type WellFormednessOptions,
  type WellFormednessResult,
  type XmlDeclarationInfo,
} from './wellFormedness';

export {
  detectXmlEncoding,
  normalizeXmlEncodingLabel,
  type EncodingDetectionSource,
  type XmlEncodingDetectionResult,
} from './encoding';

export {
  convertLineEndings,
  detectLineEnding,
  encodeUtf16Bytes,
  findLoneSurrogate,
  formatCodeUnitHex,
  inspectXmlDeclarationForSave,
  rewriteLeadingXmlDeclarationEncoding,
  type EncodeUtf16Options,
  type EncodeUtf16Result,
  type LineEnding,
  type LoneSurrogateLocation,
  type SaveEncoding,
  type XmlDeclarationSaveCheck,
} from './xmlExport';

export {
  FormatOutputLimitError,
  formatXml,
  type FormatXmlOptions,
  type FormatXmlResult,
  type IndentStyle,
} from './formatter';

export {
  getXPathAtOffset,
  getXPathFromOutline,
  type XPathAtOffsetResult,
  type XPathFailureReason,
  type XPathFromOutlineResult,
  type XPathSegment,
} from './xpathAtOffset';

export {
  computeXmlStats,
  computeXmlStatsStreaming,
  type AttributeFrequencyEntry,
  type DepthHistogramEntry,
  type ElementFrequencyEntry,
  type ElementSizeHotspot,
  type NamespaceUsageEntry,
  type XmlNodeCounts,
  type XmlStatsData,
  type XmlStatsOptions,
  type XmlStatsResult,
} from './xmlStats';
export {
  HUGE_TIER_MAX_BYTES,
  LARGE_TIER_MAX_BYTES,
  NORMAL_TIER_MAX_BYTES,
  NORMAL_TIER_MAX_ELEMENTS,
  classifyDocumentText,
  classifyDocumentTier,
  estimateElementCount,
  utf8ByteLengthOfString,
  type DocumentTier,
  type DocumentTierInput,
} from './documentTier';

export {
  buildOutline,
  findOutlineNodeAtOffset,
  getOutlineNodeSpan,
  type OutlineNode,
  type OutlineNodeSpan,
  type OutlineOptions,
  type XmlOutlineData,
  type XmlOutlineResult,
} from './outline';

export {
  evaluateXPath,
  prepareXPathDocument,
  toXPathResultNodes,
  type PreparedXPathDocument,
  type XPathEvalOptions,
  type XPathErrorCode,
  type XPathEvalResult,
  type XPathResultNode,
  type XPath31EvalResult,
  type XPathSequenceItem,
  type XPathSequenceResult,
  type XPathRootNamespace,
} from './xpath/evaluateXPath';

export {
  SCHEMATRON_DIAGNOSTIC_KEYS,
  SCHEMATRON_NAMESPACE,
  SVRL_NAMESPACE,
  expandSchematronIncludes,
  serializeSvrl,
  parseSchematron,
  toSchematronDiagnostics,
  validateSchematron,
  type ExpandSchematronIncludesOptions,
  type ExpandSchematronIncludesResult,
  type ParseSchematronOptions,
  type ParseSchematronResult,
  type SchematronCheck,
  type SchematronDiagnosticDef,
  type SchematronDiagnosticMessage,
  type SchematronEngineDiagnostic,
  type SerializeSvrlOptions,
  type SchematronFinding,
  type SchematronFiredRule,
  type SchematronIncludeLoader,
  type SchematronIncludeTarget,
  type SchematronLet,
  type SchematronMessagePart,
  type SchematronParam,
  type SchematronPattern,
  type SchematronPhase,
  type SchematronRule,
  type SchematronSchema,
  type SchematronValidationResult,
  type ValidateSchematronOptions,
} from './schematron';
export {
  buildXsdDiagram,
  describeXsdDiagram,
  type XsdDiagramKind,
  type XsdFacet,
  type XsdDiagramNode,
  type XsdDiagramOptions,
  type XsdDiagramResult,
} from './xsdDiagram';
export {
  buildReferenceGraph,
  type ExternalReference,
  type ReferenceEdge,
  type ReferenceGraphOptions,
  type ReferenceGraphResult,
  type ReferenceTarget,
} from './referenceGraph';
export {
  buildXsdCompletionSchema,
  type XsdCompletionAttribute,
  type XsdCompletionElement,
  type XsdCompletionOptions,
  type XsdCompletionResult,
  type XsdCompletionSchema,
} from './xsdCompletion';

export { stringValue as xpathStringValue, type XNode } from './xpath/xmlTree';
export {
  buildExplorerRows,
  expandableIds,
  expandedToDepth,
  filterVisibleIds,
  findNodePath,
  findUsages,
  formatCardinality,
  formatXsdPath,
  isDeclaration,
  summarizeFacets,
  type XsdExplorerFilter,
  type XsdExplorerRow,
  type XsdExplorerRowOptions,
  type XsdUsage,
} from './xsdExplorer';
export {
  buildXsdIndex,
  declKey,
  groupNamesByWord,
  occurrenceSuffix,
  renderXsdModel,
  splitNameWords,
  type XsdAttributeDecl,
  type XsdAttributeName,
  type XsdAttributeUse,
  type XsdChildRef,
  type XsdContent,
  type XsdDecl,
  type XsdDeclKind,
  type XsdElementName,
  type XsdElementUse,
  type XsdIndex,
  type XsdIndexOptions,
  type XsdIndexResult,
  type XsdModelNode,
  type XsdSimpleInfo,
  type XsdUsageRef,
  type XsdUsageRole,
} from './xsdIndex';
export {
  generateXsdSample,
  sampleSimpleValue,
  type XsdSampleOptions,
  type XsdSampleResult,
} from './xsdSample';
export {
  diffNames,
  editDistance,
  findXsdObservations,
  formatNameDiff,
  type NameDiff,
  type XsdObservations,
} from './xsdObservations';
export {
  DESCRIPTION_SUBJECT_PATTERNS,
  WEAKNESS_CHECKS,
  namespaceVersion,
  prepareXsdReview,
  reviewDescriptions,
  reviewWeaknesses,
  reviewAnnotations,
  STRUCTURED_NAME_ELEMENTS,
  sameVersion,
  type DescriptionFinding,
  type DescriptionMismatchKind,
  type DescriptionReview,
  type DescriptionSwap,
  type AnnotationCheckKind,
  type AnnotationFinding,
  type AnnotationReview,
  type KeyCounts,
  type ReviewConfidence,
  type ReviewDeclKind,
  type UnboundedChoiceSpot,
  type WeakSpot,
  type WeaknessCheckId,
  type WeaknessReview,
  type XsdReviewInput,
} from './xsdReview';
export {
  buildValidationMatrix,
  type MatrixCell,
  type MatrixClass,
  type MatrixResult,
  type MatrixRow,
  type MatrixStatus,
} from './validationMatrix';
export {
  listEnumerationTypes,
  reconcileVocabulary,
  scanAttributeValues,
  type AttributeUsage,
  type EnumerationType,
  type ScanResult,
  type ValueRow,
  type VocabularyReport,
} from './xsdVocabulary';
export {
  buildProfileTable,
  type ProfileAttribute,
  type ProfileCell,
  type ProfileChild,
  type ProfileColumn,
  type ProfileDiff,
  type ProfileRow,
  type ProfileStatus,
  type ProfileTable,
  type TypeSwap,
} from './xsdProfile';
export { tableToCsv, tableToMarkdown } from './tableExport';
export {
  EXTENSION_PATH_KINDS,
  GENERIC_NAME_ATTRIBUTES,
  compareExtensionPoints,
  extensionImpact,
  findExtensionPoints,
  type ExtensionCell,
  type ExtensionColumn,
  type ExtensionImpact,
  type ExtensionPath,
  type ExtensionPathKind,
  type ExtensionPoint,
  type ExtensionRow,
} from './xsdExtension';
export {
  analyzeReachability,
  suggestRootElements,
  type ReachCategory,
  type ReachItem,
  type ReachOptions,
  type ReachResult,
  type UnusedType,
} from './xsdReach';
export {
  NOTE_MARKS,
  mergeNotes,
  notesToCsv,
  notesToMarkdown,
  parseNoteSet,
  removeNote,
  serializeNoteSet,
  upsertNote,
  type NoteMark,
  type NoteRenderContext,
  type XsdNote,
  type XsdNoteSet,
} from './xsdNotes';
export {
  compareXsdDecls,
  findSimilarDecls,
  type CompareRow,
  type CompareSide,
  type CompareStatus,
  type SimilarPair,
  type XsdComparison,
} from './xsdCompare';
export {
  diffXsdVersions,
  type VersionChangeField,
  type VersionDiffEntry,
  type VersionDiffStatus,
  type VersionFieldChange,
  type VersionMemberChange,
  type XsdVersionDiff,
} from './xsdVersionDiff';
export {
  DEFAULT_REL_KINDS,
  REL_EDGE_KINDS,
  ancestorPaths,
  buildDeclGraph,
  buildNameGraph,
  hubRows,
  impactOf,
  neighborhood,
  relationMatrix,
  type AncestorPaths,
  type HubRow,
  type Impact,
  type Neighborhood,
  type NeighborhoodOptions,
  type RelEdge,
  type RelEdgeKind,
  type RelGraph,
  type RelNode,
  type RelPath,
} from './xsdRelations';
export {
  renderReferenceHtml,
  renderReferenceMarkdown,
  type ReferenceLabels,
} from './xsdReferenceExport';
export {
  CONTENT_KINDS,
  LAYER_ORDER,
  buildLayerMap,
  contentKindOf,
  contentKindOfType,
  elementContentKinds,
  type ContentKind,
  type LayerEntry,
  type LayerFlow,
  type LayerId,
  type LayerMap,
  type LayerOptions,
} from './xsdLayers';
export {
  buildXsdOverview,
  classifyDesignStyle,
  type DesignStyle,
  type DesignStyleInfo,
  type DocCoverage,
  type OverviewRoot,
  type XsdOverview,
} from './xsdOverview';
export {
  buildContentAutomaton,
  checkSequence,
  contentOfTarget,
  serializeComposed,
  type AllowedChild,
  type Approximation,
  type ChildTarget,
  type ComposedElement,
  type ContentAutomaton,
  type ModelState,
  type SequenceCheck,
  type SequenceReason,
} from './xsdContentModel';
export {
  compareUsage,
  pairKey,
  scanInstanceStructure,
  type ElementUsage,
  type InstanceUsage,
  type PairUsage,
  type UsageComparison,
  type UsageFinding,
  type UsageRow,
} from './xsdUsage';
export {
  buildDataTypeMap,
  exampleForPattern,
  isBuiltinType,
  type BuiltinUse,
  type DataTypeMap,
  type DataTypeNode,
} from './xsdDataTypes';
export {
  extractType,
  listEditableParticles,
  renameDeclaration,
  setOccurs,
  toggleCompositor,
  type EditFailure,
  type EditResult,
  type EditableParticle,
  type TextEdit,
} from './xsdEdit';
