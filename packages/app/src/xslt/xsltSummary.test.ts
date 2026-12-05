import { describe, expect, it } from 'vitest';
import {
  isStylesheetPath,
  listProjectStylesheetPaths,
  mapXsltCallResult,
  outputFileName,
  parseXsltParams,
  resolveSelectedPath,
} from './xsltSummary';

describe('xsltSummary', () => {
  it('recognizes and sorts stylesheet paths', () => {
    expect(isStylesheetPath('a/b.XSL')).toBe(true);
    expect(isStylesheetPath('a.xslt')).toBe(true);
    expect(isStylesheetPath('a.xsd')).toBe(false);
    expect(listProjectStylesheetPaths(['z.xsl', 'a.xml', 'm.xslt'])).toEqual(['m.xslt', 'z.xsl']);
    expect(resolveSelectedPath('m.xslt', ['m.xslt', 'z.xsl'])).toBe('m.xslt');
    expect(resolveSelectedPath('gone.xsl', ['m.xslt'])).toBe('m.xslt');
    expect(resolveSelectedPath(null, [])).toBeNull();
  });

  it('parses name=value lines, keeps values verbatim, and reports invalid lines', () => {
    const parsed = parseXsltParams(
      'lang=ja\n# comment\n\n title = a = b \nbad line\n=novalue\n日本=語\r\nx=',
    );
    expect(parsed.params).toEqual({ lang: 'ja', title: ' a = b ', 日本: '語', x: '' });
    expect(parsed.invalidLines).toEqual([5, 6]);
  });

  it('names the result tab after the source and output method', () => {
    expect(outputFileName('html', 'doc.xml')).toBe('doc-result.html');
    expect(outputFileName('text', 'dir/doc.v2.xml')).toBe('doc.v2-result.txt');
    expect(outputFileName('xml', null)).toBe('result.xml');
  });

  it('maps worker call results', () => {
    expect(mapXsltCallResult({ status: 'cancelled' })).toBeNull();
    expect(mapXsltCallResult({ status: 'timeout' })?.outcome).toBe('timeout');
    const err = mapXsltCallResult({ status: 'error', message: 'boom' });
    expect(err?.outcome).toBe('engine-error');
    expect(err?.diagnostics[0]?.params).toEqual({ detail: 'boom' });
    const ok = mapXsltCallResult({
      status: 'ok',
      result: { outcome: 'ok', output: '<a/>', outputMethod: 'xml', diagnostics: [] },
    });
    expect(ok).toMatchObject({ outcome: 'ok', output: '<a/>' });
  });
});
