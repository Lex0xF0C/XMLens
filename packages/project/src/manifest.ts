import type { Diagnostic } from '@xmlens/core';
import { BUNDLE_HARD_LIMITS, type BundleLimits } from './resourceBundle';
import {
  type FileStat,
  type FsResult,
  type ProjectFileSystem,
  type WriteOptions,
} from './projectFileSystem';
import { normalizeProjectPath } from './projectPath';
import { decodeDocumentBytes } from './xmlBytes';

/** Canonical manifest file name at the Project root (`ADR-0008` §4). */
export const PROJECT_MANIFEST_PATH = 'xmlens.project.json';

/** The only manifest `schemaVersion` this build understands. */
export const PROJECT_MANIFEST_SCHEMA_VERSION = 1;

/** Upper bound for manifest text; manifests are intent only and should stay tiny. */
export const MAX_MANIFEST_BYTES = 1024 * 1024;

/**
 * Semantic diagnostic keys for manifest handling. Locale entries are added when the UI renders
 * them.
 */
export const MANIFEST_DIAGNOSTIC_KEYS = {
  TOO_LARGE: 'diagnostics.manifest.tooLarge',
  DECODE_FAILED: 'diagnostics.manifest.decodeFailed',
  INVALID_JSON: 'diagnostics.manifest.invalidJson',
  NOT_OBJECT: 'diagnostics.manifest.notObject',
  UNSUPPORTED_VERSION: 'diagnostics.manifest.unsupportedVersion',
  INVALID_FIELD: 'diagnostics.manifest.invalidField',
  INVALID_PATH: 'diagnostics.manifest.invalidPath',
  DUPLICATE_SCENARIO_ID: 'diagnostics.manifest.duplicateScenarioId',
  LIMIT_IGNORED: 'diagnostics.manifest.limitIgnored',
  FORBIDDEN_KEY: 'diagnostics.manifest.forbiddenKey',
  UNKNOWN_KEY: 'diagnostics.manifest.unknownKey',
  READ_FAILED: 'diagnostics.manifest.readFailed',
} as const;

export type ScenarioKind = 'validation' | 'transformation';

/** Saved scenario: inputs are Project paths, never permissions or network locations. */
export interface ProjectScenario {
  readonly id: string;
  readonly kind: ScenarioKind;
  readonly name: string;
  /** Project path of the document to validate or transform. */
  readonly input: string;
  /** Project paths of schemas (validation) or the stylesheet (transformation). */
  readonly resources: readonly string[];
  /** Scenario-specific string options or stylesheet parameters. */
  readonly params: Readonly<Record<string, string>>;
}

export interface ProjectManifest {
  readonly schemaVersion: 1;
  readonly name: string;
  /** Root document paths (entry points for validation, graphs, bundles). */
  readonly roots: readonly string[];
  /** Project paths of XML Catalog entry points. */
  readonly catalogs: readonly string[];
  /** Per-path resource role overrides (free-form role labels). */
  readonly roleOverrides: Readonly<Record<string, string>>;
  /** Limits that may only lower application hard caps. */
  readonly limits: Partial<BundleLimits>;
  readonly scenarios: readonly ProjectScenario[];
}

export type ParseManifestResult =
  | {
      readonly ok: true;
      readonly manifest: ProjectManifest;
      readonly diagnostics: readonly Diagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/** Keys that look like permissions; they are never honored from an untrusted manifest. */
const FORBIDDEN_KEYS: ReadonlySet<string> = new Set([
  'allowExternalEntities',
  'allowNetwork',
  'permissions',
  'security',
  'files',
]);

const KNOWN_TOP_LEVEL: ReadonlySet<string> = new Set([
  'schemaVersion',
  'name',
  'roots',
  'catalogs',
  'roleOverrides',
  'limits',
  'scenarios',
]);

const LIMIT_KEYS: readonly (keyof BundleLimits)[] = [
  'maxDepth',
  'maxFiles',
  'maxTotalBytes',
  'maxBytesPerFile',
];

function diag(
  severity: Diagnostic['severity'],
  code: string,
  messageKey: string,
  params?: Record<string, string | number>,
): Diagnostic {
  return params
    ? { severity, code, messageKey, params, source: 'core' }
    : { severity, code, messageKey, source: 'core' };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Creates an empty manifest, used when a Project has no manifest file yet. */
export function createEmptyManifest(name = ''): ProjectManifest {
  return {
    schemaVersion: 1,
    name,
    roots: [],
    catalogs: [],
    roleOverrides: {},
    limits: {},
    scenarios: [],
  };
}

function readPath(value: unknown, field: string, diagnostics: Diagnostic[]): string | null {
  if (typeof value !== 'string') {
    diagnostics.push(
      diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, { field }),
    );
    return null;
  }
  const normalized = normalizeProjectPath(value);
  if (!normalized.ok) {
    diagnostics.push(
      diag('warning', 'MANIFEST_INVALID_PATH', MANIFEST_DIAGNOSTIC_KEYS.INVALID_PATH, {
        field,
        path: value,
        reason: normalized.code,
      }),
    );
    return null;
  }
  return normalized.path;
}

function readPathList(value: unknown, field: string, diagnostics: Diagnostic[]): string[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    diagnostics.push(
      diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, { field }),
    );
    return [];
  }
  const out: string[] = [];
  for (const item of value) {
    const path = readPath(item, field, diagnostics);
    if (path !== null && !out.includes(path)) {
      out.push(path);
    }
  }
  return out;
}

function readStringRecord(
  value: unknown,
  field: string,
  diagnostics: Diagnostic[],
): Record<string, string> {
  const out: Record<string, string> = {};
  if (value === undefined) {
    return out;
  }
  if (!isRecord(value)) {
    diagnostics.push(
      diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, { field }),
    );
    return out;
  }
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string') {
      out[key] = item;
    } else {
      diagnostics.push(
        diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, {
          field: `${field}.${key}`,
        }),
      );
    }
  }
  return out;
}

function readScenario(
  value: unknown,
  index: number,
  diagnostics: Diagnostic[],
): ProjectScenario | null {
  const field = `scenarios[${index}]`;
  if (!isRecord(value)) {
    diagnostics.push(
      diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, { field }),
    );
    return null;
  }
  const { id, kind, name } = value;
  if (typeof id !== 'string' || id === '' || (kind !== 'validation' && kind !== 'transformation')) {
    diagnostics.push(
      diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, { field }),
    );
    return null;
  }
  const input = readPath(value.input, `${field}.input`, diagnostics);
  if (input === null) {
    return null;
  }
  return {
    id,
    kind,
    name: typeof name === 'string' && name !== '' ? name : id,
    input,
    resources: readPathList(value.resources, `${field}.resources`, diagnostics),
    params: readStringRecord(value.params, `${field}.params`, diagnostics),
  };
}

/**
 * Validates an already-parsed JSON value as a `xmlens.project.json` manifest.
 *
 * The manifest is untrusted (`AGENTS.md` §4.2.10): it never grants permissions, forbidden
 * permission-like keys are ignored with a warning, and `limits` may only lower the application
 * hard caps. Individual invalid entries are dropped with a warning rather than failing the
 * whole Project; an unsupported `schemaVersion` or a non-object root is a hard failure.
 */
export function validateProjectManifest(raw: unknown): ParseManifestResult {
  const diagnostics: Diagnostic[] = [];
  if (!isRecord(raw)) {
    return {
      ok: false,
      diagnostics: [diag('error', 'MANIFEST_NOT_OBJECT', MANIFEST_DIAGNOSTIC_KEYS.NOT_OBJECT)],
    };
  }

  const version = raw.schemaVersion;
  if (version !== PROJECT_MANIFEST_SCHEMA_VERSION) {
    return {
      ok: false,
      diagnostics: [
        diag(
          'error',
          'MANIFEST_UNSUPPORTED_VERSION',
          MANIFEST_DIAGNOSTIC_KEYS.UNSUPPORTED_VERSION,
          {
            found: typeof version === 'number' ? version : String(version),
            supported: PROJECT_MANIFEST_SCHEMA_VERSION,
          },
        ),
      ],
    };
  }

  for (const key of Object.keys(raw)) {
    if (FORBIDDEN_KEYS.has(key)) {
      diagnostics.push(
        diag('warning', 'MANIFEST_FORBIDDEN_KEY', MANIFEST_DIAGNOSTIC_KEYS.FORBIDDEN_KEY, { key }),
      );
    } else if (!KNOWN_TOP_LEVEL.has(key)) {
      diagnostics.push(
        diag('info', 'MANIFEST_UNKNOWN_KEY', MANIFEST_DIAGNOSTIC_KEYS.UNKNOWN_KEY, { key }),
      );
    }
  }

  let name = '';
  if (raw.name !== undefined) {
    if (typeof raw.name === 'string') {
      name = raw.name;
    } else {
      diagnostics.push(
        diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, {
          field: 'name',
        }),
      );
    }
  }

  const roleOverrides: Record<string, string> = {};
  for (const [path, role] of Object.entries(
    readStringRecord(raw.roleOverrides, 'roleOverrides', diagnostics),
  )) {
    const normalized = readPath(path, 'roleOverrides', diagnostics);
    if (normalized !== null) {
      roleOverrides[normalized] = role;
    }
  }

  const limits: { -readonly [K in keyof BundleLimits]?: number } = {};
  if (raw.limits !== undefined) {
    if (isRecord(raw.limits)) {
      for (const key of LIMIT_KEYS) {
        const value = raw.limits[key];
        if (value === undefined) {
          continue;
        }
        if (
          typeof value !== 'number' ||
          !Number.isFinite(value) ||
          value < 0 ||
          value > BUNDLE_HARD_LIMITS[key]
        ) {
          // Raising above the hard cap (or garbage) is dropped, never clamped silently.
          diagnostics.push(
            diag('warning', 'MANIFEST_LIMIT_IGNORED', MANIFEST_DIAGNOSTIC_KEYS.LIMIT_IGNORED, {
              limit: key,
            }),
          );
        } else {
          limits[key] = Math.floor(value);
        }
      }
    } else {
      diagnostics.push(
        diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, {
          field: 'limits',
        }),
      );
    }
  }

  const scenarios: ProjectScenario[] = [];
  if (raw.scenarios !== undefined) {
    if (Array.isArray(raw.scenarios)) {
      const seen = new Set<string>();
      raw.scenarios.forEach((item: unknown, index: number) => {
        const scenario = readScenario(item, index, diagnostics);
        if (scenario === null) {
          return;
        }
        if (seen.has(scenario.id)) {
          diagnostics.push(
            diag(
              'warning',
              'MANIFEST_DUPLICATE_SCENARIO_ID',
              MANIFEST_DIAGNOSTIC_KEYS.DUPLICATE_SCENARIO_ID,
              { id: scenario.id },
            ),
          );
          return;
        }
        seen.add(scenario.id);
        scenarios.push(scenario);
      });
    } else {
      diagnostics.push(
        diag('warning', 'MANIFEST_INVALID_FIELD', MANIFEST_DIAGNOSTIC_KEYS.INVALID_FIELD, {
          field: 'scenarios',
        }),
      );
    }
  }

  return {
    ok: true,
    manifest: {
      schemaVersion: 1,
      name,
      roots: readPathList(raw.roots, 'roots', diagnostics),
      catalogs: readPathList(raw.catalogs, 'catalogs', diagnostics),
      roleOverrides,
      limits,
      scenarios,
    },
    diagnostics,
  };
}

/** Parses manifest JSON text. Never throws. */
export function parseProjectManifest(text: string): ParseManifestResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text) as unknown;
  } catch {
    return {
      ok: false,
      diagnostics: [diag('error', 'MANIFEST_INVALID_JSON', MANIFEST_DIAGNOSTIC_KEYS.INVALID_JSON)],
    };
  }
  return validateProjectManifest(raw);
}

/** Parses manifest bytes (UTF-8 or UTF-16 with BOM), enforcing `MAX_MANIFEST_BYTES`. */
export function parseProjectManifestBytes(bytes: Uint8Array): ParseManifestResult {
  if (bytes.byteLength > MAX_MANIFEST_BYTES) {
    return {
      ok: false,
      diagnostics: [
        diag('error', 'MANIFEST_TOO_LARGE', MANIFEST_DIAGNOSTIC_KEYS.TOO_LARGE, {
          size: bytes.byteLength,
          max: MAX_MANIFEST_BYTES,
        }),
      ],
    };
  }
  const decoded = decodeDocumentBytes(bytes);
  if (!decoded.ok) {
    return {
      ok: false,
      diagnostics: [
        diag('error', 'MANIFEST_DECODE_FAILED', MANIFEST_DIAGNOSTIC_KEYS.DECODE_FAILED),
      ],
    };
  }
  return parseProjectManifest(decoded.text);
}

/**
 * Serializes a manifest deterministically (stable key order, two-space indent, trailing
 * newline) so diffs stay small. Empty optional sections are omitted.
 */
export function serializeProjectManifest(manifest: ProjectManifest): string {
  const out: Record<string, unknown> = { schemaVersion: manifest.schemaVersion };
  if (manifest.name !== '') {
    out.name = manifest.name;
  }
  if (manifest.roots.length > 0) {
    out.roots = [...manifest.roots];
  }
  if (manifest.catalogs.length > 0) {
    out.catalogs = [...manifest.catalogs];
  }
  const roleKeys = Object.keys(manifest.roleOverrides).sort();
  if (roleKeys.length > 0) {
    out.roleOverrides = Object.fromEntries(roleKeys.map((k) => [k, manifest.roleOverrides[k]]));
  }
  const limits: Record<string, number> = {};
  for (const key of LIMIT_KEYS) {
    const value = manifest.limits[key];
    if (value !== undefined) {
      limits[key] = value;
    }
  }
  if (Object.keys(limits).length > 0) {
    out.limits = limits;
  }
  if (manifest.scenarios.length > 0) {
    out.scenarios = manifest.scenarios.map((s) => {
      const entry: Record<string, unknown> = {
        id: s.id,
        kind: s.kind,
        name: s.name,
        input: s.input,
      };
      if (s.resources.length > 0) {
        entry.resources = [...s.resources];
      }
      const paramKeys = Object.keys(s.params).sort();
      if (paramKeys.length > 0) {
        entry.params = Object.fromEntries(paramKeys.map((k) => [k, s.params[k]]));
      }
      return entry;
    });
  }
  return JSON.stringify(out, null, 2) + '\n';
}

export type LoadManifestResult =
  | {
      readonly ok: true;
      readonly manifest: ProjectManifest;
      /** `false` when no manifest file exists yet and an empty one was synthesized. */
      readonly exists: boolean;
      readonly version: string;
      readonly diagnostics: readonly Diagnostic[];
    }
  | { readonly ok: false; readonly diagnostics: readonly Diagnostic[] };

/** Reads `xmlens.project.json` from a Project filesystem; a missing file yields an empty manifest. */
export async function loadProjectManifest(fs: ProjectFileSystem): Promise<LoadManifestResult> {
  const read = await fs.read(PROJECT_MANIFEST_PATH);
  if (!read.ok) {
    if (read.error.code === 'not-found') {
      return {
        ok: true,
        manifest: createEmptyManifest(),
        exists: false,
        version: '',
        diagnostics: [],
      };
    }
    return {
      ok: false,
      diagnostics: [
        diag('error', 'MANIFEST_READ_FAILED', MANIFEST_DIAGNOSTIC_KEYS.READ_FAILED, {
          reason: read.error.code,
        }),
      ],
    };
  }
  const parsed = parseProjectManifestBytes(read.bytes);
  if (!parsed.ok) {
    return parsed;
  }
  return { ...parsed, exists: true, version: read.stat.version };
}

/** Writes the manifest as UTF-8 JSON, optionally guarded by an optimistic `ifVersion` token. */
export async function saveProjectManifest(
  fs: ProjectFileSystem,
  manifest: ProjectManifest,
  opts?: WriteOptions,
): Promise<FsResult<{ readonly stat: FileStat }>> {
  return fs.write(PROJECT_MANIFEST_PATH, encodeUtf8(serializeProjectManifest(manifest)), opts);
}

function encodeUtf8(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const ch of text) {
    const cp = ch.codePointAt(0) as number;
    if (cp <= 0x7f) {
      bytes.push(cp);
    } else if (cp <= 0x7ff) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    } else if (cp <= 0xffff) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    }
  }
  return new Uint8Array(bytes);
}
