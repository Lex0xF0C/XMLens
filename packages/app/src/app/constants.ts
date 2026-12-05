import {
  HUGE_TIER_MAX_BYTES,
  LARGE_TIER_MAX_BYTES,
  type DocumentTier,
  classifyDocumentText,
} from '@xmlens/core';
import { LARGE_TIER_TIMEOUT_MS } from '@xmlens/workers';

export const APP_VERSION = '0.1.0';
export const STORAGE_LANG_KEY = 'xmlens.locale';
export const STORAGE_THEME_KEY = 'xmlens.theme';

const MIB = 1024 * 1024;

/** Largest document loaded into the editor; larger files are Huge (read-only, statistics only). */
export const MAX_EDITABLE_BYTES = LARGE_TIER_MAX_BYTES;
export const MAX_EDITABLE_MB = MAX_EDITABLE_BYTES / MIB;
/** Largest file accepted at all (`ADR-0017`). */
export const MAX_FILE_BYTES = HUGE_TIER_MAX_BYTES;
export const MAX_FILE_MB = MAX_FILE_BYTES / MIB;

/** Format output cap (UTF-16 chars / UTF-8 bytes) per tier; output beyond it is rejected. */
export const FORMAT_MAX_OUTPUT_BYTES_NORMAL = 8 * MIB;
export const FORMAT_MAX_OUTPUT_BYTES_LARGE = 32 * MIB;

export const INPUT_DEBOUNCE_MS = 300;
/** Longer typing debounce for Large documents so each keystroke does not queue a multi-second check. */
export const LARGE_INPUT_DEBOUNCE_MS = 800;

/**
 * Tier-dependent knobs for one document text (`ADR-0017`): worker timeout (`undefined` keeps the
 * per-client default), typing debounce, and the Format output cap.
 */
export interface TierPolicy {
  readonly tier: DocumentTier;
  readonly timeoutMs: number | undefined;
  readonly inputDebounceMs: number;
  readonly formatMaxOutputBytes: number;
}

export function policyForTier(tier: DocumentTier): TierPolicy {
  if (tier === 'normal') {
    return {
      tier,
      timeoutMs: undefined,
      inputDebounceMs: INPUT_DEBOUNCE_MS,
      formatMaxOutputBytes: FORMAT_MAX_OUTPUT_BYTES_NORMAL,
    };
  }
  return {
    tier,
    timeoutMs: LARGE_TIER_TIMEOUT_MS,
    inputDebounceMs: LARGE_INPUT_DEBOUNCE_MS,
    formatMaxOutputBytes: FORMAT_MAX_OUTPUT_BYTES_LARGE,
  };
}

export function policyForText(text: string): TierPolicy {
  return policyForTier(classifyDocumentText(text));
}
