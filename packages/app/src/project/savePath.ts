import { normalizeProjectPath } from '@xmlens/project';

/**
 * Turns the text typed in the Save dialog into a normalized Project path, or `null` when it is
 * empty or not a valid Project path (traversal, absolute, reserved names).
 */
export function prepareProjectSavePath(raw: string): string | null {
  const trimmed = raw.trim().replace(/\\/g, '/');
  if (trimmed === '') {
    return null;
  }
  const normalized = normalizeProjectPath(trimmed);
  return normalized.ok ? normalized.path : null;
}
