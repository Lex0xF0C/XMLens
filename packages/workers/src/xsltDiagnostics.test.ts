import { describe, expect, it } from 'vitest';
import {
  hasErrorEntry,
  parseXsltStderr,
  stderrEntriesToDiagnostics,
  XSLT_DIAGNOSTIC_KEYS,
} from './xsltDiagnostics';

// Lines captured from `@pretextbook/libxslt-wasm` 0.1.1 in Chromium (one console call per line).
describe('parseXsltStderr', () => {
  it('treats plain lines before any error as xsl:message output', () => {
    const entries = parseXsltStderr(['hello msg', 'second']);
    expect(entries).toEqual([
      { kind: 'message', detail: 'hello msg' },
      { kind: 'message', detail: 'second' },
    ]);
    expect(hasErrorEntry(entries)).toBe(false);
  });

  it('parses parser errors and skips the source excerpt and caret lines', () => {
    const entries = parseXsltStderr([
      'project:/main.xsl:1: parser error : Opening and ending tag mismatch: o line 1 and xsl:template',
      'http://www.w3.org/1999/XSL/Transform"><xsl:template match="/"><o></xsl:template>',
      '                                                                               ^',
      'project:/main.xsl:1: parser error : Opening and ending tag mismatch: template line 1 and stylesheet',
      '/1999/XSL/Transform"><xsl:template match="/"><o></xsl:template></xsl:stylesheet>',
      '                                                                               ^',
    ]);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      kind: 'parser-error',
      file: 'project:/main.xsl',
      line: 1,
      detail: 'Opening and ending tag mismatch: o line 1 and xsl:template',
    });
    expect(hasErrorEntry(entries)).toBe(true);
  });

  it('attaches trailing detail lines to compilation errors', () => {
    const entries = parseXsltStderr([
      'compilation error: file project:/main.xsl line 3 element nonsense',
      'xsltStylePreCompute: unknown xsl:nonsense',
      'xsltApplySequenceConstructor: nonsense was not compiled',
    ]);
    expect(entries).toEqual([
      {
        kind: 'compilation-error',
        file: 'project:/main.xsl',
        line: 3,
        element: 'nonsense',
        detail:
          'xsltStylePreCompute: unknown xsl:nonsense xsltApplySequenceConstructor: nonsense was not compiled',
      },
    ]);
  });

  it('merges a preceding XPath error into the runtime error that follows', () => {
    const entries = parseXsltStderr([
      'XPath error : Unregistered function: foo',
      'runtime error: file project:/main.xsl line 1 element value-of',
      'XPath evaluation returned no result.',
    ]);
    expect(entries).toEqual([
      {
        kind: 'runtime-error',
        file: 'project:/main.xsl',
        line: 1,
        element: 'value-of',
        detail: 'Unregistered function: foo XPath evaluation returned no result.',
      },
    ]);
  });

  it('keeps an xsl:message and a later error apart', () => {
    const entries = parseXsltStderr([
      'note',
      'runtime error: file project:/m.xsl line 2 element x',
    ]);
    expect(entries.map((e) => e.kind)).toEqual(['message', 'runtime-error']);
  });
});

describe('stderrEntriesToDiagnostics', () => {
  it('maps kinds to keys, severities, and source vs stylesheet errors', () => {
    const entries = parseXsltStderr([
      'a message',
      'project:/in.xml:1: parser error : bad source',
      '<a><b></a>',
      '          ^',
      'project:/main.xsl:2: parser warning : odd',
      'compilation error: file project:/main.xsl line 3 element nonsense',
    ]);
    const diagnostics = stderrEntriesToDiagnostics(entries, 'project:/in.xml');
    expect(diagnostics.map((d) => [d.severity, d.messageKey])).toEqual([
      ['info', XSLT_DIAGNOSTIC_KEYS.MESSAGE],
      ['error', XSLT_DIAGNOSTIC_KEYS.SOURCE_ERROR],
      ['warning', XSLT_DIAGNOSTIC_KEYS.STYLESHEET_WARNING],
      ['error', XSLT_DIAGNOSTIC_KEYS.STYLESHEET_ERROR],
    ]);
    expect(diagnostics.every((d) => d.source === 'xslt' && d.range === undefined)).toBe(true);
    expect(diagnostics[1]?.params).toMatchObject({ file: 'project:/in.xml', line: 1 });
  });
});
