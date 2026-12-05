import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ResourceBundle } from '@xmlens/project';
import {
  detectOutputMethod,
  installXsltHooks,
  runXslt,
  uninstallXsltHooks,
  xpathStringLiteral,
  type XsltDocumentLike,
  type XsltLibrary,
  type XsltStylesheetLike,
} from './xsltEngine';

const enc = new TextEncoder();

function makeBundle(
  files: Record<string, string>,
  unresolved: ResourceBundle['unresolved'] = [],
): ResourceBundle {
  return {
    rootUri: 'project:/main.xsl',
    entries: new Map(Object.entries(files).map(([k, v]) => [k, enc.encode(v)])),
    unresolved,
    edges: [],
    versions: new Map(),
  };
}

interface FakeScript {
  readonly log?: readonly string[];
  readonly fetchUrls?: readonly string[];
  readonly output?: string;
  readonly failParseSource?: boolean;
  readonly failApply?: boolean;
  readonly fetched?: Record<string, number>;
}

function fakeLibrary(script: FakeScript, deleted: string[] = []): XsltLibrary {
  const doc = (name: string): XsltDocumentLike => ({ delete: () => void deleted.push(name) });
  return {
    async parseDocument() {
      if (script.failParseSource === true) {
        console.error('project:/in.xml:1: parser error : broken');
        throw new Error('Constructor called with null pointer (0)');
      }
      return doc('doc');
    },
    async parseStylesheet(): Promise<XsltStylesheetLike> {
      return {
        ...doc('sheet'),
        async apply() {
          for (const l of script.log ?? []) {
            console.log(l);
          }
          for (const url of script.fetchUrls ?? []) {
            const res = await fetch(url);
            if (script.fetched !== undefined) {
              script.fetched[url] = res.status;
            }
          }
          if (script.failApply === true) {
            throw new Error('Failed to apply XSLT stylesheet to XML document');
          }
          return doc('result');
        },
        applyToString: () => script.output ?? '<out/>',
      };
    },
  };
}

beforeEach(() => installXsltHooks());
afterEach(() => uninstallXsltHooks());

describe('runXslt', () => {
  const input = (bundle: ResourceBundle) => ({
    bundle,
    source: enc.encode('<a/>'),
    sourceUri: 'project:/in.xml',
    params: {},
  });

  it('returns output, serves bundle files to fetch, refuses everything else', async () => {
    const fetched: Record<string, number> = {};
    const deleted: string[] = [];
    const bundle = makeBundle({ 'project:/main.xsl': '<x/>', 'project:/data.xml': '<d/>' });
    const result = await runXslt(
      fakeLibrary(
        {
          log: ['from xsl:message'],
          fetchUrls: ['project:/data.xml', 'https://example.com/x.xml', 'file:///etc/passwd'],
          fetched,
          output: '<out/>',
        },
        deleted,
      ),
      input(bundle),
      true,
    );
    expect(result.outcome).toBe('ok');
    expect(result.output).toBe('<out/>');
    expect(fetched).toEqual({
      'project:/data.xml': 200,
      'https://example.com/x.xml': 404,
      'file:///etc/passwd': 404,
    });
    const keys = result.diagnostics.map((d) => d.messageKey);
    expect(keys.filter((k) => k === 'diagnostics.xslt.refusedAccess')).toHaveLength(2);
    expect(keys).toContain('diagnostics.xslt.message');
    expect(deleted.sort()).toEqual(['doc', 'result', 'sheet']);
  });

  it('turns captured error lines into a transform failure even when apply succeeds', async () => {
    const result = await runXslt(
      fakeLibrary({ log: ['runtime error: file project:/main.xsl line 4 element value-of'] }),
      input(makeBundle({ 'project:/main.xsl': '<x/>' })),
      true,
    );
    expect(result.outcome).toBe('transform-error');
    expect(result.output).toBeNull();
  });

  it('reports source errors, apply failures, and terminate=yes messages', async () => {
    const bundle = makeBundle({ 'project:/main.xsl': '<x/>' });
    const source = await runXslt(fakeLibrary({ failParseSource: true }), input(bundle), true);
    expect(source.outcome).toBe('source-error');
    expect(source.diagnostics[0]?.messageKey).toBe('diagnostics.xslt.sourceError');

    const terminated = await runXslt(
      fakeLibrary({ log: ['stop here'], failApply: true }),
      input(bundle),
      true,
    );
    expect(terminated.outcome).toBe('transform-error');
    expect(terminated.diagnostics.map((d) => d.messageKey)).toEqual([
      'diagnostics.xslt.message',
      'diagnostics.xslt.transformFailed',
    ]);
  });

  it('reports unsupported browsers and a missing stylesheet without touching the engine', async () => {
    const bundle = makeBundle({ 'project:/main.xsl': '<x/>' });
    const lib = fakeLibrary({});
    expect((await runXslt(lib, input(bundle), false)).outcome).toBe('unsupported');
    const empty = makeBundle({});
    expect((await runXslt(lib, input(empty), true)).outcome).toBe('stylesheet-error');
  });

  it('adds warnings for unresolved xsl:include / xsl:import / document() references', async () => {
    const bundle = makeBundle({ 'project:/main.xsl': '<x/>' }, [
      { from: 'project:/main.xsl', ref: 'gone.xml', reason: 'not-found', kind: 'xsl-document' },
      { from: 'project:/main.xsl', ref: 'x.xsd', reason: 'not-found', kind: 'xs-import' },
    ] as ResourceBundle['unresolved']);
    const result = await runXslt(fakeLibrary({}), input(bundle), true);
    const unresolved = result.diagnostics.filter(
      (d) => d.messageKey === 'diagnostics.xslt.unresolvedReference',
    );
    expect(unresolved).toHaveLength(1);
    expect(unresolved[0]?.params).toMatchObject({ ref: 'gone.xml' });
  });
});

describe('xpathStringLiteral', () => {
  it('quotes values safely for XPath 1.0', () => {
    expect(xpathStringLiteral('abc')).toBe("'abc'");
    expect(xpathStringLiteral("it's")).toBe('"it\'s"');
    expect(xpathStringLiteral(`a'b"c`)).toBe(`concat('a', "'", 'b"c')`);
    expect(xpathStringLiteral('')).toBe("''");
    expect(xpathStringLiteral('日本語')).toBe("'日本語'");
  });
});

describe('detectOutputMethod', () => {
  it('uses xsl:output when present, else the XSLT 1.0 default', () => {
    expect(detectOutputMethod('<xsl:output method="text"/>', '<a/>')).toBe('text');
    expect(detectOutputMethod("<xsl:output indent='yes' method='HTML'/>", 'x')).toBe('html');
    expect(detectOutputMethod('<s/>', '<?xml version="1.0"?>\n<a/>')).toBe('xml');
    expect(detectOutputMethod('<s/>', '<HTML><body/></HTML>')).toBe('html');
    expect(detectOutputMethod('<s/>', 'plain text')).toBe('text');
  });
});
