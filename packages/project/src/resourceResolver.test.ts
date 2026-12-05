import { describe, expect, it } from 'vitest';
import { parseCatalog, XML_CATALOG_NAMESPACE } from './catalog';
import { createResourceResolver, RESOLVER_DIAGNOSTIC_KEYS } from './resourceResolver';

function wrapCatalog(body: string, attrs = ''): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<catalog xmlns="${XML_CATALOG_NAMESPACE}"${attrs ? ' ' + attrs : ''}>
${body}
</catalog>`;
}

describe('createResourceResolver (synchronous ResourceResolver.locate)', () => {
  it('resolves across layers in exact ADR-0009 precedence order: Catalog > Project > Profile > Attached > not-found', () => {
    const parsedCatalog = parseCatalog(
      wrapCatalog(
        `<uri name="project:/schemas/legal.xsd" uri="project:/catalog-override/legal.xsd"/>`,
      ),
      'project:/catalog.xml',
    );
    expect(parsedCatalog.ok).toBe(true);

    const resolver = createResourceResolver({
      catalogs: [parsedCatalog],
      projectFiles: ['schemas/legal.xsd', 'schemas/common.xsd', 'main.xml'],
      profileLayer: [
        'project:/schemas/common.xsd', // shadowed by projectFiles
        'profile:/akn/akomantoso30.xsd',
        'https://docs.oasis-open.org/shared.xsd',
      ],
      attachedFiles: [
        'profile:/akn/akomantoso30.xsd', // shadowed by profileLayer
        'https://example.org/attached-only.xsd',
      ],
    });

    // 1. Catalog beats Project files
    const fromCatalog = resolver.locate({
      uri: 'schemas/legal.xsd',
      baseUri: 'project:/main.xml',
      nature: 'xsd',
    });
    expect(fromCatalog.ok).toBe(true);
    if (fromCatalog.ok) {
      expect(fromCatalog.uri).toBe('project:/catalog-override/legal.xsd');
      expect(fromCatalog.layer).toBe('catalog');
      expect(fromCatalog.trace[0]).toMatchObject({
        layer: 'input',
        status: 'normalized',
        targetUri: 'project:/schemas/legal.xsd',
      });
      expect(fromCatalog.trace[1]).toMatchObject({
        layer: 'catalog',
        status: 'matched',
      });
    }

    // 2. Project files beat Profile Pack
    const fromProject = resolver.locate({
      uri: '../schemas/common.xsd',
      baseUri: 'project:/docs/doc.xml',
      nature: 'xsd',
    });
    expect(fromProject.ok).toBe(true);
    if (fromProject.ok) {
      expect(fromProject.uri).toBe('project:/schemas/common.xsd');
      expect(fromProject.layer).toBe('project');
      expect(fromProject.trace.map((s) => `${s.layer}:${s.status}`)).toEqual([
        'input:normalized',
        'catalog:miss',
        'project:matched',
      ]);
    }

    // 3. Profile Pack beats Attached files
    const fromProfile = resolver.locate({
      uri: 'profile:/akn/akomantoso30.xsd',
      nature: 'xsd',
    });
    expect(fromProfile.ok).toBe(true);
    if (fromProfile.ok) {
      expect(fromProfile.uri).toBe('profile:/akn/akomantoso30.xsd');
      expect(fromProfile.layer).toBe('profile');
      expect(fromProfile.trace.map((s) => `${s.layer}:${s.status}`)).toEqual([
        'input:normalized',
        'catalog:miss',
        'project:miss',
        'profile:matched',
      ]);
    }

    // 4. Attached files resolve when missing from earlier layers
    const fromAttached = resolver.locate({
      uri: 'https://example.org/attached-only.xsd',
      nature: 'xsd',
    });
    expect(fromAttached.ok).toBe(true);
    if (fromAttached.ok) {
      expect(fromAttached.uri).toBe('https://example.org/attached-only.xsd');
      expect(fromAttached.layer).toBe('attached');
      expect(fromAttached.trace.map((s) => `${s.layer}:${s.status}`)).toEqual([
        'input:normalized',
        'catalog:miss',
        'project:miss',
        'profile:miss',
        'attached:matched',
      ]);
    }

    // 5. Missing non-network URI -> not-found
    const missing = resolver.locate({
      uri: 'missing.xsd',
      baseUri: 'project:/main.xml',
      nature: 'xsd',
    });
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.reason).toBe('not-found');
      expect(missing.trace.map((s) => `${s.layer}:${s.status}`)).toEqual([
        'input:normalized',
        'catalog:miss',
        'project:miss',
        'profile:miss',
        'attached:miss',
      ]);
      expect(missing.diagnostics[0]).toMatchObject({
        code: 'RESOLVER_NOT_FOUND',
        messageKey: RESOLVER_DIAGNOSTIC_KEYS.NOT_FOUND,
        source: 'resolver',
      });
    }
  });

  it('implements ADR-0016 Decision #1: unencoded Japanese IRIs and %XX/%xx forms resolve to the exact same resource across layers', () => {
    const parsedCatalog = parseCatalog(
      wrapCatalog(
        `<uri name="https://example.org/規約/共通.xsd" uri="project:/規約/catalog.xsd"/>`,
      ),
      'project:/catalog.xml',
    );

    const resolver = createResourceResolver({
      catalogs: [parsedCatalog],
      projectFiles: ['法令/スキーマ.xsd'],
      profileLayer: ['profile:/定義/基本.xsd'],
      attachedFiles: ['urn:example:添付:本体.dtd'],
    });

    // Project layer equivalence: unencoded vs uppercase %XX vs lowercase %xx
    const projectRaw = resolver.locate({
      uri: '法令/スキーマ.xsd',
      baseUri: 'project:/文書.xml',
      nature: 'xsd',
    });
    const projectUpperPct = resolver.locate({
      uri: '%E6%B3%95%E4%BB%A4/%E3%82%B9%E3%82%AD%E3%83%BC%E3%83%9E.xsd',
      baseUri: 'project:/文書.xml',
      nature: 'xsd',
    });
    const projectLowerPct = resolver.locate({
      uri: '%e6%b3%95%e4%bb%a4/%e3%82%b9%e3%82%ad%e3%83%bc%e3%83%9e.xsd',
      baseUri: 'project:/文書.xml',
      nature: 'xsd',
    });

    expect(projectRaw.ok && projectRaw.uri).toBe('project:/法令/スキーマ.xsd');
    expect(projectUpperPct.ok && projectUpperPct.uri).toBe('project:/法令/スキーマ.xsd');
    expect(projectLowerPct.ok && projectLowerPct.uri).toBe('project:/法令/スキーマ.xsd');

    // Catalog layer equivalence: unencoded vs lowercase %xx
    const catalogRaw = resolver.locate({
      uri: 'https://example.org/規約/共通.xsd',
      nature: 'xsd',
    });
    const catalogPct = resolver.locate({
      uri: 'https://example.org/%e8%a6%8f%e7%b4%84/%e5%85%b1%e9%80%9a.xsd',
      nature: 'xsd',
    });
    expect(catalogRaw.ok && catalogRaw.uri).toBe('project:/規約/catalog.xsd');
    expect(catalogPct.ok && catalogPct.uri).toBe('project:/規約/catalog.xsd');

    // Profile layer equivalence
    const profilePct = resolver.locate({
      uri: 'profile:/%E5%AE%9A%E7%BE%A9/%E5%9F%BA%E6%9C%AC.xsd',
      nature: 'xsd',
    });
    expect(profilePct.ok && profilePct.uri).toBe('profile:/定義/基本.xsd');

    // Attached layer equivalence
    const attachedPct = resolver.locate({
      systemId: 'urn:example:%e6%b7%bb%e4%bb%98:%e6%9c%ac%e4%bd%93.dtd',
      nature: 'dtd',
    });
    expect(attachedPct.ok && attachedPct.uri).toBe('urn:example:添付:本体.dtd');
  });

  it('implements ADR-0016 Decision #2: rejects relative paths from untitled:N as invalid while permitting absolute URIs, #fragments, and catalog matches', () => {
    const parsedCatalog = parseCatalog(
      wrapCatalog(
        `<public publicId="-//XMLens//DTD Legal//EN" uri="project:/dtd/legal.dtd"/>
         <system systemId="https://example.org/sys.dtd" uri="project:/dtd/sys.dtd"/>`,
        'prefer="public"',
      ),
      'project:/catalog.xml',
    );

    const resolver = createResourceResolver({
      catalogs: [parsedCatalog],
      projectFiles: ['schemas/legal.xsd'],
      profileLayer: ['https://example.org/profile.xsd'],
      attachedFiles: ['untitled:1'],
    });

    // Relative URI path from untitled:1 -> rejected as invalid with diagnostic
    const relUri = resolver.locate({
      uri: 'schemas/legal.xsd',
      baseUri: 'untitled:1',
      nature: 'xsd',
    });
    expect(relUri.ok).toBe(false);
    if (!relUri.ok) {
      expect(relUri.reason).toBe('invalid');
      expect(relUri.diagnostics).toHaveLength(1);
      expect(relUri.diagnostics[0]).toMatchObject({
        severity: 'error',
        code: 'RESOLVER_RELATIVE_FROM_UNTITLED',
        messageKey: RESOLVER_DIAGNOSTIC_KEYS.RELATIVE_FROM_UNTITLED,
        source: 'resolver',
      });
      expect(relUri.trace).toContainEqual(
        expect.objectContaining({
          layer: 'input',
          status: 'invalid',
          diagnosticCode: 'RESOLVER_RELATIVE_FROM_UNTITLED',
          messageKey: RESOLVER_DIAGNOSTIC_KEYS.RELATIVE_FROM_UNTITLED,
        }),
      );
    }

    // Relative systemId without publicId from untitled:1 -> invalid
    const relSystem = resolver.locate({
      systemId: 'local.dtd',
      baseUri: 'untitled:1',
      nature: 'dtd',
    });
    expect(relSystem.ok).toBe(false);
    if (!relSystem.ok) {
      expect(relSystem.reason).toBe('invalid');
    }

    // Absolute URI from untitled:1 -> permitted
    const absProfile = resolver.locate({
      uri: 'https://example.org/profile.xsd',
      baseUri: 'untitled:1',
      nature: 'xsd',
    });
    expect(absProfile.ok).toBe(true);
    if (absProfile.ok) {
      expect(absProfile.uri).toBe('https://example.org/profile.xsd');
      expect(absProfile.layer).toBe('profile');
    }

    // #fragment-only from untitled:1 -> permitted (never rejected as invalid)
    const fragOnly = resolver.locate({
      uri: '#article-5',
      baseUri: 'untitled:1',
      nature: 'xml',
    });
    expect(fragOnly.ok).toBe(true);
    if (fragOnly.ok) {
      expect(fragOnly.uri).toBe('untitled:1');
      expect(fragOnly.layer).toBe('attached');
    }

    // Catalog publicId match (even with relative systemId in DOCTYPE) -> permitted
    const catalogPublic = resolver.locate({
      publicId: '-//XMLens//DTD Legal//EN',
      systemId: 'legal.dtd',
      baseUri: 'untitled:1',
      nature: 'dtd',
    });
    expect(catalogPublic.ok).toBe(true);
    if (catalogPublic.ok) {
      expect(catalogPublic.uri).toBe('project:/dtd/legal.dtd');
      expect(catalogPublic.layer).toBe('catalog');
    }

    // Catalog absolute systemId match -> permitted
    const catalogSystem = resolver.locate({
      systemId: 'https://example.org/sys.dtd',
      baseUri: 'untitled:1',
      nature: 'dtd',
    });
    expect(catalogSystem.ok).toBe(true);
    if (catalogSystem.ok) {
      expect(catalogSystem.uri).toBe('project:/dtd/sys.dtd');
      expect(catalogSystem.layer).toBe('catalog');
    }
  });

  it('never fetches http(s) network URIs and emits attach/catalog workflow diagnostic on miss', () => {
    const resolver = createResourceResolver({
      projectFiles: ['main.xml'],
    });

    const outcome = resolver.locate({
      uri: 'https://schemas.example.org/external.xsd',
      baseUri: 'project:/main.xml',
      nature: 'xsd',
    });

    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toBe('not-found');
      expect(outcome.trace).toContainEqual({
        layer: 'network-policy',
        status: 'not-fetched',
        uri: 'https://schemas.example.org/external.xsd',
        scheme: 'https',
        diagnosticCode: 'RESOLVER_EXTERNAL_NETWORK_DISABLED',
        messageKey: RESOLVER_DIAGNOSTIC_KEYS.EXTERNAL_NETWORK_DISABLED,
      });
      expect(outcome.diagnostics).toEqual([
        {
          severity: 'warning',
          code: 'RESOLVER_EXTERNAL_NETWORK_DISABLED',
          messageKey: RESOLVER_DIAGNOSTIC_KEYS.EXTERNAL_NETWORK_DISABLED,
          params: {
            uri: 'https://schemas.example.org/external.xsd',
            scheme: 'https',
          },
          source: 'resolver',
        },
      ]);
    }
  });

  it('supports nextCatalog chains via catalogsByUri, ignores failed ParseCatalogResult, and handles invalid requests cleanly', () => {
    const broken = parseCatalog('<not-catalog/>', 'project:/broken.xml');
    expect(broken.ok).toBe(false);

    const rootCat = parseCatalog(
      wrapCatalog(`<nextCatalog catalog="sub/next.xml"/>`),
      'project:/catalog.xml',
    );
    const subCat = parseCatalog(
      wrapCatalog(`<uri name="urn:example:sub" uri="targets/sub.xsd"/>`),
      'project:/sub/next.xml',
    );
    expect(rootCat.ok && subCat.ok).toBe(true);
    if (!subCat.ok) {
      return;
    }

    const resolver = createResourceResolver({
      catalogs: [broken, rootCat],
      catalogsByUri: new Map([[subCat.catalog.catalogUri, subCat]]),
    });

    const resolved = resolver.locate({
      uri: 'urn:example:sub',
      nature: 'xsd',
    });
    expect(resolved.ok).toBe(true);
    if (resolved.ok) {
      expect(resolved.uri).toBe('project:/sub/targets/sub.xsd');
      expect(resolved.layer).toBe('catalog');
    }

    const emptyReq = resolver.locate({ nature: 'xml' });
    expect(emptyReq.ok).toBe(false);
    if (!emptyReq.ok) {
      expect(emptyReq.reason).toBe('invalid');
      expect(emptyReq.diagnostics[0]?.code).toBe('RESOLVER_EMPTY_REQUEST');
    }

    const badControl = resolver.locate({
      uri: 'schemas/a\u0000.xsd',
      nature: 'xsd',
    });
    expect(badControl.ok).toBe(false);
    if (!badControl.ok) {
      expect(badControl.reason).toBe('invalid');
      expect(badControl.diagnostics[0]?.code).toBe('RESOLVER_INVALID_URI');
    }
  });
});
