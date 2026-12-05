import { describe, expect, it } from 'vitest';
import type { Diagnostic } from '@xmlens/core';
import {
  buildRepairReport,
  selectRepairDiagnostics,
  type RepairReportLabels,
} from './repairReport';

const labels: RepairReportLabels = {
  title: 'REPAIR REPORT',
  document: 'Document',
  summary: (e, w) => `Summary: ${e} errors, ${w} warnings`,
  sourceHeading: (s, n) => `## ${s} (${n})`,
  location: (l, c) => `line ${l}, column ${c}`,
  xpath: 'XPath',
  detail: 'Detail',
  severity: (s) => s,
  instruction: 'Fix all errors and return only the corrected XML.',
  nothingToRepair: 'Nothing to repair.',
};

const diag = (
  partial: Partial<Diagnostic> & Pick<Diagnostic, 'severity' | 'source'>,
): Diagnostic => ({
  code: 'X',
  messageKey: 'k',
  ...partial,
});

const fmt = (d: Diagnostic): string => `msg:${d.code}:${String(d.params?.detail ?? '')}`;

describe('buildRepairReport', () => {
  it('reports nothing to repair for empty and info-only input', () => {
    const text = buildRepairReport({
      diagnostics: [diag({ severity: 'info', source: 'xsd' })],
      documentName: 'a.xml',
      labels,
      formatMessage: fmt,
    });
    expect(text).toBe('REPAIR REPORT\nDocument: a.xml\n\nNothing to repair.\n');
  });

  it('groups by source, lists errors before warnings, and includes location, XPath, and detail', () => {
    const text = buildRepairReport({
      documentName: 'llm.xml',
      labels,
      formatMessage: fmt,
      diagnostics: [
        diag({ severity: 'warning', source: 'xsd', code: 'W1' }),
        diag({
          severity: 'error',
          source: 'xsd',
          code: 'E1',
          range: { line: 3, column: 7, offset: 20 },
          xpath: '/root/item[2]',
          params: { detail: "Element 'x': Expected is one of ( a, b )." },
        }),
        diag({ severity: 'error', source: 'schematron', code: 'R1', xpath: '/root' }),
        diag({
          severity: 'error',
          source: 'parser',
          code: 'P1',
          range: { line: 1, column: 2, offset: 1 },
        }),
      ],
    });
    expect(text).toBe(
      [
        'REPAIR REPORT',
        'Document: llm.xml',
        'Summary: 3 errors, 1 warnings',
        '',
        '## parser (1)',
        '1. [error] line 1, column 2',
        '   msg:P1:',
        '',
        '## xsd (2)',
        '1. [error] line 3, column 7 | XPath: /root/item[2]',
        "   msg:E1:Element 'x': Expected is one of ( a, b ).",
        '2. [warning]',
        '   msg:W1:',
        '',
        '## schematron (1)',
        '1. [error] XPath: /root',
        '   msg:R1:',
        '',
        'Fix all errors and return only the corrected XML.',
        '',
      ].join('\n'),
    );
  });

  it('does not repeat a detail that the localized message already contains', () => {
    const text = buildRepairReport({
      documentName: 'a.xml',
      labels,
      formatMessage: (d) => `XSD validation: ${String(d.params?.detail)}`,
      diagnostics: [diag({ severity: 'error', source: 'xsd', params: { detail: 'bad value' } })],
    });
    expect(text).not.toContain('Detail:');
  });

  it('selectRepairDiagnostics drops info diagnostics', () => {
    const kept = selectRepairDiagnostics([
      diag({ severity: 'info', source: 'core' }),
      diag({ severity: 'error', source: 'core' }),
    ]);
    expect(kept).toHaveLength(1);
  });
});
