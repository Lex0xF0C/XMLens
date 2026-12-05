import type { Diagnostic } from '@xmlens/core';

/** Message keys of XSLT diagnostics (locale entries live in `locales/*.json`). */
export const XSLT_DIAGNOSTIC_KEYS = {
  STYLESHEET_ERROR: 'diagnostics.xslt.stylesheetError',
  STYLESHEET_WARNING: 'diagnostics.xslt.stylesheetWarning',
  TRANSFORM_ERROR: 'diagnostics.xslt.transformError',
  TRANSFORM_FAILED: 'diagnostics.xslt.transformFailed',
  SOURCE_ERROR: 'diagnostics.xslt.sourceError',
  MESSAGE: 'diagnostics.xslt.message',
  ENGINE_ERROR: 'diagnostics.xslt.engineError',
  UNSUPPORTED: 'diagnostics.xslt.unsupported',
  UNRESOLVED_REFERENCE: 'diagnostics.xslt.unresolvedReference',
  REFUSED_ACCESS: 'diagnostics.xslt.refusedAccess',
  TIMEOUT: 'diagnostics.xslt.timeout',
} as const;

/** One logical entry recovered from libxslt / libxml2 standard-error text. */
export interface StderrEntry {
  readonly kind:
    'parser-error' | 'parser-warning' | 'compilation-error' | 'runtime-error' | 'message';
  readonly file?: string;
  readonly line?: number;
  /** Instruction element name for compilation and runtime errors. */
  readonly element?: string;
  readonly detail: string;
}

const PARSER_RE =
  /^(.+?):(\d+): (parser error|parser warning|error|warning|validity error) : (.*)$/;
const XSLT_RE = /^(compilation|runtime) error: file (.+?) line (\d+) element (.+)$/;
const CARET_RE = /^\s*\^\s*$/;
const XPATH_ERROR_RE = /^XPath error : (.*)$/;

/**
 * Turns the text libxslt writes to standard error into structured entries. libxslt has no
 * structured diagnostics, so this recognizes the three documented line shapes (`file:line:
 * parser error : …` with its two context lines, `compilation|runtime error: file F line N element E`
 * with trailing detail lines, and `XPath error : …` preceding a runtime error). Any other line
 * before the first error header is `xsl:message` output; after a header it is detail of that error.
 */
export function parseXsltStderr(lines: readonly string[]): StderrEntry[] {
  const out: StderrEntry[] = [];
  // Mutable builders are converted to readonly entries at the end.
  interface Builder {
    kind: StderrEntry['kind'];
    file?: string;
    line?: number;
    element?: string;
    details: string[];
  }
  const builders: Builder[] = [];
  let pendingXPath: string[] = [];
  let current: Builder | null = null;

  for (let i = 0; i < lines.length; i += 1) {
    const raw = (lines[i] ?? '').replace(/\r$/, '');
    if (raw.trim() === '') {
      continue;
    }
    const parser = PARSER_RE.exec(raw);
    if (parser !== null) {
      const warning = (parser[3] ?? '').includes('warning');
      const b: Builder = {
        kind: warning ? 'parser-warning' : 'parser-error',
        file: parser[1] ?? '',
        line: Number(parser[2]),
        details: [(parser[4] ?? '').trim()],
      };
      // The next two lines are the offending source line and a caret marker.
      if (CARET_RE.test(lines[i + 2] ?? '')) {
        i += 2;
      }
      builders.push(b);
      current = b;
      pendingXPath = [];
      continue;
    }
    const xslt = XSLT_RE.exec(raw);
    if (xslt !== null) {
      const b: Builder = {
        kind: xslt[1] === 'compilation' ? 'compilation-error' : 'runtime-error',
        file: xslt[2] ?? '',
        line: Number(xslt[3]),
        element: (xslt[4] ?? '').trim(),
        details: pendingXPath,
      };
      pendingXPath = [];
      builders.push(b);
      current = b;
      continue;
    }
    const xpath = XPATH_ERROR_RE.exec(raw);
    if (xpath !== null) {
      pendingXPath.push((xpath[1] ?? '').trim());
      continue;
    }
    if (current === null) {
      builders.push({ kind: 'message', details: [raw.trim()] });
    } else {
      current.details.push(raw.trim());
    }
  }
  for (const b of builders) {
    out.push({
      kind: b.kind,
      ...(b.file !== undefined ? { file: b.file } : {}),
      ...(b.line !== undefined ? { line: b.line } : {}),
      ...(b.element !== undefined ? { element: b.element } : {}),
      detail: b.details.join(' ').trim(),
    });
  }
  return out;
}

/** Maps parsed entries to diagnostics; `sourceUri` tells source errors from stylesheet errors. */
export function stderrEntriesToDiagnostics(
  entries: readonly StderrEntry[],
  sourceUri: string,
): Diagnostic[] {
  return entries.map((entry): Diagnostic => {
    const where =
      entry.file !== undefined && entry.line !== undefined
        ? { file: entry.file, line: entry.line }
        : { file: '', line: 0 };
    switch (entry.kind) {
      case 'message':
        return {
          severity: 'info',
          code: 'XSLT_MESSAGE',
          messageKey: XSLT_DIAGNOSTIC_KEYS.MESSAGE,
          params: { text: entry.detail },
          source: 'xslt',
        };
      case 'parser-warning':
        return {
          severity: 'warning',
          code: 'XSLT_PARSER_WARNING',
          messageKey: XSLT_DIAGNOSTIC_KEYS.STYLESHEET_WARNING,
          params: { ...where, detail: entry.detail },
          source: 'xslt',
        };
      case 'parser-error': {
        const inSource = where.file === sourceUri;
        return {
          severity: 'error',
          code: inSource ? 'XSLT_SOURCE_ERROR' : 'XSLT_STYLESHEET_PARSE_ERROR',
          messageKey: inSource
            ? XSLT_DIAGNOSTIC_KEYS.SOURCE_ERROR
            : XSLT_DIAGNOSTIC_KEYS.STYLESHEET_ERROR,
          params: { ...where, detail: entry.detail },
          source: 'xslt',
        };
      }
      case 'compilation-error':
        return {
          severity: 'error',
          code: 'XSLT_COMPILATION_ERROR',
          messageKey: XSLT_DIAGNOSTIC_KEYS.STYLESHEET_ERROR,
          params: {
            ...where,
            detail:
              entry.element !== undefined ? `<${entry.element}> ${entry.detail}` : entry.detail,
          },
          source: 'xslt',
        };
      case 'runtime-error':
        return {
          severity: 'error',
          code: 'XSLT_RUNTIME_ERROR',
          messageKey: XSLT_DIAGNOSTIC_KEYS.TRANSFORM_ERROR,
          params: {
            ...where,
            detail:
              entry.element !== undefined ? `<${entry.element}> ${entry.detail}` : entry.detail,
          },
          source: 'xslt',
        };
    }
  });
}

/** Whether any entry is an error that makes the run a failure (libxslt otherwise continues). */
export function hasErrorEntry(entries: readonly StderrEntry[]): boolean {
  return entries.some((e) => e.kind !== 'message' && e.kind !== 'parser-warning');
}
