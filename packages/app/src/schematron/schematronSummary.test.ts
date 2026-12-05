import { describe, expect, it } from 'vitest';
import {
  listProjectSchematronPaths,
  mapSchematronCallResult,
  readSchematronPhases,
  resolveSelectedPhase,
  resolveSelectedProjectSchematronPath,
  schematronSummaryKey,
} from './schematronSummary';
import { combineValidationExtras } from '../dtd/dtdSummary';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('schematronSummary', () => {
  it('lists and selects Project schema paths', () => {
    const paths = ['b.SCH', 'a.sch', 'x.xml', 'c.schematron'];
    expect(listProjectSchematronPaths(paths)).toEqual(['a.sch', 'b.SCH', 'c.schematron']);
    expect(resolveSelectedProjectSchematronPath('b.SCH', ['a.sch', 'b.SCH'])).toBe('b.SCH');
    expect(resolveSelectedProjectSchematronPath('gone.sch', ['a.sch'])).toBe('a.sch');
    expect(resolveSelectedProjectSchematronPath(null, [])).toBeNull();
  });

  it('reads declared phases and keeps only still-declared selections', () => {
    const choices = readSchematronPhases(
      enc(
        `<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" defaultPhase="a">
          <sch:phase id="a"/><sch:phase id="b"/>
          <sch:pattern><sch:rule context="x"><sch:assert test="1">m</sch:assert></sch:rule></sch:pattern>
        </sch:schema>`,
      ),
    );
    expect(choices).toEqual({ phases: ['a', 'b'], defaultPhase: 'a' });
    expect(resolveSelectedPhase('b', choices)).toBe('b');
    expect(resolveSelectedPhase('zz', choices)).toBe('');
    expect(readSchematronPhases(enc('<broken'))).toBeNull();
    expect(resolveSelectedPhase('b', null)).toBe('');
  });

  it('maps worker call results', () => {
    expect(mapSchematronCallResult({ status: 'cancelled' }, '')).toBeNull();
    expect(mapSchematronCallResult({ status: 'timeout' }, 'p')?.outcome).toBe('timeout');
    expect(mapSchematronCallResult({ status: 'error', message: 'x' }, '')?.outcome).toBe(
      'engine-error',
    );
    expect(
      mapSchematronCallResult(
        { status: 'ok', result: { outcome: 'valid', diagnostics: [], fired: 2 } },
        '#ALL',
      ),
    ).toEqual({ outcome: 'valid', diagnostics: [], fired: 2, phase: '#ALL' });
    expect(schematronSummaryKey('invalid')).toBe('schematron.result.invalid');
  });

  it('combines Schematron results into the summary and validity', () => {
    const extras = combineValidationExtras([], undefined, undefined, {
      outcome: 'invalid',
      diagnostics: [
        {
          severity: 'error',
          code: 'X',
          messageKey: 'diagnostics.schematron.timeout',
          source: 'schematron',
        },
      ],
    });
    expect(extras.extraSummaryKeys).toEqual(['schematron.result.invalid']);
    expect(extras.allValid).toBe(false);
    expect(extras.diagnostics).toHaveLength(1);
  });
});
