/**
 * Pure ES2022 project-internal path normalizer and case-collision detector.
 *
 * Enforces `AGENTS.md` §4.2.11 and `ADR-0009` §8 path safety rules:
 * - Unicode NFC normalization
 * - Separator unification (`\` -> `/`) and removal of empty / `.` segments
 * - Rejection of `..` escaping project root, leading `/`, Windows drives, UNC paths,
 *   ASCII control characters (NUL..US, DEL), and Windows reserved device names
 * - Case-sensitive canonical output paired with case-folded collision detection
 */

export type ProjectPathErrorCode =
  | 'empty-path'
  | 'control-character'
  | 'unc-path'
  | 'windows-drive'
  | 'absolute-path'
  | 'path-traversal'
  | 'windows-reserved-name';

export type NormalizeProjectPathResult =
  | {
      readonly ok: true;
      readonly path: string;
    }
  | {
      readonly ok: false;
      readonly code: ProjectPathErrorCode;
      readonly input: string;
      readonly detail?: string;
    };

export interface CaseCollisionGroup {
  readonly key: string;
  readonly paths: readonly string[];
}

const WINDOWS_DRIVE_RE = /^[A-Za-z]:/;
const WINDOWS_RESERVED_NAME_RE = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

function hasControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isWindowsReservedSegment(segment: string): boolean {
  const dotIdx = segment.indexOf('.');
  const stem = (dotIdx >= 0 ? segment.slice(0, dotIdx) : segment).trimEnd();
  return WINDOWS_RESERVED_NAME_RE.test(stem);
}

/**
 * Normalizes a project-internal relative path without throwing.
 *
 * Canonical paths are NFC-normalized, `-`/`\` unified to `/`, stripped of `.` and empty
 * segments, and rejected when escaping root, using absolute/UNC/drive syntax, containing
 * control characters, or naming Windows reserved device files (with or without extensions).
 */
export function normalizeProjectPath(input: string): NormalizeProjectPathResult {
  if (input.length === 0) {
    return { ok: false, code: 'empty-path', input };
  }

  if (hasControlCharacter(input)) {
    return { ok: false, code: 'control-character', input };
  }

  const nfc = input.normalize('NFC');
  const unified = nfc.replace(/\\/g, '/');

  if (unified.startsWith('//')) {
    return { ok: false, code: 'unc-path', input };
  }

  if (WINDOWS_DRIVE_RE.test(unified)) {
    return { ok: false, code: 'windows-drive', input };
  }

  if (unified.startsWith('/')) {
    return { ok: false, code: 'absolute-path', input };
  }

  const rawSegments = unified.split('/');
  const resolved: string[] = [];

  for (const segment of rawSegments) {
    if (segment === '' || segment === '.') {
      continue;
    }

    if (segment === '..') {
      if (resolved.length === 0) {
        return { ok: false, code: 'path-traversal', input, detail: '..' };
      }
      resolved.pop();
      continue;
    }

    if (isWindowsReservedSegment(segment)) {
      return {
        ok: false,
        code: 'windows-reserved-name',
        input,
        detail: segment,
      };
    }

    resolved.push(segment);
  }

  if (resolved.length === 0) {
    return { ok: false, code: 'empty-path', input };
  }

  return {
    ok: true,
    path: resolved.join('/'),
  };
}

/**
 * Detects case-folded path collisions across a collection of project paths.
 *
 * Internal paths are case-sensitive, so collisions emit warning groups rather than
 * rejecting entries (`AGENTS.md` §4.2.11 / `ADR-0009` §8). Invalid paths are ignored,
 * and identical normalized paths are deduplicated rather than reported as collisions.
 */
export function findCaseCollisions(paths: Iterable<string>): readonly CaseCollisionGroup[] {
  const buckets = new Map<string, Set<string>>();

  for (const rawPath of paths) {
    const normalized = normalizeProjectPath(rawPath);
    if (!normalized.ok) {
      continue;
    }

    const foldKey = normalized.path.toLowerCase();
    let group = buckets.get(foldKey);
    if (!group) {
      group = new Set<string>();
      buckets.set(foldKey, group);
    }
    group.add(normalized.path);
  }

  const collisions: CaseCollisionGroup[] = [];
  for (const [key, variants] of buckets) {
    if (variants.size > 1) {
      collisions.push({
        key,
        paths: Array.from(variants),
      });
    }
  }

  return collisions;
}
