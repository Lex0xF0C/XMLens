import { describe, expect, it } from 'vitest';
import { parseCatalog, XML_CATALOG_NAMESPACE } from './catalog';
import { MemoryFs, type ProjectFileSystem } from './projectFileSystem';
import {
  BUNDLE_DIAGNOSTIC_KEYS,
  BUNDLE_HARD_LIMITS,
  buildResourceBundle,
  type BuildResourceBundleOptions,
} from './resourceBundle';
import { createResourceResolver } from './resourceResolver';
import { structuredCloneForTest, utf8, utf8Decode } from './testBytes';
import { XSD_NAMESPACE } from './referenceExtractor';

const enc = utf8;
const dec = utf8Decode;

function xsd(body: string): string {
  return `<?xml version="1.0"?><xs:schema xmlns:xs="${XSD_NAMESPACE}">${body}</xs:schema>`;
}

async function setup(
  files: Record<string, string | Uint8Array>,
  extra: Partial<BuildResourceBundleOptions> & {
    catalogs?: Parameters<typeof createResourceResolver>[0] extends infer O
      ? O extends { catalogs?: infer C }
        ? C
        : never
      : never;
    profileLayer?: string[];
    attachedFiles?: string[];
  } = {},
  rootUri = 'project:/main.xsd',
) {
  const fs = new MemoryFs();
  for (const [path, content] of Object.entries(files)) {
    await fs.write(path, typeof content === 'string' ? enc(content) : content);
  }
  const listed = await fs.list();
  const paths = listed.ok ? listed.entries.map((e) => e.path) : [];
  const resolver = createResourceResolver({
    projectFiles: paths,
    ...(extra.catalogs ? { catalogs: extra.catalogs } : {}),
    ...(extra.profileLayer ? { profileLayer: extra.profileLayer } : {}),
    ...(extra.attachedFiles ? { attachedFiles: extra.attachedFiles } : {}),
  });
  const { catalogs: _c, profileLayer: _p, attachedFiles: _a, ...rest } = extra;
  void _c;
  void _p;
  void _a;
  return {
    fs,
    resolver,
    options: { rootUri, fs, resolver, ...rest } as BuildResourceBundleOptions,
  };
}

describe('buildResourceBundle', () => {
  it('collects a multi-file XSD closure (import + include) via a catalog', async () => {
    const catalog = parseCatalog(
      `<catalog xmlns="${XML_CATALOG_NAMESPACE}"><uri name="urn:example:common.xsd" uri="project:/lib/common.xsd"/></catalog>`,
      'project:/catalog.xml',
    );
    const { options } = await setup(
      {
        'main.xsd': xsd(
          `<xs:include schemaLocation="types/types.xsd"/><xs:import namespace="urn:c" schemaLocation="urn:example:common.xsd"/>`,
        ),
        'types/types.xsd': xsd(`<xs:include schemaLocation="../lib/leaf.xsd"/>`),
        'lib/common.xsd': xsd(`<xs:include schemaLocation="leaf.xsd"/>`),
        'lib/leaf.xsd': xsd(''),
        'unrelated.xsd': xsd(''),
      },
      { catalogs: [catalog] },
    );
    const result = await buildResourceBundle(options);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.complete).toBe(true);
    expect([...result.bundle.entries.keys()]).toEqual([
      'project:/main.xsd',
      'project:/types/types.xsd',
      'project:/lib/common.xsd',
      'project:/lib/leaf.xsd',
    ]);
    expect(result.bundle.edges).toEqual([
      {
        from: 'project:/main.xsd',
        ref: 'types/types.xsd',
        to: 'project:/types/types.xsd',
        kind: 'xs-include',
      },
      {
        from: 'project:/main.xsd',
        ref: 'urn:example:common.xsd',
        to: 'project:/lib/common.xsd',
        kind: 'xs-import',
      },
      {
        from: 'project:/types/types.xsd',
        ref: '../lib/leaf.xsd',
        to: 'project:/lib/leaf.xsd',
        kind: 'xs-include',
      },
      {
        from: 'project:/lib/common.xsd',
        ref: 'leaf.xsd',
        to: 'project:/lib/leaf.xsd',
        kind: 'xs-include',
      },
    ]);
    expect(result.bundle.unresolved).toEqual([]);
  });

  it('loads a DTD named by DOCTYPE without parsing it', async () => {
    const { options } = await setup(
      {
        'doc.xml': `<!DOCTYPE n SYSTEM "n.dtd"><n/>`,
        'n.dtd': '<!ELEMENT n EMPTY> <!ENTITY % x SYSTEM "evil.dtd">',
      },
      {},
      'project:/doc.xml',
    );
    const result = await buildResourceBundle(options);
    expect(result.ok && [...result.bundle.entries.keys()]).toEqual([
      'project:/doc.xml',
      'project:/n.dtd',
    ]);
  });

  it('detects cycles without looping and reports them as info', async () => {
    const { options } = await setup({
      'main.xsd': xsd(`<xs:include schemaLocation="b.xsd"/>`),
      'b.xsd': xsd(`<xs:include schemaLocation="main.xsd"/>`),
    });
    const result = await buildResourceBundle(options);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.bundle.entries.size).toBe(2);
      expect(result.complete).toBe(true);
      const cycle = result.diagnostics.filter((d) => d.code === 'BUNDLE_CYCLE_DETECTED');
      expect(cycle).toHaveLength(1);
      expect(cycle[0]?.severity).toBe('info');
    }
  });

  it('enforces the depth limit', async () => {
    const { options } = await setup({
      'main.xsd': xsd(`<xs:include schemaLocation="a.xsd"/>`),
      'a.xsd': xsd(`<xs:include schemaLocation="b.xsd"/>`),
      'b.xsd': xsd(''),
    });
    const result = await buildResourceBundle({ ...options, limits: { maxDepth: 1 } });
    expect(result.ok && result.complete).toBe(false);
    if (result.ok) {
      expect([...result.bundle.entries.keys()]).toEqual(['project:/main.xsd', 'project:/a.xsd']);
      expect(result.bundle.unresolved).toEqual([
        { from: 'project:/a.xsd', ref: 'b.xsd', reason: 'depth-limit', kind: 'xs-include' },
      ]);
    }
  });

  it('enforces file count, total bytes and per-file byte limits', async () => {
    const files = {
      'main.xsd': xsd(`<xs:include schemaLocation="a.xsd"/><xs:include schemaLocation="b.xsd"/>`),
      'a.xsd': xsd(''),
      'b.xsd': xsd(''),
    };
    const { options } = await setup(files);

    const byFiles = await buildResourceBundle({ ...options, limits: { maxFiles: 2 } });
    expect(byFiles.ok && byFiles.bundle.unresolved.map((u) => u.reason)).toEqual(['file-limit']);

    const rootSize = enc(files['main.xsd']).length;
    const byTotal = await buildResourceBundle({
      ...options,
      limits: { maxTotalBytes: rootSize + enc(files['a.xsd']).length },
    });
    expect(byTotal.ok && [...byTotal.bundle.entries.keys()]).toEqual([
      'project:/main.xsd',
      'project:/a.xsd',
    ]);
    expect(byTotal.ok && byTotal.bundle.unresolved.map((u) => u.reason)).toEqual(['byte-limit']);

    const perFile = await buildResourceBundle({
      ...options,
      limits: { maxBytesPerFile: enc(files['a.xsd']).length },
    });
    expect(perFile.ok).toBe(false);
    if (!perFile.ok) {
      expect(perFile.reason).toBe('root-unavailable');
    }
  });

  it('clamps limits above the hard limits with a diagnostic', async () => {
    const { options } = await setup({ 'main.xsd': xsd('') });
    const result = await buildResourceBundle({
      ...options,
      limits: { maxDepth: BUNDLE_HARD_LIMITS.maxDepth + 1000 },
    });
    expect(result.ok).toBe(true);
    expect(result.diagnostics.some((d) => d.code === 'BUNDLE_LIMIT_CLAMPED')).toBe(true);
  });

  it('records unresolved references and marks the bundle incomplete', async () => {
    const { options } = await setup({
      'main.xsd': xsd(`<xs:include schemaLocation="missing.xsd"/>`),
    });
    const result = await buildResourceBundle(options);
    expect(result.ok && result.complete).toBe(false);
    if (result.ok) {
      expect(result.bundle.unresolved).toEqual([
        { from: 'project:/main.xsd', ref: 'missing.xsd', reason: 'not-found', kind: 'xs-include' },
      ]);
      expect(result.diagnostics.some((d) => d.code === 'BUNDLE_UNRESOLVED_REFERENCE')).toBe(true);
    }
  });

  it('never fetches external network URIs', async () => {
    let layerCalls = 0;
    const { options } = await setup({
      'main.xsd': xsd(`<xs:import namespace="urn:x" schemaLocation="https://example.org/x.xsd"/>`),
    });
    const result = await buildResourceBundle({
      ...options,
      loadLayerBytes: () => {
        layerCalls += 1;
        return undefined;
      },
    });
    expect(layerCalls).toBe(0);
    expect(result.ok && result.bundle.unresolved.map((u) => u.reason)).toEqual([
      'external-network',
    ]);
  });

  it('loads user-attached bytes through loadLayerBytes, including for http URIs', async () => {
    const { options } = await setup(
      {
        'main.xsd': xsd(
          `<xs:import namespace="urn:x" schemaLocation="https://example.org/x.xsd"/>`,
        ),
      },
      { attachedFiles: ['https://example.org/x.xsd'] },
    );
    const result = await buildResourceBundle({
      ...options,
      loadLayerBytes: (layer, uri) =>
        layer === 'attached' && uri === 'https://example.org/x.xsd' ? enc(xsd('')) : undefined,
    });
    expect(result.ok && result.bundle.entries.has('https://example.org/x.xsd')).toBe(true);
    expect(result.ok && result.complete).toBe(true);
  });

  it('reports layer-bytes-unavailable when no provider is supplied for an attached file', async () => {
    const { options } = await setup(
      {
        'main.xsd': xsd(
          `<xs:import namespace="urn:x" schemaLocation="https://example.org/x.xsd"/>`,
        ),
      },
      { attachedFiles: ['https://example.org/x.xsd'] },
    );
    const result = await buildResourceBundle(options);
    expect(result.ok && result.bundle.unresolved.map((u) => u.reason)).toEqual([
      'layer-bytes-unavailable',
    ]);
  });

  it('uses rootBytes for an unsaved root and rejects relative refs from untitled:N', async () => {
    const { options } = await setup({ 'a.xsd': xsd('') });
    const result = await buildResourceBundle({
      ...options,
      rootUri: 'untitled:1',
      rootBytes: enc(xsd(`<xs:include schemaLocation="a.xsd"/>`)),
    });
    expect(result.ok && result.bundle.entries.has('untitled:1')).toBe(true);
    expect(result.ok && result.bundle.unresolved.map((u) => u.reason)).toEqual(['invalid']);
  });

  it('fails with root-unavailable when the root cannot be read', async () => {
    const { options } = await setup({ 'a.xsd': xsd('') }, {}, 'project:/nope.xsd');
    const result = await buildResourceBundle(options);
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toBe('root-unavailable');
    expect(result.diagnostics[0]?.messageKey).toBe(BUNDLE_DIAGNOSTIC_KEYS.ROOT_UNAVAILABLE);
  });

  it('aborts before starting and between steps, never returning a partial success', async () => {
    const { options } = await setup({
      'main.xsd': xsd(`<xs:include schemaLocation="a.xsd"/>`),
      'a.xsd': xsd(''),
    });
    const before = await buildResourceBundle({ ...options, signal: { aborted: true } });
    expect(!before.ok && before.reason).toBe('aborted');

    const signal = { aborted: false };
    const fs = options.fs;
    const abortingFs: ProjectFileSystem = {
      stat: fs.stat.bind(fs),
      list: fs.list.bind(fs),
      write: fs.write.bind(fs),
      remove: fs.remove.bind(fs),
      read: async (path) => {
        const r = await fs.read(path);
        if (path === 'main.xsd') {
          signal.aborted = true;
        }
        return r;
      },
    };
    const mid = await buildResourceBundle({ ...options, fs: abortingFs, signal });
    expect(mid.ok).toBe(false);
    expect(!mid.ok && mid.reason).toBe('aborted');
  });

  it('produces stable output order and records version tokens', async () => {
    const { options, fs } = await setup({
      'main.xsd': xsd(`<xs:include schemaLocation="z.xsd"/><xs:include schemaLocation="a.xsd"/>`),
      'a.xsd': xsd(''),
      'z.xsd': xsd(''),
    });
    const first = await buildResourceBundle(options);
    const second = await buildResourceBundle(options);
    expect(first.ok && second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect([...first.bundle.entries.keys()]).toEqual([
        'project:/main.xsd',
        'project:/z.xsd',
        'project:/a.xsd',
      ]);
      expect([...first.bundle.entries.keys()]).toEqual([...second.bundle.entries.keys()]);
      const stat = await fs.stat('z.xsd');
      expect(stat.ok && stat.stat?.version).toBeTruthy();
      expect(first.bundle.versions.get('project:/z.xsd')).toBe(
        stat.ok ? stat.stat?.version : undefined,
      );
    }
  });

  it('isolates the bundle from the file system and survives structuredClone', async () => {
    const { options, fs } = await setup({ 'main.xsd': xsd('') });
    const result = await buildResourceBundle(options);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const original = dec(result.bundle.entries.get('project:/main.xsd'));
    result.bundle.entries.get('project:/main.xsd')?.fill(0x20);
    const reread = await fs.read('main.xsd');
    expect(reread.ok && dec(reread.bytes)).toBe(original);

    expect(Object.isFrozen(result.bundle)).toBe(true);
    expect(Object.isFrozen(result.bundle.edges)).toBe(true);
    const cloned = structuredCloneForTest(result.bundle);
    expect(cloned.rootUri).toBe('project:/main.xsd');
    expect(cloned.entries.get('project:/main.xsd')).toBeInstanceOf(Uint8Array);
  });

  it('extracts references from UTF-16 documents and skips undecodable encodings with a warning', async () => {
    const text = xsd(`<xs:include schemaLocation="a.xsd"/>`);
    const utf16 = new Uint8Array(2 + text.length * 2);
    utf16[0] = 0xff;
    utf16[1] = 0xfe;
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charCodeAt(i);
      utf16[2 + i * 2] = c & 0xff;
      utf16[3 + i * 2] = c >> 8;
    }
    const { options } = await setup({ 'main.xsd': utf16, 'a.xsd': xsd('') });
    const ok = await buildResourceBundle(options);
    expect(ok.ok && ok.bundle.entries.has('project:/a.xsd')).toBe(true);

    const sjis = enc(
      `<?xml version="1.0" encoding="Shift_JIS"?><xs:schema xmlns:xs="${XSD_NAMESPACE}"/>`,
    );
    const { options: o2 } = await setup({ 'main.xsd': sjis });
    const skipped = await buildResourceBundle(o2);
    expect(skipped.ok).toBe(true);
    expect(skipped.diagnostics.some((d) => d.code === 'XMLBYTES_UNSUPPORTED_ENCODING')).toBe(true);
  });

  it('supports CJK file names', async () => {
    const { options } = await setup(
      {
        'メイン.xsd': xsd(`<xs:include schemaLocation="共通/型.xsd"/>`),
        '共通/型.xsd': xsd(''),
      },
      {},
      'project:/メイン.xsd',
    );
    const result = await buildResourceBundle(options);
    expect(result.ok && [...result.bundle.entries.keys()]).toEqual([
      'project:/メイン.xsd',
      'project:/共通/型.xsd',
    ]);
  });

  it('does not expand external entities declared in a document', async () => {
    const { options } = await setup({
      'main.xsd': `<!DOCTYPE s [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]><s xmlns="${XSD_NAMESPACE}">&xxe;</s>`,
    });
    const result = await buildResourceBundle(options);
    expect(result.ok && result.bundle.entries.size).toBe(1);
    expect(result.diagnostics.some((d) => d.code === 'REFERENCE_XML_ERROR')).toBe(true);
  });
});
