import type { Diagnostic } from '@xmlens/core';
import type { ResourceBundle } from './resourceBundle';
import { resolveReference } from './uri';

/** Message key emitted by `findNonAsciiSchemaReferences` (locale entries live in `locales/*.json`). */
export const ENGINE_FILE_MAP_DIAGNOSTIC_KEYS = {
  NON_ASCII_REFERENCE: 'diagnostics.bundle.nonAsciiReference',
} as const;

function safeDecode(ref: string): string {
  try {
    return decodeURI(ref);
  } catch {
    return ref;
  }
}

/**
 * Builds the engine-visible URI -> bytes map for engines that resolve references themselves
 * (libxml2). Engines request the literal reference resolved against the including document's
 * URI, not the catalog-mapped target, so every edge adds an alias for that requested URI
 * (`ADR-0018`). The result is derived from the bundle only: engines never reach storage.
 */
export function toEngineFileMap(bundle: ResourceBundle): Map<string, Uint8Array> {
  const map = new Map<string, Uint8Array>();
  for (const [uri, bytes] of bundle.entries) {
    map.set(uri, bytes);
  }
  for (const edge of bundle.edges) {
    const target = bundle.entries.get(edge.to);
    if (target === undefined) {
      continue;
    }
    map.set(resolveReference(edge.from, safeDecode(edge.ref)), target);
  }
  return map;
}

const SCHEMA_REFERENCE_KINDS: ReadonlySet<string> = new Set([
  'xs-import',
  'xs-include',
  'xs-redefine',
  'xsi-schemaLocation',
  'xsi-noNamespaceSchemaLocation',
]);

// eslint-disable-next-line no-control-regex -- intentional: detects any non-ASCII code unit
const NON_ASCII = /[^\u0000-\u007f]/;

/**
 * Warns about schema references written with raw non-ASCII characters. libxml2 cannot use them
 * (`xs:import` is silently skipped, `xs:include` fails) although the bundle builder resolves
 * them; the percent-encoded form works (`ADR-0018`).
 */
export function findNonAsciiSchemaReferences(bundle: ResourceBundle): Diagnostic[] {
  const seen = new Set<string>();
  const out: Diagnostic[] = [];
  const add = (from: string, ref: string): void => {
    const key = `${from}\u0000${ref}`;
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    out.push({
      severity: 'warning',
      code: 'XSD_NON_ASCII_SCHEMA_LOCATION',
      messageKey: ENGINE_FILE_MAP_DIAGNOSTIC_KEYS.NON_ASCII_REFERENCE,
      params: { documentUri: from, ref },
      source: 'resolver',
    });
  };
  for (const edge of bundle.edges) {
    if (SCHEMA_REFERENCE_KINDS.has(edge.kind) && NON_ASCII.test(edge.ref)) {
      add(edge.from, edge.ref);
    }
  }
  for (const item of bundle.unresolved) {
    if (SCHEMA_REFERENCE_KINDS.has(item.kind) && NON_ASCII.test(item.ref)) {
      add(item.from, item.ref);
    }
  }
  return out;
}
