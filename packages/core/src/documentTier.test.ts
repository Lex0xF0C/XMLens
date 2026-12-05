import { describe, expect, it } from 'vitest';
import {
  HUGE_TIER_MAX_BYTES,
  LARGE_TIER_MAX_BYTES,
  NORMAL_TIER_MAX_BYTES,
  NORMAL_TIER_MAX_ELEMENTS,
  classifyDocumentText,
  classifyDocumentTier,
  estimateElementCount,
  utf8ByteLengthOfString,
} from './index';

describe('classifyDocumentTier', () => {
  it('uses byte thresholds from ADR-0017', () => {
    expect(classifyDocumentTier({ bytes: 0 })).toBe('normal');
    expect(classifyDocumentTier({ bytes: NORMAL_TIER_MAX_BYTES - 1 })).toBe('normal');
    expect(classifyDocumentTier({ bytes: NORMAL_TIER_MAX_BYTES })).toBe('large');
    expect(classifyDocumentTier({ bytes: LARGE_TIER_MAX_BYTES })).toBe('large');
    expect(classifyDocumentTier({ bytes: LARGE_TIER_MAX_BYTES + 1 })).toBe('huge');
    expect(classifyDocumentTier({ bytes: HUGE_TIER_MAX_BYTES })).toBe('huge');
    expect(classifyDocumentTier({ bytes: HUGE_TIER_MAX_BYTES + 1 })).toBe('refused');
  });

  it('promotes normal to large when the element count exceeds 150,000', () => {
    expect(classifyDocumentTier({ bytes: 1000, elementCount: NORMAL_TIER_MAX_ELEMENTS })).toBe(
      'normal',
    );
    expect(classifyDocumentTier({ bytes: 1000, elementCount: NORMAL_TIER_MAX_ELEMENTS + 1 })).toBe(
      'large',
    );
    expect(classifyDocumentTier({ bytes: LARGE_TIER_MAX_BYTES + 1, elementCount: 5 })).toBe('huge');
  });
});

describe('utf8ByteLengthOfString', () => {
  it('matches TextEncoder for ASCII, CJK, astral, and lone surrogates', () => {
    const samples = ['', 'abc', '日本語', 'a𠮷b', '\uD800', '\uD800x', 'x\uDC00', 'é€'];
    for (const sample of samples) {
      expect(utf8ByteLengthOfString(sample)).toBe(new TextEncoder().encode(sample).byteLength);
    }
  });
});

describe('estimateElementCount', () => {
  it('counts start and empty-element tags only', () => {
    expect(estimateElementCount('<?xml version="1.0"?><!-- c --><a><b/></a>')).toBe(2);
    expect(estimateElementCount('')).toBe(0);
    expect(estimateElementCount('<')).toBe(0);
  });

  it('stops early after the limit', () => {
    expect(estimateElementCount('<a/>'.repeat(100), 10)).toBe(11);
  });
});

describe('classifyDocumentText', () => {
  it('keeps small texts normal without scanning elements', () => {
    expect(classifyDocumentText('<a/>')).toBe('normal');
  });

  it('classifies element-dense 1 MiB-class text as large', () => {
    const dense = `<r>${'<a/>'.repeat(NORMAL_TIER_MAX_ELEMENTS + 10)}</r>`;
    expect(classifyDocumentText(dense)).toBe('large');
    const sparse = `<r>${'x'.repeat(700_000)}</r>`;
    expect(classifyDocumentText(sparse)).toBe('normal');
  });
});
