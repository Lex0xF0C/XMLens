import {
  convertLineEndings,
  detectLineEnding,
  detectXmlEncoding,
  formatXml,
  normalizeXmlEncodingLabel,
  type Diagnostic,
  type EncodingDetectionSource,
  type FormatXmlResult,
  type IndentStyle,
  type LineEnding,
  utf8ByteLengthOfString,
} from '@xmlens/core';

export const ENCODING_OVERRIDE_OPTIONS = [
  'auto',
  'UTF-8',
  'UTF-16LE',
  'UTF-16BE',
  'Shift_JIS',
  'EUC-JP',
  'ISO-2022-JP',
  'windows-1252',
] as const;

export type EncodingOverride = (typeof ENCODING_OVERRIDE_OPTIONS)[number];

export type DecodeXmlResult =
  | {
      readonly ok: true;
      readonly text: string;
      readonly encoding: string;
      readonly assumedEncoding: string;
      readonly hasBom: boolean;
      readonly source: EncodingDetectionSource | 'override';
      readonly declaredEncoding?: string;
      readonly diagnostics: readonly Diagnostic[];
    }
  | {
      readonly ok: false;
      readonly failureReason: 'unsupported' | 'decode-error';
      readonly encoding: string;
      readonly hasBom: boolean;
      readonly source: EncodingDetectionSource | 'override';
      readonly declaredEncoding?: string;
      readonly detail: string;
      readonly diagnostics: readonly Diagnostic[];
    };

function createUnknownFallbackDiagnostic(
  requested: string,
  fallback: string,
  detail: string,
): Diagnostic {
  return {
    severity: 'warning',
    code: 'XML_UNKNOWN_ENCODING_FALLBACK',
    messageKey: 'diagnostics.encoding.unknownFallback',
    params: {
      requested,
      fallback,
      detail,
    },
    range: { line: 1, column: 1, offset: 0 },
    source: 'core',
  };
}

function createDecodeErrorDiagnostic(encoding: string, detail: string): Diagnostic {
  return {
    severity: 'error',
    code: 'XML_DECODE_ERROR',
    messageKey: 'diagnostics.encoding.decodeError',
    params: {
      encoding,
      detail,
    },
    range: { line: 1, column: 1, offset: 0 },
    source: 'core',
  };
}

function hasMatchingBom(
  detectedBomLength: 0 | 2 | 3 | 4,
  detectedEncoding: string,
  activeEncoding: string,
): boolean {
  if (detectedBomLength === 0) {
    return false;
  }
  const activeNorm = normalizeXmlEncodingLabel(activeEncoding);
  if (detectedEncoding === 'UTF-8') {
    return activeNorm === 'UTF-8';
  }
  if (detectedEncoding === 'UTF-16LE') {
    return activeNorm === 'UTF-16LE' || activeNorm === 'UTF-16';
  }
  if (detectedEncoding === 'UTF-16BE') {
    return activeNorm === 'UTF-16BE' || activeNorm === 'UTF-16';
  }
  return detectedEncoding === activeNorm;
}

const sharedUtf8Encoder = new TextEncoder();

/**
 * Returns the exact UTF-8 byte length of a JavaScript string using Web Platform `TextEncoder`.
 */
export function utf8ByteLength(text: string): number {
  return sharedUtf8Encoder.encode(text).byteLength;
}

export interface NormalizedEditorText {
  readonly text: string;
  readonly lineEnding: LineEnding;
}

/**
 * Detects the dominant line-ending style (`LF` or `CRLF`) from decoded file text
 * before normalizing all line breaks (`CRLF` and standalone `CR`) to `\n` so
 * in-memory checks match `<textarea>.value` offsets.
 */
export function normalizeDecodedTextForEditor(decodedText: string): NormalizedEditorText {
  return {
    text: convertLineEndings(decodedText, 'LF'),
    lineEnding: detectLineEnding(decodedText),
  };
}

/**
 * Decodes raw XML file bytes using XML 1.0 Appendix F detection (unless overridden) and
 * `TextDecoder(..., { fatal: true })`. DOM-free so it can be unit-tested in Node.
 */
export function decodeXmlBytes(bytes: Uint8Array, override: string = 'auto'): DecodeXmlResult {
  const detection = detectXmlEncoding(bytes);

  if (override === 'auto') {
    const hasBom = detection.bomLength > 0;
    if (!detection.supported) {
      const isDeclarationMismatch = detection.diagnostics.some(
        (d) => d.code === 'XML_ENCODING_DECLARATION_MISMATCH',
      );
      const firstDiagDetail = detection.diagnostics[0]?.params?.detail;
      const detail =
        typeof firstDiagDetail === 'string'
          ? firstDiagDetail
          : `Unsupported encoding: ${detection.encoding}`;
      return {
        ok: false,
        failureReason: isDeclarationMismatch ? 'decode-error' : 'unsupported',
        encoding: detection.encoding,
        hasBom,
        source: detection.source,
        detail,
        diagnostics: detection.diagnostics,
        ...(detection.declaredEncoding !== undefined
          ? { declaredEncoding: detection.declaredEncoding }
          : {}),
      };
    }

    const diagnostics: Diagnostic[] = [...detection.diagnostics];
    let effectiveEncoding = detection.encoding;
    let assumedEncoding =
      detection.source === 'declaration' && detection.declaredEncoding !== undefined
        ? detection.declaredEncoding
        : detection.encoding;

    let decoder: TextDecoder;
    try {
      decoder = new TextDecoder(detection.encoding, { fatal: true });
    } catch (err: unknown) {
      if (err instanceof RangeError) {
        diagnostics.push(createUnknownFallbackDiagnostic(detection.encoding, 'UTF-8', err.message));
        effectiveEncoding = 'UTF-8';
        assumedEncoding = 'UTF-8';
        decoder = new TextDecoder('UTF-8', { fatal: true });
      } else {
        throw err;
      }
    }

    try {
      const text = decoder.decode(bytes);
      return {
        ok: true,
        text,
        encoding: effectiveEncoding,
        assumedEncoding,
        hasBom,
        source: detection.source,
        diagnostics,
        ...(detection.declaredEncoding !== undefined
          ? { declaredEncoding: detection.declaredEncoding }
          : {}),
      };
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      diagnostics.push(createDecodeErrorDiagnostic(effectiveEncoding, detail));
      return {
        ok: false,
        failureReason: 'decode-error',
        encoding: effectiveEncoding,
        hasBom,
        source: detection.source,
        detail,
        diagnostics,
        ...(detection.declaredEncoding !== undefined
          ? { declaredEncoding: detection.declaredEncoding }
          : {}),
      };
    }
  }

  const normalizedOverride = normalizeXmlEncodingLabel(override);
  const diagnostics: Diagnostic[] = [];
  let effectiveEncoding = normalizedOverride;
  let decoder: TextDecoder;

  try {
    decoder = new TextDecoder(normalizedOverride, { fatal: true });
  } catch (err: unknown) {
    if (err instanceof RangeError) {
      diagnostics.push(createUnknownFallbackDiagnostic(override, 'UTF-8', err.message));
      effectiveEncoding = 'UTF-8';
      decoder = new TextDecoder('UTF-8', { fatal: true });
    } else {
      throw err;
    }
  }

  const hasBom = hasMatchingBom(detection.bomLength, detection.encoding, effectiveEncoding);

  try {
    const text = decoder.decode(bytes);
    return {
      ok: true,
      text,
      encoding: effectiveEncoding,
      assumedEncoding: effectiveEncoding,
      hasBom,
      source: 'override',
      diagnostics,
      ...(detection.declaredEncoding !== undefined
        ? { declaredEncoding: detection.declaredEncoding }
        : {}),
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    diagnostics.push(createDecodeErrorDiagnostic(effectiveEncoding, detail));
    return {
      ok: false,
      failureReason: 'decode-error',
      encoding: effectiveEncoding,
      hasBom,
      source: 'override',
      detail,
      diagnostics,
      ...(detection.declaredEncoding !== undefined
        ? { declaredEncoding: detection.declaredEncoding }
        : {}),
    };
  }
}

export interface BinaryFileLike {
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type LoadAndDecodeFileResult =
  | { readonly status: 'too-large' }
  | { readonly status: 'read-error'; readonly detail: string }
  | {
      /** Larger than the editable limit: the raw bytes are kept for read-only/streaming handling. */
      readonly status: 'huge';
      readonly bytes: Uint8Array;
    }
  | {
      readonly status: 'decoded';
      readonly bytes: Uint8Array;
      readonly decoded: DecodeXmlResult;
    };

export interface FileSizeLimits {
  /** Largest decoded (LF-normalized UTF-8) document that is loaded into the editor. */
  readonly maxEditableBytes: number;
  /** Largest raw file that is accepted at all (read-only above `maxEditableBytes`). */
  readonly maxFileBytes: number;
}

/**
 * Shared file-opening pipeline used by both the file picker and drag-and-drop (`ADR-0017`):
 * refuses files above `maxFileBytes` before/after reading to protect memory, returns `huge` (raw
 * bytes only, no full decode) above `maxEditableBytes`, otherwise decodes and returns `huge` when
 * the decoded UTF-8 length still exceeds `maxEditableBytes` (for example expanded legacy encodings).
 */
export async function loadAndDecodeXmlFile(
  file: BinaryFileLike,
  limits: FileSizeLimits,
  override: string = 'auto',
): Promise<LoadAndDecodeFileResult> {
  if (file.size > limits.maxFileBytes) {
    return { status: 'too-large' };
  }

  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.byteLength > limits.maxFileBytes) {
      return { status: 'too-large' };
    }
    if (bytes.byteLength > limits.maxEditableBytes) {
      return { status: 'huge', bytes };
    }
    const decoded = decodeXmlBytes(bytes, override);
    if (
      decoded.ok &&
      utf8ByteLengthOfString(convertLineEndings(decoded.text, 'LF')) > limits.maxEditableBytes
    ) {
      return { status: 'huge', bytes };
    }
    return {
      status: 'decoded',
      bytes,
      decoded,
    };
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return { status: 'read-error', detail };
  }
}

export interface DataTransferLike<TFile extends BinaryFileLike = BinaryFileLike> {
  readonly types?: ArrayLike<string> | Iterable<string> | null;
  readonly files?: ArrayLike<TFile> | null;
}

/**
 * Returns true only when a drag-and-drop DataTransfer payload advertises file items (`'Files'`).
 */
export function isFileDataTransfer(dataTransfer: DataTransferLike | null | undefined): boolean {
  if (!dataTransfer?.types) {
    return false;
  }
  return Array.from(dataTransfer.types).includes('Files');
}

/**
 * Extracts only the first dropped file when `dataTransfer` contains files.
 */
export function pickFirstDroppedFile<TFile extends BinaryFileLike>(
  dataTransfer: DataTransferLike<TFile> | null | undefined,
): TFile | null {
  if (!isFileDataTransfer(dataTransfer)) {
    return null;
  }
  return dataTransfer?.files?.[0] ?? null;
}

export type FormatFailureReason = 'invalid' | 'output-too-large' | 'internal-error';

/**
 * Classifies a failed `formatXml` result so UI callers separate parser well-formedness rejections,
 * output-size guard rejections (`XML_FORMAT_OUTPUT_TOO_LARGE`), and internal formatter errors.
 */
export function classifyFormatFailure(diagnostics: readonly Diagnostic[]): FormatFailureReason {
  if (diagnostics.some((diag) => diag.code === 'XML_FORMAT_OUTPUT_TOO_LARGE')) {
    return 'output-too-large';
  }
  if (diagnostics.some((diag) => diag.source === 'parser' && diag.severity === 'error')) {
    return 'invalid';
  }
  return 'internal-error';
}

/**
 * Enforces the UTF-8 byte limit on formatted output so multi-byte documents within the UTF-16
 * character cap cannot exceed the editor preview byte ceiling.
 */
export function enforceFormattedByteLimit(
  result: FormatXmlResult,
  maxUtf8Bytes: number,
): FormatXmlResult {
  if (!result.ok) {
    return result;
  }
  const actualBytes = utf8ByteLength(result.formatted);
  if (actualBytes <= maxUtf8Bytes) {
    return result;
  }
  return {
    ok: false,
    diagnostics: [
      {
        severity: 'error',
        code: 'XML_FORMAT_OUTPUT_TOO_LARGE',
        messageKey: 'diagnostics.xml.formatOutputTooLargeBytes',
        params: {
          limit: maxUtf8Bytes,
          detail: `Formatted output (${actualBytes} UTF-8 bytes) exceeds the ${maxUtf8Bytes}-byte limit.`,
        },
        range: { line: 1, column: 1, offset: 0 },
        source: 'core',
      },
    ],
    elementCount: result.elementCount,
    truncatedDiagnostics: result.truncatedDiagnostics,
    ...(result.rootElement !== undefined ? { rootElement: result.rootElement } : {}),
  };
}

export interface ResolveFormatWorkerOptionsInput {
  readonly indentStyle: IndentStyle;
  readonly hasLoadedFile: boolean;
  readonly isModifiedSinceLoad: boolean;
  readonly assumedEncoding?: string;
  readonly maxOutputChars?: number;
}

export interface ResolvedFormatWorkerOptions {
  readonly indentStyle: IndentStyle;
  readonly maxOutputChars?: number;
  readonly assumedEncoding?: string;
}

/**
 * Builds serializable worker options for `formatXml`, forwarding `assumedEncoding` only while the
 * buffer remains unmodified from disk so failure diagnostics omit spurious encoding notes.
 */
export function resolveFormatWorkerOptions(
  input: ResolveFormatWorkerOptionsInput,
): ResolvedFormatWorkerOptions {
  const forwardEncoding =
    input.hasLoadedFile && !input.isModifiedSinceLoad && input.assumedEncoding !== undefined;
  return {
    indentStyle: input.indentStyle,
    ...(input.maxOutputChars !== undefined ? { maxOutputChars: input.maxOutputChars } : {}),
    ...(forwardEncoding ? { assumedEncoding: input.assumedEncoding } : {}),
  };
}

export interface FormatEditorXmlContext {
  readonly text: string;
  readonly indentStyle: IndentStyle;
  readonly hasLoadedFile: boolean;
  readonly isModifiedSinceLoad: boolean;
  readonly assumedEncoding?: string;
  readonly maxOutputChars?: number;
  readonly maxOutputUtf8Bytes?: number;
}

/**
 * Synchronously formats editor text using `formatXml` with the same encoding/size policies used by
 * the worker path. Kept DOM-free for unit testing.
 */
export function formatEditorXml(context: FormatEditorXmlContext): FormatXmlResult {
  const workerOpts = resolveFormatWorkerOptions(context);
  const rawResult = formatXml(context.text, {
    indentStyle: workerOpts.indentStyle,
    ...(workerOpts.maxOutputChars !== undefined
      ? { maxOutputChars: workerOpts.maxOutputChars }
      : {}),
    ...(workerOpts.assumedEncoding !== undefined
      ? { wellFormednessOptions: { assumedEncoding: workerOpts.assumedEncoding } }
      : {}),
  });
  return context.maxOutputUtf8Bytes !== undefined
    ? enforceFormattedByteLimit(rawResult, context.maxOutputUtf8Bytes)
    : rawResult;
}

export interface AsyncFormatDiscardCheck {
  readonly requestEpoch: number;
  readonly currentEpoch: number;
  readonly sentText: string;
  readonly currentText: string;
  readonly isComposing?: boolean;
}

/**
 * Returns true if an async worker format result is stale (IME composition active, epoch
 * superseded, or editor text changed while formatting was in flight) and must be discarded without
 * mutating editor text or status.
 */
export function shouldDiscardAsyncFormatResult(state: AsyncFormatDiscardCheck): boolean {
  return (
    state.isComposing === true ||
    state.requestEpoch !== state.currentEpoch ||
    state.sentText !== state.currentText
  );
}
