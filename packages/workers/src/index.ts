export {
  createAnalysisWorkerClient,
  createWellFormednessWorkerClient,
  createXPathQueryWorkerClient,
  createXPathWorkerClient,
  DEFAULT_XPATH_QUERY_TIMEOUT_MS,
  DEFAULT_ANALYSIS_TIMEOUT_MS,
  DEFAULT_FORMAT_TIMEOUT_MS,
  LARGE_TIER_TIMEOUT_MS,
  type AnalysisWorkerClient,
  type AnalysisWorkerClientOptions,
  type WellFormednessWorkerClient,
  type WellFormednessWorkerClientOptions,
  type WorkerAnalysisCallOptions,
  type WorkerCallResult,
  type WorkerCheckCallOptions,
  type WorkerErrorEventLike,
  type WorkerFormatCallOptions,
  type WorkerFormatCallResult,
  type WorkerLike,
  type WorkerMessageEventLike,
  type WorkerOutlineCallResult,
  type WorkerStatsCallResult,
  type WorkerXPathCallOptions,
  type WorkerXPathCallResult,
  type WorkerXPathEvalCallResult,
  type XPathQueryWorkerClient,
  type XPathWorkerClient,
  type XPathWorkerClientOptions,
} from './client';
export { handleWorkerRequest } from './handler';
export {
  isWorkerResponse,
  WORKER_PROTOCOL_VERSION,
  type BuildOutlineRequest,
  type BuildOutlineSuccessResponse,
  type CheckWellFormednessRequest,
  type CheckWellFormednessSuccessResponse,
  type ComputeXmlStatsFromBytesRequest,
  type ComputeXmlStatsFromBytesSuccessResponse,
  type ComputeXmlStatsRequest,
  type ComputeXmlStatsSuccessResponse,
  type FormatXmlRequest,
  type FormatXmlSuccessResponse,
  type FormatXmlWorkerOptions,
  type EvaluateXPathRequest,
  type EvaluateXPathSuccessResponse,
  type GetXPathAtOffsetRequest,
  type GetXPathAtOffsetSuccessResponse,
  type WorkerErrorCode,
  type WorkerErrorResponse,
  type WorkerRequest,
  type WorkerResponse,
  type WorkerSuccessResponse,
} from './protocol';
// The XSD engine (`xsdEngine.ts`) is deliberately not exported: only `xsdWorker.ts` imports it,
// so the libxml2 WASM stays out of the main bundle (ADR-0018).
export {
  createXsdWorkerClient,
  DEFAULT_XSD_TIMEOUT_MS,
  type XsdCallResult,
  type XsdWorkerClient,
  type XsdWorkerClientOptions,
} from './xsdClient';
export {
  isXsdResponse,
  XSD_PROTOCOL_VERSION,
  type XsdOutcome,
  type XsdResponse,
  type XsdValidateRequest,
  type XsdValidationResult,
} from './xsdProtocol';
// The DTD engine (`dtdEngine.ts`) is deliberately not exported: only `dtdWorker.ts` imports it,
// so the libxml2 WASM stays out of the main bundle.
export {
  createDtdWorkerClient,
  DEFAULT_DTD_TIMEOUT_MS,
  type DtdCallResult,
  type DtdWorkerClient,
  type DtdWorkerClientOptions,
} from './dtdClient';
export {
  DTD_PROTOCOL_VERSION,
  isDtdOutcome,
  isDtdResponse,
  isDtdValidateRequest,
  type DtdErrorCode,
  type DtdErrorResponse,
  type DtdOutcome,
  type DtdResponse,
  type DtdValidateRequest,
  type DtdValidateSuccessResponse,
  type DtdValidationResult,
} from './dtdProtocol';
// The Schematron engine (`schematronEngine.ts`) is only imported by `schematronWorker.ts`, so the
// interpreter stays out of the main bundle.
export {
  createSchematronWorkerClient,
  DEFAULT_SCHEMATRON_TIMEOUT_MS,
  type SchematronCallResult,
  type SchematronWorkerClient,
  type SchematronWorkerClientOptions,
} from './schematronClient';
export {
  isSchematronOutcome,
  isSchematronResponse,
  isSchematronValidateRequest,
  SCHEMATRON_PROTOCOL_VERSION,
  type SchematronErrorCode,
  type SchematronErrorResponse,
  type SchematronOutcome,
  type SchematronResponse,
  type SchematronValidateRequest,
  type SchematronValidateSuccessResponse,
  type SchematronValidationOutput,
} from './schematronProtocol';
// The XSLT engine (`xsltEngine.ts`) is deliberately not exported: only `xsltWorker.ts` imports it,
// so the libxslt WASM stays out of the main bundle (ADR-0019).
export {
  createXsltWorkerClient,
  DEFAULT_XSLT_TIMEOUT_MS,
  type XsltCallResult,
  type XsltTransformInput,
  type XsltWorkerClient,
  type XsltWorkerClientOptions,
} from './xsltClient';
export {
  isXsltOutcome,
  isXsltResponse,
  isXsltTransformRequest,
  XSLT_PROTOCOL_VERSION,
  type XsltErrorCode,
  type XsltErrorResponse,
  type XsltOutcome,
  type XsltOutputMethod,
  type XsltResponse,
  type XsltTransformRequest,
  type XsltTransformResult,
  type XsltTransformSuccessResponse,
} from './xsltProtocol';
export {
  parseXsltStderr,
  stderrEntriesToDiagnostics,
  XSLT_DIAGNOSTIC_KEYS,
  type StderrEntry,
} from './xsltDiagnostics';
export {
  createDiffWorkerClient,
  DEFAULT_DIFF_TIMEOUT_MS,
  type DiffCallResult,
  type DiffWorkerClient,
  type DiffWorkerClientOptions,
} from './diffClient';
export {
  DIFF_PROTOCOL_VERSION,
  isDiffRequest,
  isDiffResponse,
  type DiffErrorCode,
  type DiffErrorResponse,
  type DiffRequest,
  type DiffResponse,
  type DiffSuccessResponse,
} from './diffProtocol';
export {
  createZipWorkerClient,
  DEFAULT_ZIP_TIMEOUT_MS,
  type ZipCallResult,
  type ZipWorkerClient,
} from './zipClient';
export {
  isZipRequest,
  isZipResponse,
  ZIP_PROTOCOL_VERSION,
  type ZipRequest,
  type ZipResponse,
} from './zipProtocol';
export {
  createXPath31WorkerClient,
  DEFAULT_XPATH31_TIMEOUT_MS,
  type XPath31CallResult,
  type XPath31WorkerClient,
} from './xpath31Client';
export {
  isXPath31Request,
  isXPath31Response,
  XPATH31_PROTOCOL_VERSION,
  type XPath31Request,
  type XPath31Response,
} from './xpath31Protocol';
