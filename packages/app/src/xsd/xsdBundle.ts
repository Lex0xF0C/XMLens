/**
 * DOM-free helpers that turn user-selected schema files into a `ResourceBundle` for the XSD
 * validation worker (`ADR-0009`, `ADR-0018`). Selected files live in memory only.
 */
import type { Diagnostic } from '@xmlens/core';
import {
  buildResourceBundle,
  BUNDLE_HARD_LIMITS,
  createResourceResolver,
  MemoryFs,
  normalizeProjectPath,
  parseCatalog,
  type Catalog,
  type ResourceBundle,
} from '@xmlens/project';

export interface SelectedFile {
  /** Path as the user picked it (`webkitRelativePath` or the file name). */
  readonly path: string;
  readonly bytes: Uint8Array;
}

const CATALOG_NAME = /(^|\/)catalog[^/]*\.xml$/i;
const SCHEMA_NAME = /\.xsd$/i;

export function isCatalogPath(path: string): boolean {
  return CATALOG_NAME.test(path);
}

export function isSchemaPath(path: string): boolean {
  return SCHEMA_NAME.test(path);
}

/**
 * Normalizes picked paths into one project-relative namespace. When every path shares a first
 * segment (a picked folder), that segment is dropped so relative `schemaLocation`s still work.
 */
export function normalizeSelection(files: readonly SelectedFile[]): Map<string, Uint8Array> {
  const normalized: [string, Uint8Array][] = [];
  for (const file of files) {
    const result = normalizeProjectPath(file.path);
    if (result.ok) {
      normalized.push([result.path, file.bytes]);
    }
  }
  const firstSegments = new Set(normalized.map(([p]) => p.split('/')[0]));
  const allNested = normalized.length > 0 && normalized.every(([p]) => p.includes('/'));
  const stripPrefix = allNested && firstSegments.size === 1;
  const out = new Map<string, Uint8Array>();
  for (const [path, bytes] of normalized) {
    out.set(stripPrefix ? path.slice(path.indexOf('/') + 1) : path, bytes);
  }
  return out;
}

/**
 * Ranges of catalog and schema diagnostics point into files other than the validated document,
 * so they must not drive "jump to location" in the editor.
 */
function withoutRange(diagnostic: Diagnostic): Diagnostic {
  return {
    severity: diagnostic.severity,
    code: diagnostic.code,
    messageKey: diagnostic.messageKey,
    ...(diagnostic.params !== undefined ? { params: diagnostic.params } : {}),
    ...(diagnostic.xpath !== undefined ? { xpath: diagnostic.xpath } : {}),
    source: diagnostic.source,
  };
}

export type BuildXsdBundleResult =
  | {
      readonly ok: true;
      readonly bundle: ResourceBundle;
      readonly diagnostics: readonly Diagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/** Builds the bundle rooted at `rootPath`; catalogs are the selected `catalog*.xml` files. */
export async function buildXsdBundle(
  files: ReadonlyMap<string, Uint8Array>,
  rootPath: string,
): Promise<BuildXsdBundleResult> {
  const fs = new MemoryFs();
  for (const [path, bytes] of files) {
    await fs.write(path, bytes);
  }
  const diagnostics: Diagnostic[] = [];
  const catalogs: Catalog[] = [];
  const decoder = new TextDecoder('utf-8');
  for (const [path, bytes] of files) {
    if (!isCatalogPath(path)) {
      continue;
    }
    const parsed = parseCatalog(decoder.decode(bytes), `project:/${path}`);
    diagnostics.push(...parsed.diagnostics.map(withoutRange));
    if (parsed.ok) {
      catalogs.push(parsed.catalog);
    }
  }
  const resolver = createResourceResolver({ projectFiles: [...files.keys()], catalogs });
  const built = await buildResourceBundle({
    rootUri: `project:/${rootPath}`,
    fs,
    resolver,
    limits: BUNDLE_HARD_LIMITS,
  });
  diagnostics.push(...built.diagnostics.map(withoutRange));
  if (!built.ok) {
    return { ok: false, diagnostics };
  }
  return { ok: true, bundle: built.bundle, diagnostics };
}
