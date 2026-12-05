/**
 * XSLT 1.0 adapter over `@pretextbook/libxslt-wasm` (`ADR-0019`). It reads stylesheet, includes,
 * imports, and `document()` targets only from the supplied `ResourceBundle` and never reaches
 * storage, host files, or the network. The WASM module is imported lazily so it stays out of every
 * chunk except the XSLT worker.
 *
 * The package resolves `xsl:include`, `xsl:import`, and `document()` through the global `fetch`
 * (JSPI), and libxslt writes diagnostics to the console. Both hooks are therefore installed
 * BEFORE the module is imported (its glue binds `console` at load time): `fetch` serves bundle
 * bytes and answers 404 for everything else; console lines are captured per run.
 */
import type { Diagnostic } from '@xmlens/core';
import { toEngineFileMap, type ResourceBundle } from '@xmlens/project';
import type { XsltOutputMethod, XsltTransformResult } from './xsltProtocol';
import {
  hasErrorEntry,
  parseXsltStderr,
  stderrEntriesToDiagnostics,
  XSLT_DIAGNOSTIC_KEYS,
} from './xsltDiagnostics';

/** Minimal surface of the engine used here (kept independent of the package's type files). */
export interface XsltDocumentLike {
  delete(): void;
}
export interface XsltStylesheetLike extends XsltDocumentLike {
  apply(doc: XsltDocumentLike, params?: Record<string, string>): Promise<XsltDocumentLike>;
  applyToString(result: XsltDocumentLike): string;
}
export interface XsltLibrary {
  parseDocument(bytes: Uint8Array, url: string): Promise<XsltDocumentLike>;
  parseStylesheet(bytes: Uint8Array, url: string): Promise<XsltStylesheetLike>;
}

interface ActiveRun {
  readonly files: ReadonlyMap<string, Uint8Array>;
  readonly refused: string[];
  readonly lines: string[];
}

let active: ActiveRun | null = null;
let hooksInstalled = false;
const restorers: (() => void)[] = [];

/** Whether this environment can run the engine (JSPI: `WebAssembly.Suspending`). */
export function isXsltSupported(): boolean {
  return (
    typeof WebAssembly !== 'undefined' &&
    typeof (WebAssembly as unknown as { Suspending?: unknown }).Suspending === 'function'
  );
}

/** Installs the bundle-only `fetch` and the console capture. Idempotent. */
export function installXsltHooks(): void {
  if (hooksInstalled) {
    return;
  }
  hooksInstalled = true;
  const realFetch = globalThis.fetch?.bind(globalThis);
  const guardedFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : (input as Request).url;
    if (active === null) {
      // Module and WASM loading happens outside any run.
      if (realFetch === undefined) {
        throw new TypeError('fetch is unavailable');
      }
      return realFetch(input, init);
    }
    const bytes = active.files.get(url);
    if (bytes !== undefined) {
      return new Response(bytes.slice(), { status: 200 });
    }
    active.refused.push(url);
    return new Response('not in ResourceBundle', { status: 404 });
  };
  const previousFetch = globalThis.fetch;
  globalThis.fetch = guardedFetch as typeof fetch;
  restorers.push(() => {
    globalThis.fetch = previousFetch;
  });
  for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    const original = console[level].bind(console);
    const previous = console[level];
    console[level] = (...args: unknown[]): void => {
      if (active !== null) {
        active.lines.push(args.map(String).join(' '));
      } else {
        original(...args);
      }
    };
    restorers.push(() => {
      console[level] = previous;
    });
  }
}

/** Test helper: restores `fetch` and `console`. */
export function uninstallXsltHooks(): void {
  while (restorers.length > 0) {
    restorers.pop()?.();
  }
  hooksInstalled = false;
  active = null;
}

/** Loads the real engine; hooks are installed first. */
export async function loadXsltLibrary(): Promise<XsltLibrary> {
  installXsltHooks();
  const pkg = await import('@pretextbook/libxslt-wasm');
  const exslt = await import('@pretextbook/libxslt-wasm/exslt');
  for (const module of [
    'common',
    'math',
    'sets',
    'strings',
    'dates-and-times',
    'functions',
  ] as const) {
    try {
      exslt.registerModule(module);
    } catch {
      /* module not provided by this build */
    }
  }
  return {
    parseDocument: (bytes, url) => pkg.XmlDocument.from(bytes, { url }),
    parseStylesheet: (bytes, url) => pkg.XsltStylesheet.from(bytes, { url }),
  };
}

/** Quotes a value as an XPath 1.0 string literal (libxslt evaluates parameters as expressions). */
export function xpathStringLiteral(value: string): string {
  if (!value.includes("'")) {
    return `'${value}'`;
  }
  if (!value.includes('"')) {
    return `"${value}"`;
  }
  const parts = value.split("'").map((p) => `'${p}'`);
  return `concat(${parts.join(`, "'", `)})`;
}

const OUTPUT_METHOD_RE = /<(?:[\w.-]+:)?output\b[^>]*?\bmethod\s*=\s*(?:"([^"]*)"|'([^']*)')/;

/** Effective output method: `xsl:output/@method` when declared, else the XSLT 1.0 §16 default. */
export function detectOutputMethod(stylesheetText: string, output: string): XsltOutputMethod {
  const declared = (
    OUTPUT_METHOD_RE.exec(stylesheetText)
      ?.slice(1, 3)
      .find((v) => v !== undefined) ?? ''
  )
    .trim()
    .toLowerCase();
  if (declared === 'html' || declared === 'text' || declared === 'xml') {
    return declared;
  }
  const head = output.replace(/^\uFEFF/, '').trimStart();
  if (/^<html[\s>/]/i.test(head) || /^<!doctype\s+html/i.test(head)) {
    return 'html';
  }
  return head.startsWith('<') ? 'xml' : 'text';
}

function bundleDiagnostics(bundle: ResourceBundle): Diagnostic[] {
  const relevant = new Set(['xsl-import', 'xsl-include', 'xsl-document']);
  return bundle.unresolved
    .filter((item) => relevant.has(item.kind))
    .map((item): Diagnostic => ({
      severity: 'warning',
      code: 'XSLT_UNRESOLVED_REFERENCE',
      messageKey: XSLT_DIAGNOSTIC_KEYS.UNRESOLVED_REFERENCE,
      params: { documentUri: item.from, ref: item.ref, reason: item.reason },
      source: 'resolver',
    }));
}

function errorDiagnostic(key: string, code: string, detail: string): Diagnostic {
  return {
    severity: 'error',
    code,
    messageKey: key,
    params: { detail },
    source: 'xslt',
  };
}

export interface XsltRunInput {
  readonly bundle: ResourceBundle;
  readonly source: Uint8Array;
  readonly sourceUri: string;
  readonly params: Readonly<Record<string, string>>;
}

/**
 * Runs one transformation. Never throws for expected failures: stylesheet, source, and runtime
 * errors become structured diagnostics (`AGENTS.md` §5); engine text stays in `params.detail`.
 */
export async function runXslt(
  lib: XsltLibrary,
  input: XsltRunInput,
  supported: boolean = isXsltSupported(),
): Promise<XsltTransformResult> {
  const { bundle, source, sourceUri } = input;
  const base = bundleDiagnostics(bundle);
  const fail = (
    outcome: XsltTransformResult['outcome'],
    diagnostics: readonly Diagnostic[],
  ): XsltTransformResult => ({
    outcome,
    output: null,
    outputMethod: 'xml',
    diagnostics: [...base, ...diagnostics],
  });

  const stylesheetBytes = bundle.entries.get(bundle.rootUri);
  if (stylesheetBytes === undefined) {
    return fail('stylesheet-error', [
      errorDiagnostic(
        XSLT_DIAGNOSTIC_KEYS.ENGINE_ERROR,
        'XSLT_STYLESHEET_MISSING',
        `${bundle.rootUri} is not in the bundle`,
      ),
    ]);
  }
  if (!supported) {
    return fail('unsupported', [
      {
        severity: 'error',
        code: 'XSLT_UNSUPPORTED_BROWSER',
        messageKey: XSLT_DIAGNOSTIC_KEYS.UNSUPPORTED,
        source: 'xslt',
      },
    ]);
  }

  const run: ActiveRun = { files: toEngineFileMap(bundle), refused: [], lines: [] };
  active = run;
  let doc: XsltDocumentLike | undefined;
  let sheet: XsltStylesheetLike | undefined;
  let resultDoc: XsltDocumentLike | undefined;
  let phase: 'source' | 'stylesheet' | 'transform' = 'source';
  try {
    const params: Record<string, string> = {};
    for (const [name, value] of Object.entries(input.params)) {
      params[name] = xpathStringLiteral(value);
    }
    doc = await lib.parseDocument(source, sourceUri);
    phase = 'stylesheet';
    sheet = await lib.parseStylesheet(stylesheetBytes, bundle.rootUri);
    phase = 'transform';
    resultDoc = await sheet.apply(doc, params);
    const output = sheet.applyToString(resultDoc);
    const entries = parseXsltStderr(run.lines);
    const diagnostics = [
      ...stderrEntriesToDiagnostics(entries, sourceUri),
      ...refusedDiagnostics(run),
    ];
    if (hasErrorEntry(entries)) {
      const compile = entries.some((e) => e.kind === 'compilation-error');
      return fail(compile ? 'stylesheet-error' : 'transform-error', diagnostics);
    }
    const text = new TextDecoder().decode(stylesheetBytes);
    return {
      outcome: 'ok',
      output,
      outputMethod: detectOutputMethod(text, output),
      diagnostics: [...base, ...diagnostics],
    };
  } catch (error) {
    const entries = parseXsltStderr(run.lines);
    const diagnostics = [
      ...stderrEntriesToDiagnostics(entries, sourceUri),
      ...refusedDiagnostics(run),
    ];
    const detail = error instanceof Error ? error.message : String(error);
    if (!hasErrorEntry(entries)) {
      diagnostics.push(
        errorDiagnostic(
          phase === 'transform'
            ? XSLT_DIAGNOSTIC_KEYS.TRANSFORM_FAILED
            : phase === 'stylesheet'
              ? XSLT_DIAGNOSTIC_KEYS.STYLESHEET_ERROR
              : XSLT_DIAGNOSTIC_KEYS.SOURCE_ERROR,
          phase === 'transform' ? 'XSLT_TRANSFORM_FAILED' : 'XSLT_LOAD_FAILED',
          detail,
        ),
      );
    }
    return fail(
      phase === 'transform'
        ? 'transform-error'
        : phase === 'stylesheet'
          ? 'stylesheet-error'
          : 'source-error',
      diagnostics,
    );
  } finally {
    active = null;
    resultDoc?.delete();
    sheet?.delete();
    doc?.delete();
  }
}

function refusedDiagnostics(run: ActiveRun): Diagnostic[] {
  return run.refused.map((url): Diagnostic => ({
    severity: 'warning',
    code: 'XSLT_REFUSED_ACCESS',
    messageKey: XSLT_DIAGNOSTIC_KEYS.REFUSED_ACCESS,
    params: { url },
    source: 'xslt',
  }));
}
