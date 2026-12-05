import { describe, expect, it } from 'vitest';
import { findNonAsciiSchemaReferences, toEngineFileMap } from './engineFileMap';
import type { ResourceBundle } from './resourceBundle';
import { utf8 } from './testBytes';

const bytes = (s: string): Uint8Array => utf8(s);

function makeBundle(partial: Partial<ResourceBundle>): ResourceBundle {
  return {
    rootUri: 'project:/schemas/main.xsd',
    entries: new Map(),
    unresolved: [],
    edges: [],
    versions: new Map(),
    ...partial,
  };
}

describe('toEngineFileMap', () => {
  it('aliases the literal reference resolved against the including document', () => {
    const common = bytes('<common/>');
    const bundle = makeBundle({
      entries: new Map([
        ['project:/schemas/main.xsd', bytes('<main/>')],
        ['project:/vendor/common.xsd', common],
      ]),
      edges: [
        {
          from: 'project:/schemas/main.xsd',
          ref: 'http://x.example/schemas/common.xsd',
          to: 'project:/vendor/common.xsd',
          kind: 'xs-import',
        },
        {
          from: 'project:/schemas/main.xsd',
          ref: '../vendor/common.xsd',
          to: 'project:/vendor/common.xsd',
          kind: 'xs-include',
        },
      ],
    });
    const map = toEngineFileMap(bundle);
    expect(map.get('http://x.example/schemas/common.xsd')).toBe(common);
    expect(map.get('project:/vendor/common.xsd')).toBe(common);
    expect(map.size).toBe(3);
  });

  it('skips edges whose target bytes are missing', () => {
    const map = toEngineFileMap(
      makeBundle({
        edges: [{ from: 'project:/a.xsd', ref: 'b.xsd', to: 'project:/b.xsd', kind: 'xs-include' }],
      }),
    );
    expect(map.size).toBe(0);
  });
});

describe('findNonAsciiSchemaReferences', () => {
  it('warns once per raw non-ASCII schema reference and ignores other kinds', () => {
    const bundle = makeBundle({
      edges: [
        { from: 'project:/a.xsd', ref: '型.xsd', to: 'project:/型.xsd', kind: 'xs-import' },
        { from: 'project:/a.xsd', ref: '型.xsd', to: 'project:/型.xsd', kind: 'xs-import' },
        { from: 'project:/a.xsd', ref: '%E5%9E%8B.xsd', to: 'project:/型.xsd', kind: 'xs-import' },
        { from: 'project:/a.xsl', ref: '型.xsl', to: 'project:/型.xsl', kind: 'xsl-include' },
      ],
      unresolved: [
        {
          from: 'project:/a.xsd',
          ref: '無.xsd',
          reason: 'not-found',
          kind: 'xs-include',
        },
      ],
    });
    const diags = findNonAsciiSchemaReferences(bundle);
    expect(diags.map((d) => d.params?.['ref'])).toEqual(['型.xsd', '無.xsd']);
    expect(diags.every((d) => d.severity === 'warning')).toBe(true);
  });
});
