import { describe, expect, it } from 'vitest';
import { LARGE_TIER_TIMEOUT_MS } from '@xmlens/workers';
import {
  FORMAT_MAX_OUTPUT_BYTES_LARGE,
  FORMAT_MAX_OUTPUT_BYTES_NORMAL,
  INPUT_DEBOUNCE_MS,
  LARGE_INPUT_DEBOUNCE_MS,
  MAX_EDITABLE_MB,
  MAX_FILE_MB,
  policyForText,
  policyForTier,
} from './constants';

describe('tier policy (ADR-0017)', () => {
  it('exposes the 20 MiB editable and 50 MiB file limits', () => {
    expect(MAX_EDITABLE_MB).toBe(20);
    expect(MAX_FILE_MB).toBe(50);
  });

  it('keeps default timeouts and debounce for normal documents', () => {
    expect(policyForTier('normal')).toEqual({
      tier: 'normal',
      timeoutMs: undefined,
      inputDebounceMs: INPUT_DEBOUNCE_MS,
      formatMaxOutputBytes: FORMAT_MAX_OUTPUT_BYTES_NORMAL,
    });
  });

  it('extends timeout, debounce, and Format output cap for large documents', () => {
    expect(policyForTier('large')).toEqual({
      tier: 'large',
      timeoutMs: LARGE_TIER_TIMEOUT_MS,
      inputDebounceMs: LARGE_INPUT_DEBOUNCE_MS,
      formatMaxOutputBytes: FORMAT_MAX_OUTPUT_BYTES_LARGE,
    });
    expect(LARGE_TIER_TIMEOUT_MS).toBe(30_000);
  });

  it('classifies text by size and element density', () => {
    expect(policyForText('<a/>').tier).toBe('normal');
    expect(policyForText(`<r>${'<a/>'.repeat(160_000)}</r>`).tier).toBe('large');
  });
});
