/** DOM-free helpers for the XSLT transformation dialog (`ADR-0019`). */
import type { Diagnostic } from '@xmlens/core';
import { BUNDLE_HARD_LIMITS } from '@xmlens/project';
import {
  XSLT_DIAGNOSTIC_KEYS,
  type XsltCallResult,
  type XsltOutcome,
  type XsltOutputMethod,
} from '@xmlens/workers';

/** Largest single selected file accepted (matches the bundle builder's per-file hard limit). */
export const XSLT_MAX_FILE_BYTES = BUNDLE_HARD_LIMITS.maxBytesPerFile;

const STYLESHEET_NAME = /\.(xsl|xslt)$/i;

export function isStylesheetPath(path: string): boolean {
  return STYLESHEET_NAME.test(path);
}

/** Filters and sorts stylesheet paths within a Project. */
export function listProjectStylesheetPaths(paths: readonly string[]): string[] {
  return paths.filter(isStylesheetPath).sort();
}

/** Keeps the current selection when still available, otherwise picks the first. */
export function resolveSelectedPath(
  current: string | null,
  available: readonly string[],
): string | null {
  if (current !== null && available.includes(current)) {
    return current;
  }
  return available[0] ?? null;
}

/** Outcome of the last XSLT run (`timeout` is added by the app when the worker is stopped). */
export type XsltRunOutcome = XsltOutcome | 'timeout';

export interface XsltRunResult {
  readonly outcome: XsltRunOutcome;
  readonly output: string | null;
  readonly outputMethod: XsltOutputMethod;
  readonly diagnostics: readonly Diagnostic[];
}

/** Maps a worker call result into a UI result (`null` when cancelled). */
export function mapXsltCallResult(call: XsltCallResult): XsltRunResult | null {
  switch (call.status) {
    case 'cancelled':
      return null;
    case 'ok':
      return {
        outcome: call.result.outcome,
        output: call.result.output,
        outputMethod: call.result.outputMethod,
        diagnostics: call.result.diagnostics,
      };
    case 'timeout':
      return {
        outcome: 'timeout',
        output: null,
        outputMethod: 'xml',
        diagnostics: [
          {
            severity: 'error',
            code: 'XSLT_TIMEOUT',
            messageKey: XSLT_DIAGNOSTIC_KEYS.TIMEOUT,
            source: 'xslt',
          },
        ],
      };
    case 'error':
      return {
        outcome: 'engine-error',
        output: null,
        outputMethod: 'xml',
        diagnostics: [
          {
            severity: 'error',
            code: 'XSLT_ENGINE_ERROR',
            messageKey: XSLT_DIAGNOSTIC_KEYS.ENGINE_ERROR,
            params: { detail: call.message },
            source: 'xslt',
          },
        ],
      };
  }
}

export interface ParsedXsltParams {
  readonly params: Readonly<Record<string, string>>;
  /** 1-based line numbers that are neither blank, a `#` comment, nor `name=value`. */
  readonly invalidLines: readonly number[];
}

const PARAM_NAME = /^[\p{L}_][\p{L}\p{N}._-]*$/u;

/**
 * Parses the parameter box: one `name=value` per line (the value keeps its inner spaces),
 * blank lines and `#` comments are ignored. Values are later passed as XPath string literals.
 */
export function parseXsltParams(text: string): ParsedXsltParams {
  const params: Record<string, string> = {};
  const invalidLines: number[] = [];
  const lines = text.split(/\r\n|\r|\n/);
  lines.forEach((raw, index) => {
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) {
      return;
    }
    const eq = raw.indexOf('=');
    const name = eq < 0 ? '' : raw.slice(0, eq).trim();
    if (eq < 0 || !PARAM_NAME.test(name)) {
      invalidLines.push(index + 1);
      return;
    }
    params[name] = raw.slice(eq + 1);
  });
  return { params, invalidLines };
}

/** Result tab file name by output method, derived from the source document name when known. */
export function outputFileName(method: XsltOutputMethod, sourceName: string | null): string {
  const ext = method === 'html' ? 'html' : method === 'text' ? 'txt' : 'xml';
  const base = (sourceName ?? '').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, '');
  return `${base === '' ? 'result' : `${base}-result`}.${ext}`;
}
