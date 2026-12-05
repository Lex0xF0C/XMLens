import { describe, expect, it } from 'vitest';
import {
  CATALOG_DIAGNOSTIC_KEYS,
  DEFAULT_MAX_CATALOG_DEPTH,
  normalizeCatalogUri,
  normalizePublicId,
  parseCatalog,
  resolveCatalogEntry,
  unwrapPublicIdUrn,
  XML_CATALOG_NAMESPACE,
  type Catalog,
} from './index';

/**
 * Clean-room OASIS XML Catalogs 1.1 conformance tests.
 * Specification sections verified against oasis-open.org documentation on 2026-12-05:
 * - §4.1 / §4.1.1 (`prefer` attribute & inheritance)
 * - §4.1.2 / §6.1 (`xml:base` inheritance & absolutization)
 * - §6.2 (Public Identifier Normalization)
 * - §6.3 (System Identifier and URI Normalization)
 * - §6.4 (URN "Unwrapping" / RFC 3151 `urn:publicid:`)
 * - §7.1.1 / §7.1.2 (External Identifier Resolution & precedence)
 * - §7.2.1 / §7.2.2 (URI Reference Resolution & precedence)
 */

function wrapCatalog(body: string, attrs = ''): string {
  const attrSuffix = attrs ? ` ${attrs}` : '';
  return `<catalog xmlns="${XML_CATALOG_NAMESPACE}"${attrSuffix}>${body}</catalog>`;
}

function mustParse(xml: string, catalogUri = 'https://example.org/project/catalog.xml'): Catalog {
  const parsed = parseCatalog(xml, catalogUri);
  if (!parsed.ok) {
    throw new Error(`Expected catalog to parse cleanly: ${JSON.stringify(parsed.diagnostics)}`);
  }
  return parsed.catalog;
}

describe('OASIS XML Catalogs 1.1 §6 normalization helpers', () => {
  it('§6.2 normalizes leading/trailing and internal XML whitespace in public identifiers', () => {
    expect(normalizePublicId('  -//Example//DTD\t Sample\r\n  XML  V1.0//EN\n  ')).toBe(
      '-//Example//DTD Sample XML V1.0//EN',
    );
  });

  it('§6.4 unwraps urn:publicid: URNs per RFC 3151 without double decoding', () => {
    // §6.4 example
    expect(unwrapPublicIdUrn('urn:publicid:-:OASIS:DTD+DocBook+XML+V4.1.2:EN')).toBe(
      '-//OASIS//DTD DocBook XML V4.1.2//EN',
    );
    // Single-pass escape handling (%2B -> literal +, %3A -> :, %2F -> /, %3B -> ;, %25 -> %)
    expect(unwrapPublicIdUrn('urn:publicid:%2B:Org%3AName:Doc%2FPart%3Bv1%27s%3Fq%231%25:EN')).toBe(
      "+//Org:Name//Doc/Part;v1's?q#1%//EN",
    );
    expect(unwrapPublicIdUrn('https://example.org/schema.xsd')).toBeNull();
  });

  it('§6.3 percent-encodes disallowed ASCII and non-ASCII chars as uppercase UTF-8 %HH and is idempotent', () => {
    const raw = 'https://example.org/法令/条文 1.xsd?q=a<b>c"d{e}|\\^`#[1]%20';
    const expected =
      'https://example.org/%E6%B3%95%E4%BB%A4/%E6%9D%A1%E6%96%87%201.xsd?q=a%3Cb%3Ec%22d%7Be%7D%7C%5C%5E%60#[1]%20';
    expect(normalizeCatalogUri(raw)).toBe(expected);
    expect(normalizeCatalogUri(expected)).toBe(expected);
  });
});

describe('parseCatalog — xml:base, prefer, deferred entries, and security guards', () => {
  it('§4.1.1 / §6.1 inherits xml:base and prefer across <catalog> and nested <group> elements', () => {
    const xml = wrapCatalog(
      `
      <public publicId="-//Ex//DTD Root//EN" uri="root.dtd"/>
      <group xml:base="schemas/" prefer="public">
        <public publicId="-//Ex//DTD GroupPublic//EN" uri="group.dtd"/>
        <system systemId="https://example.org/a.xsd" uri="a.xsd"/>
        <group xml:base="nested/" prefer="system">
          <public publicId="-//Ex//DTD NestedSystem//EN" uri="nested.dtd"/>
          <rewriteSystem systemIdStartString="https://remote.example/" rewritePrefix="mirror/"/>
          <uri name="urn:example:ns" uri="ns.xsd"/>
          <rewriteURI uriStartString="https://remote.example/ns/" rewritePrefix="ns-mirror/"/>
          <nextCatalog catalog="sub-catalog.xml"/>
        </group>
      </group>
      `,
      'xml:base="v1/"',
    );

    const parsed = parseCatalog(xml, 'https://example.org/project/catalog.xml');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    expect(parsed.catalog.prefer).toBe('system');
    expect(parsed.catalog.base).toBe('https://example.org/project/v1/');
    expect(parsed.catalog.entries).toHaveLength(8);

    const [pubRoot, pubGroup, sysGroup, pubNested, rewriteSys, uriEntry, rewriteUri, nextCat] = [
      parsed.catalog.entries[0],
      parsed.catalog.entries[1],
      parsed.catalog.entries[2],
      parsed.catalog.entries[3],
      parsed.catalog.entries[4],
      parsed.catalog.entries[5],
      parsed.catalog.entries[6],
      parsed.catalog.entries[7],
    ];

    expect(pubRoot).toMatchObject({
      kind: 'public',
      prefer: 'system',
      uri: 'https://example.org/project/v1/root.dtd',
    });
    expect(pubGroup).toMatchObject({
      kind: 'public',
      prefer: 'public',
      uri: 'https://example.org/project/v1/schemas/group.dtd',
    });
    expect(sysGroup).toMatchObject({
      kind: 'system',
      uri: 'https://example.org/project/v1/schemas/a.xsd',
    });
    expect(pubNested).toMatchObject({
      kind: 'public',
      prefer: 'system',
      uri: 'https://example.org/project/v1/schemas/nested/nested.dtd',
    });
    expect(rewriteSys).toMatchObject({
      kind: 'rewriteSystem',
      rewritePrefix: 'https://example.org/project/v1/schemas/nested/mirror/',
    });
    expect(uriEntry).toMatchObject({
      kind: 'uri',
      uri: 'https://example.org/project/v1/schemas/nested/ns.xsd',
    });
    expect(rewriteUri).toMatchObject({
      kind: 'rewriteURI',
      rewritePrefix: 'https://example.org/project/v1/schemas/nested/ns-mirror/',
    });
    expect(nextCat).toMatchObject({
      kind: 'nextCatalog',
      catalog: 'https://example.org/project/v1/schemas/nested/sub-catalog.xml',
    });
  });

  it('captures <nextCatalog> with inherited xml:base resolution', () => {
    const xml = wrapCatalog(
      `<group xml:base="sub/"><nextCatalog catalog="more/catalog.xml"/></group>`,
    );
    const catalog = mustParse(xml, 'https://example.org/root/catalog.xml');
    expect(catalog.entries[0]).toMatchObject({
      kind: 'nextCatalog',
      catalog: 'https://example.org/root/sub/more/catalog.xml',
    });
  });

  it('emits structured unsupported-entry diagnostics with line/column for delegate* and *Suffix elements', () => {
    const xml = `<catalog xmlns="${XML_CATALOG_NAMESPACE}">
  <delegatePublic publicIdStartString="-//OASIS//" catalog="oasis.xml"/>
  <delegateSystem systemIdStartString="https://example.org/" catalog="ex.xml"/>
  <delegateURI uriStartString="urn:ex:" catalog="uri.xml"/>
  <systemSuffix systemIdSuffix=".dtd" uri="fallback.dtd"/>
  <uriSuffix uriSuffix=".xsd" uri="fallback.xsd"/>
  <system systemId="https://example.org/doc.xsd" uri="local/doc.xsd"/>
</catalog>`;

    const parsed = parseCatalog(xml, 'https://example.org/catalog.xml');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    expect(parsed.catalog.hasUnsupportedEntries).toBe(true);
    expect(parsed.catalog.entries).toHaveLength(1);
    expect(parsed.diagnostics).toHaveLength(5);

    const elements = parsed.diagnostics.map((d) => d.params?.element);
    expect(elements).toEqual([
      'delegatePublic',
      'delegateSystem',
      'delegateURI',
      'systemSuffix',
      'uriSuffix',
    ]);

    for (const diag of parsed.diagnostics) {
      expect(diag.severity).toBe('warning');
      expect(diag.code).toBe('CATALOG_UNSUPPORTED_ENTRY');
      expect(diag.messageKey).toBe(CATALOG_DIAGNOSTIC_KEYS.UNSUPPORTED_ENTRY);
      expect(diag.source).toBe('resolver');
      expect(diag.range?.line).toBeGreaterThan(1);
      expect(diag.range?.column).toBeGreaterThan(0);
    }
  });

  it('AGENTS.md §4.2.5: never fetches external DTDs or expands internal entities in catalogs', () => {
    const xml = `<!DOCTYPE catalog PUBLIC "-//OASIS//DTD XML Catalogs V1.1//EN" "https://evil.invalid/catalog.dtd" [
  <!ENTITY ext SYSTEM "https://evil.invalid/secret.txt">
  <!ENTITY a "lol">
]>
<catalog xmlns="${XML_CATALOG_NAMESPACE}">
  <system systemId="https://example.org/a.xsd" uri="local/a.xsd"/>
</catalog>`;

    const parsed = parseCatalog(xml, 'https://example.org/catalog.xml');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }

    const codes = parsed.diagnostics.map((d) => d.code);
    expect(codes).toContain('CATALOG_DTD_ENTITY_EXPANSION_DISABLED');
    expect(codes).toContain('CATALOG_EXTERNAL_DTD_IGNORED');
    for (const diag of parsed.diagnostics) {
      expect(diag.source).toBe('resolver');
    }
  });

  it('returns structured error diagnostics without throwing on empty, malformed, wrong-root, or incomplete XML', () => {
    const emptyRes = parseCatalog('', 'untitled:1');
    expect(emptyRes.ok).toBe(false);
    if (!emptyRes.ok) {
      expect(emptyRes.diagnostics[0]?.code).toBe('CATALOG_EMPTY_DOCUMENT');
      expect(emptyRes.diagnostics[0]?.source).toBe('resolver');
    }

    const malformedRes = parseCatalog(
      '<catalog xmlns="' + XML_CATALOG_NAMESPACE + '"><system',
      'u:1',
    );
    expect(malformedRes.ok).toBe(false);
    if (!malformedRes.ok) {
      expect(malformedRes.diagnostics.some((d) => d.severity === 'error')).toBe(true);
    }

    const wrongRootRes = parseCatalog('<notCatalog/>', 'u:2');
    expect(wrongRootRes.ok).toBe(false);
    if (!wrongRootRes.ok) {
      expect(wrongRootRes.diagnostics[0]?.code).toBe('CATALOG_UNEXPECTED_ROOT');
    }

    const missingAttrRes = parseCatalog(
      wrapCatalog(`<system systemId="https://example.org/a.xsd"/>`),
      'u:3',
    );
    expect(missingAttrRes.ok).toBe(false);
    if (!missingAttrRes.ok) {
      expect(missingAttrRes.diagnostics[0]?.code).toBe('CATALOG_MISSING_ATTRIBUTE');
      expect(missingAttrRes.diagnostics[0]?.params?.attribute).toBe('uri');
    }
  });
});

describe('resolveCatalogEntry — OASIS XML Catalogs 1.1 §7.1 External Identifier Resolution', () => {
  it('§7.1.2: system entry takes precedence over rewriteSystem and over public even when prefer="public"', () => {
    const catalog = mustParse(
      wrapCatalog(
        `
        <public publicId="-//Ex//DTD Sample//EN" uri="from-public.dtd"/>
        <rewriteSystem systemIdStartString="https://example.org/" rewritePrefix="from-rewrite/"/>
        <system systemId="https://example.org/sample.dtd" uri="from-system.dtd"/>
        `,
        'prefer="public"',
      ),
    );

    const outcome = resolveCatalogEntry([catalog], {
      publicId: '-//Ex//DTD Sample//EN',
      systemId: 'https://example.org/sample.dtd',
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) {
      return;
    }
    expect(outcome.uri).toBe('https://example.org/project/from-system.dtd');
    expect(outcome.trace.some((step) => step.kind === 'matched-system')).toBe(true);
  });

  it('§7.1.2: longest matching rewriteSystem prefix wins regardless of document order, and beats public', () => {
    const catalog = mustParse(
      wrapCatalog(
        `
        <public publicId="-//Ex//DTD Sample//EN" uri="from-public.dtd"/>
        <rewriteSystem systemIdStartString="https://example.org/" rewritePrefix="broad/"/>
        <rewriteSystem systemIdStartString="https://example.org/schemas/v2/" rewritePrefix="v2/"/>
        <rewriteSystem systemIdStartString="https://example.org/schemas/" rewritePrefix="v1/"/>
        `,
        'prefer="public"',
      ),
    );

    const outcome = resolveCatalogEntry([catalog], {
      publicId: '-//Ex//DTD Sample//EN',
      systemId: 'https://example.org/schemas/v2/akn.xsd',
    });

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) {
      return;
    }
    expect(outcome.uri).toBe('https://example.org/project/v2/akn.xsd');
    expect(outcome.trace.some((step) => step.kind === 'matched-rewrite-system')).toBe(true);
  });

  it('§7.1.2 / §4.1.1: prefer="system" ignores public entries when systemId is supplied; prefer="public" uses them', () => {
    const catalog = mustParse(
      wrapCatalog(
        `
        <group prefer="system">
          <public publicId="-//Ex//DTD SysPref//EN" uri="sys-pref-ignored.dtd"/>
        </group>
        <group prefer="public">
          <public publicId="-//Ex//DTD PubPref//EN" uri="pub-pref-used.dtd"/>
        </group>
        `,
      ),
    );

    const sysPrefIgnored = resolveCatalogEntry([catalog], {
      publicId: '-//Ex//DTD SysPref//EN',
      systemId: 'https://example.org/unmatched.dtd',
    });
    expect(sysPrefIgnored.ok).toBe(false);
    expect(sysPrefIgnored.trace.some((step) => step.kind === 'skipped-public-prefer-system')).toBe(
      true,
    );

    // Without a systemId, even a prefer="system" public entry matches (§7.1.2 step 5).
    const pubOnlyMatch = resolveCatalogEntry([catalog], {
      publicId: '-//Ex//DTD   SysPref//EN',
    });
    expect(pubOnlyMatch.ok).toBe(true);
    if (pubOnlyMatch.ok) {
      expect(pubOnlyMatch.uri).toBe('https://example.org/project/sys-pref-ignored.dtd');
    }

    const pubPrefUsed = resolveCatalogEntry([catalog], {
      publicId: '-//Ex//DTD PubPref//EN',
      systemId: 'https://example.org/unmatched.dtd',
    });
    expect(pubPrefUsed.ok).toBe(true);
    if (pubPrefUsed.ok) {
      expect(pubPrefUsed.uri).toBe('https://example.org/project/pub-pref-used.dtd');
    }
  });

  it('§7.1.1 / §6.4: unwraps urn:publicid: system identifiers and recovers from publicId mismatch', () => {
    const catalog = mustParse(
      wrapCatalog(
        `
        <public publicId="-//OASIS//DTD DocBook XML V4.1.2//EN" uri="docbook.dtd"/>
        <public publicId="-//Other//DTD Alt//EN" uri="alt.dtd"/>
        `,
        'prefer="system"',
      ),
    );

    // Case 1: systemId is urn:publicid: and no publicId given -> unwrapped & matched without systemId
    const unwrappedOnly = resolveCatalogEntry([catalog], {
      systemId: 'urn:publicid:-:OASIS:DTD+DocBook+XML+V4.1.2:EN',
    });
    expect(unwrappedOnly.ok).toBe(true);
    if (unwrappedOnly.ok) {
      expect(unwrappedOnly.uri).toBe('https://example.org/project/docbook.dtd');
    }

    // Case 2: conflicting publicId + urn:publicid: systemId -> conflict trace & recovers using original publicId
    const conflict = resolveCatalogEntry([catalog], {
      publicId: '-//Other//DTD Alt//EN',
      systemId: 'urn:publicid:-:OASIS:DTD+DocBook+XML+V4.1.2:EN',
    });
    expect(conflict.ok).toBe(true);
    if (conflict.ok) {
      expect(conflict.uri).toBe('https://example.org/project/alt.dtd');
      expect(conflict.trace.some((step) => step.kind === 'urn-publicid-conflict')).toBe(true);
    }
  });
});

describe('resolveCatalogEntry — OASIS XML Catalogs 1.1 §7.2 URI Resolution', () => {
  it('§7.2.2: exact <uri> match wins in document order and takes precedence over <rewriteURI>', () => {
    const catalog = mustParse(
      wrapCatalog(`
        <rewriteURI uriStartString="urn:legal:" rewritePrefix="rewritten/"/>
        <uri name="urn:legal:akn:3.0" uri="first-akn.xsd"/>
        <uri name="urn:legal:akn:3.0" uri="second-akn.xsd"/>
      `),
    );

    const exact = resolveCatalogEntry([catalog], { uri: 'urn:legal:akn:3.0' });
    expect(exact.ok).toBe(true);
    if (exact.ok) {
      expect(exact.uri).toBe('https://example.org/project/first-akn.xsd');
    }
  });

  it('§7.2.2: longest normalized <rewriteURI> prefix wins', () => {
    const catalog = mustParse(
      wrapCatalog(`
        <rewriteURI uriStartString="https://docs.oasis-open.org/legaldocml/" rewritePrefix="legal-root/"/>
        <rewriteURI uriStartString="https://docs.oasis-open.org/legaldocml/ns/akn/3.0/" rewritePrefix="akn3/"/>
      `),
    );

    const outcome = resolveCatalogEntry([catalog], {
      uri: 'https://docs.oasis-open.org/legaldocml/ns/akn/3.0/akomantoso30.xsd',
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.uri).toBe('https://example.org/project/akn3/akomantoso30.xsd');
    }
  });

  it('§7.2.1: urn:publicid: URI references unwrap and resolve via §7.1 external identifier lookup', () => {
    const catalog = mustParse(
      wrapCatalog(`<public publicId="-//OASIS//DTD DocBook XML V4.1.2//EN" uri="docbook.dtd"/>`),
    );

    const outcome = resolveCatalogEntry([catalog], {
      uri: 'urn:publicid:-:OASIS:DTD+DocBook+XML+V4.1.2:EN',
    });
    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.uri).toBe('https://example.org/project/docbook.dtd');
    }
  });
});

describe('resolveCatalogEntry — nextCatalog order, cycles, depth limits, and CJK IRIs', () => {
  it('§7.1.2 / §7.2.2: inserts <nextCatalog> entries immediately after current catalog before later root catalogs', () => {
    const root = mustParse(
      wrapCatalog(`
        <nextCatalog catalog="sub1.xml"/>
        <nextCatalog catalog="sub2.xml"/>
      `),
      'https://example.org/cat/root.xml',
    );
    const sub1 = mustParse(
      wrapCatalog(`<uri name="urn:test:target" uri="from-sub1.xsd"/>`),
      'https://example.org/cat/sub1.xml',
    );
    const sub2 = mustParse(
      wrapCatalog(`<uri name="urn:test:target" uri="from-sub2.xsd"/>`),
      'https://example.org/cat/sub2.xml',
    );
    const laterRoot = mustParse(
      wrapCatalog(`<uri name="urn:test:target" uri="from-later-root.xsd"/>`),
      'https://example.org/cat/later.xml',
    );

    const outcome = resolveCatalogEntry(
      [root, laterRoot],
      { uri: 'urn:test:target' },
      {
        catalogsByUri: new Map([
          [sub1.catalogUri, sub1],
          [sub2.catalogUri, sub2],
        ]),
      },
    );

    expect(outcome.ok).toBe(true);
    if (outcome.ok) {
      expect(outcome.uri).toBe('https://example.org/cat/from-sub1.xsd');
    }
  });

  it('detects cyclic <nextCatalog> chains without infinite looping', () => {
    const catA = mustParse(
      wrapCatalog(`<nextCatalog catalog="b.xml"/>`),
      'https://example.org/cat/a.xml',
    );
    const catB = mustParse(
      wrapCatalog(`<nextCatalog catalog="a.xml"/>`),
      'https://example.org/cat/b.xml',
    );

    const outcome = resolveCatalogEntry(
      [catA],
      { uri: 'urn:missing' },
      {
        catalogsByUri: new Map([[catB.catalogUri, catB]]),
      },
    );

    expect(outcome.ok).toBe(false);
    expect(
      outcome.trace.some((step) => step.kind === 'next-catalog-skipped' && step.reason === 'cycle'),
    ).toBe(true);
  });

  it('enforces maxDepth limit on <nextCatalog> chains', () => {
    const chain: Catalog[] = [];
    const total = DEFAULT_MAX_CATALOG_DEPTH + 3;
    for (let i = 0; i < total; i += 1) {
      const next =
        i + 1 < total
          ? `<nextCatalog catalog="c${i + 1}.xml"/>`
          : '<uri name="urn:deep" uri="deep.xsd"/>';
      chain.push(mustParse(wrapCatalog(next), `https://example.org/c${i}.xml`));
    }

    const byUri = new Map(chain.map((c) => [c.catalogUri, c]));
    const first = chain[0];
    if (!first) {
      throw new Error('Expected chain[0]');
    }

    const capped = resolveCatalogEntry([first], { uri: 'urn:deep' }, { catalogsByUri: byUri });
    expect(capped.ok).toBe(false);
    expect(
      capped.trace.some(
        (step) => step.kind === 'next-catalog-skipped' && step.reason === 'max-depth',
      ),
    ).toBe(true);

    const customAllowed = resolveCatalogEntry(
      [first],
      { uri: 'urn:deep' },
      {
        catalogsByUri: byUri,
        maxDepth: total,
      },
    );
    expect(customAllowed.ok).toBe(true);
  });

  it('§6.2 / §6.3 matches Japanese/CJK publicId, systemId, and URI references identically across raw and %XX forms', () => {
    const catalog = mustParse(
      wrapCatalog(`
        <public publicId="-//法令//DTD  日本法令 V1.0//JA" uri="法令/基準.dtd"/>
        <system systemId="https://example.org/スキーマ/定義.xsd" uri="ローカル/定義.xsd"/>
        <uri name="https://example.org/名前空間/規則" uri="ローカル/規則.xsd"/>
      `),
      'https://example.org/catalogs/root.xml',
    );

    const pubMatch = resolveCatalogEntry([catalog], {
      publicId: '  -//法令//DTD\n日本法令   V1.0//JA ',
    });
    expect(pubMatch.ok).toBe(true);
    if (pubMatch.ok) {
      expect(pubMatch.uri).toBe('https://example.org/catalogs/法令/基準.dtd');
    }

    // Percent-encoded UTF-8 query matches unencoded Japanese catalog systemId via §6.3 normalization
    const sysMatch = resolveCatalogEntry([catalog], {
      systemId: 'https://example.org/%E3%82%B9%E3%82%AD%E3%83%BC%E3%83%9E/%E5%AE%9A%E7%BE%A9.xsd',
    });
    expect(sysMatch.ok).toBe(true);
    if (sysMatch.ok) {
      expect(sysMatch.uri).toBe('https://example.org/catalogs/ローカル/定義.xsd');
    }

    const uriMatch = resolveCatalogEntry([catalog], {
      uri: 'https://example.org/名前空間/規則',
    });
    expect(uriMatch.ok).toBe(true);
    if (uriMatch.ok) {
      expect(uriMatch.uri).toBe('https://example.org/catalogs/ローカル/規則.xsd');
    }
  });

  it('enforces maxVisits limit, handles empty catalogs/queries, and selects first matching entry in document order', () => {
    const emptyCatalog = mustParse(wrapCatalog(''));
    expect(resolveCatalogEntry([emptyCatalog], { uri: 'urn:missing' })).toMatchObject({
      ok: false,
      reason: 'not-found',
    });

    expect(resolveCatalogEntry([emptyCatalog], {})).toEqual({
      ok: false,
      reason: 'not-found',
      trace: [{ kind: 'aborted', reason: 'empty-query' }],
    });

    const dupCatalog = mustParse(
      wrapCatalog(`
        <system systemId="https://example.org/a.xsd" uri="first.xsd"/>
        <system systemId="https://example.org/a.xsd" uri="second.xsd"/>
      `),
    );
    const dupMatch = resolveCatalogEntry([dupCatalog], { systemId: 'https://example.org/a.xsd' });
    expect(dupMatch.ok).toBe(true);
    if (dupMatch.ok) {
      expect(dupMatch.uri).toBe('https://example.org/project/first.xsd');
    }

    const c1 = mustParse(
      wrapCatalog('<nextCatalog catalog="c2.xml"/>'),
      'https://example.org/c1.xml',
    );
    const c2 = mustParse(
      wrapCatalog('<uri name="urn:x" uri="x.xsd"/>'),
      'https://example.org/c2.xml',
    );
    const cappedVisits = resolveCatalogEntry(
      [c1],
      { uri: 'urn:x' },
      {
        catalogsByUri: new Map([[c2.catalogUri, c2]]),
        maxVisits: 1,
      },
    );
    expect(cappedVisits.ok).toBe(false);
    expect(
      cappedVisits.trace.some((step) => step.kind === 'aborted' && step.reason === 'max-visits'),
    ).toBe(true);
  });
});
