import { DTD_DIAGNOSTIC_KEYS, type Diagnostic } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import {
  combineValidationExtras,
  dtdSummaryKey,
  isDtdPath,
  listProjectDtdPaths,
  mapDtdCallResult,
  normalizeDtdFileName,
  resolveSelectedProjectDtdPath,
} from './dtdSummary';

const baseDiag: Diagnostic = {
  severity: 'warning',
  code: 'W001',
  messageKey: 'diagnostics.encoding.assumedUtf8',
  source: 'parser',
};

describe('dtdSummary helpers', () => {
  it('maps every DTD run outcome to its localized result summary key', () => {
    expect(dtdSummaryKey('valid')).toBe('dtd.result.valid');
    expect(dtdSummaryKey('invalid')).toBe('dtd.result.invalid');
    expect(dtdSummaryKey('dtd-error')).toBe('dtd.result.dtdError');
    expect(dtdSummaryKey('instance-error')).toBe('dtd.result.instanceError');
    expect(dtdSummaryKey('timeout')).toBe('dtd.result.timeout');
    expect(dtdSummaryKey('engine-error')).toBe('dtd.result.engineError');
  });

  it('filters and sorts Project DTD paths case-insensitively and preserves valid selections', () => {
    expect(isDtdPath('schemas/doc.dtd')).toBe(true);
    expect(isDtdPath('schemas/DOC.DTD')).toBe(true);
    expect(isDtdPath('schemas/doc.xsd')).toBe(false);

    const listed = listProjectDtdPaths([
      'docs/a.xml',
      'schemas/zeta.dtd',
      'schemas/alpha.DTD',
      'schemas/main.xsd',
    ]);
    expect(listed).toEqual(['schemas/alpha.DTD', 'schemas/zeta.dtd']);

    expect(resolveSelectedProjectDtdPath('schemas/zeta.dtd', listed)).toBe('schemas/zeta.dtd');
    expect(resolveSelectedProjectDtdPath('schemas/removed.dtd', listed)).toBe('schemas/alpha.DTD');
    expect(resolveSelectedProjectDtdPath(null, listed)).toBe('schemas/alpha.DTD');
    expect(resolveSelectedProjectDtdPath('schemas/zeta.dtd', [])).toBeNull();
  });

  it('normalizes user-selected DTD filenames and rejects traversal or empty paths', () => {
    expect(normalizeDtdFileName('book.dtd')).toBe('book.dtd');
    expect(normalizeDtdFileName('schemas\\book.dtd')).toBe('schemas/book.dtd');
    expect(normalizeDtdFileName('../secret.dtd')).toBeNull();
    expect(normalizeDtdFileName('')).toBeNull();
  });

  it('maps worker call outcomes (ok, cancelled, timeout, error) into tab results', () => {
    expect(mapDtdCallResult({ status: 'cancelled' })).toBeNull();

    const okMapped = mapDtdCallResult({
      status: 'ok',
      result: {
        outcome: 'invalid',
        diagnostics: [
          {
            severity: 'error',
            code: 'DTD_VALIDATION_ERROR',
            messageKey: DTD_DIAGNOSTIC_KEYS.VALIDATION_ERROR,
            params: { detail: 'No declaration for element foo' },
            source: 'dtd',
          },
        ],
      },
    });
    expect(okMapped).toEqual({
      outcome: 'invalid',
      diagnostics: [
        {
          severity: 'error',
          code: 'DTD_VALIDATION_ERROR',
          messageKey: DTD_DIAGNOSTIC_KEYS.VALIDATION_ERROR,
          params: { detail: 'No declaration for element foo' },
          source: 'dtd',
        },
      ],
    });

    const timeoutMapped = mapDtdCallResult({ status: 'timeout' });
    expect(timeoutMapped?.outcome).toBe('timeout');
    expect(timeoutMapped?.diagnostics[0]).toMatchObject({
      severity: 'error',
      code: 'DTD_TIMEOUT',
      messageKey: 'diagnostics.dtd.timeout',
      source: 'dtd',
    });

    const errorMapped = mapDtdCallResult({ status: 'error', message: 'worker crashed' });
    expect(errorMapped?.outcome).toBe('engine-error');
    expect(errorMapped?.diagnostics[0]).toMatchObject({
      severity: 'error',
      code: 'VALIDATION_ENGINE_ERROR',
      messageKey: DTD_DIAGNOSTIC_KEYS.ENGINE_ERROR,
      params: { detail: 'worker crashed' },
      source: 'dtd',
    });
  });

  it('combines base, XSD, and DTD diagnostics and marks valid only when all ran results are valid', () => {
    const dtdValid: Diagnostic = {
      severity: 'info',
      code: 'DTD_VALID',
      messageKey: DTD_DIAGNOSTIC_KEYS.VALID,
      source: 'dtd',
    };
    const xsdInvalid: Diagnostic = {
      severity: 'error',
      code: 'XSD_VALIDATION_ERROR',
      messageKey: 'diagnostics.xsd.validationError',
      params: { detail: 'bad int' },
      source: 'xsd',
    };

    expect(
      combineValidationExtras([baseDiag], undefined, {
        outcome: 'valid',
        diagnostics: [dtdValid],
      }),
    ).toEqual({
      extraSummaryKeys: ['dtd.result.valid'],
      allValid: true,
      diagnostics: [baseDiag, dtdValid],
    });

    expect(
      combineValidationExtras(
        [baseDiag],
        { outcome: 'invalid', diagnostics: [xsdInvalid] },
        { outcome: 'valid', diagnostics: [dtdValid] },
      ),
    ).toEqual({
      extraSummaryKeys: ['xsd.result.invalid', 'dtd.result.valid'],
      allValid: false,
      diagnostics: [baseDiag, xsdInvalid, dtdValid],
    });
  });
});
