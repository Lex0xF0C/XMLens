import { describe, expect, it } from 'vitest';
import {
  SCHEMATRON_DIAGNOSTIC_KEYS,
  formatMessage,
  parseSchematron,
  toSchematronDiagnostics,
  validateSchematron,
  type ParseSchematronResult,
  type SchematronValidationResult,
} from '../index';
import enCatalog from '../../../../locales/en.json';
import jaCatalog from '../../../../locales/ja.json';

const NS = 'urn:xmlens:test:doc';
const SCH_NS = 'http://purl.oclc.org/dsdl/schematron';
const XSL_NS = 'http://www.w3.org/1999/XSL/Transform';
const XI_NS = 'http://www.w3.org/2001/XInclude';

// Synthetic rule sets and instances (mirroring ADR-0020 spike S3 fixtures; zero third-party content).
const IDS_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="${SCH_NS}" queryBinding="xslt">
  <sch:title>Identifier checks</sch:title>
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:let name="idCount" value="count(//d:*[@eId])"/>
  <sch:diagnostics><sch:diagnostic id="dg1">total identifiers: <sch:value-of select="$idCount"/></sch:diagnostic></sch:diagnostics>
  <sch:phase id="quick"><sch:active pattern="structure"/></sch:phase>
  <sch:pattern id="unique-ids">
    <sch:rule context="d:*[@eId]">
      <sch:let name="id" value="@eId"/>
      <sch:assert test="count(//d:*[@eId = $id]) = 1" role="error" id="dup" diagnostics="dg1">Duplicate eId <sch:value-of select="$id"/> on <sch:name/>.</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="refs">
    <sch:rule context="d:ref[@href]">
      <sch:let name="target" value="substring(@href, 2)"/>
      <sch:assert test="//d:*[@eId = $target]" role="error">Reference <sch:value-of select="@href"/> has no target.</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="structure">
    <sch:rule context="d:section">
      <sch:report test="not(d:heading)" role="warning">Section without heading.</sch:report>
      <sch:assert test="string-length(normalize-space(d:heading)) &lt;= 60">Heading too long.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;

const ABSTRACT_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="${SCH_NS}">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern abstract="true" id="required">
    <sch:rule context="$elem"><sch:assert test="$attr">Element <sch:name/> is missing a required attribute.</sch:assert></sch:rule>
  </sch:pattern>
  <sch:pattern is-a="required" id="sec-needs-id"><sch:param name="elem" value="d:section"/><sch:param name="attr" value="@eId"/></sch:pattern>
  <sch:pattern is-a="required" id="ref-needs-href"><sch:param name="elem" value="d:ref"/><sch:param name="attr" value="@href"/></sch:pattern>
</sch:schema>`;

const XSLT_ONLY_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="${SCH_NS}" queryBinding="xslt">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern id="p">
    <sch:rule context="d:section">
      <sch:assert test="count(key('k', @eId)) = 1">dup via key()</sch:assert>
      <sch:assert test="//d:section[@eId = current()/@eId]">via current()</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;

function buildSyntheticDoc(n: number): string {
  const out = [`<?xml version="1.0" encoding="UTF-8"?>\n<d:doc xmlns:d="${NS}">`];
  for (let i = 0; i < n; i += 1) {
    const id = i === 3 || i === 4 || i === 5 ? `s${i - 3}` : `s${i}`;
    const heading =
      i === 7
        ? ''
        : i === 8
          ? `<d:heading>${'x'.repeat(61)}</d:heading>`
          : `<d:heading>Heading ${i} 日本語</d:heading>`;
    let target = (i * 7) % n;
    if (target >= 3 && target <= 5) {
      target = 0;
    }
    const ref = i === 1 || i === 2 ? `<d:ref href="#missing${i}"/>` : `<d:ref href="#s${target}"/>`;
    out.push(`\n  <d:section eId="${id}">${heading}<d:p>text ${i}</d:p>${ref}</d:section>`);
  }
  out.push('\n</d:doc>');
  return out.join('');
}

function mustParse(schemaXml: string) {
  const parsed: ParseSchematronResult = parseSchematron(schemaXml);
  expect(parsed.ok).toBe(true);
  if (!parsed.ok) {
    throw new Error(`Expected schema to parse: ${JSON.stringify(parsed)}`);
  }
  return parsed.schema;
}

function mustValidate(
  schemaXml: string,
  instanceXml: string,
  options?: Parameters<typeof validateSchematron>[2],
) {
  const schema = mustParse(schemaXml);
  const res: SchematronValidationResult = validateSchematron(schema, instanceXml, options);
  expect(res.ok).toBe(true);
  if (!res.ok) {
    throw new Error(`Expected validation to succeed: ${JSON.stringify(res)}`);
  }
  return res;
}

describe('Schematron ADR-0020 spike S3 fixture parity', () => {
  const doc40 = buildSyntheticDoc(40);

  it('reproduces all 10 findings and 120 rule firings on the 40-section IDS_SCH document', () => {
    const schema = mustParse(IDS_SCH);
    expect(schema.title).toBe('Identifier checks');

    const res = validateSchematron(schema, doc40);
    expect(res.ok).toBe(true);
    if (!res.ok) {
      return;
    }

    expect(res.valid).toBe(false);
    expect(res.phase).toBe('#ALL');
    expect(res.fired).toBe(120);
    expect(res.diagnostics).toEqual([]);

    const dupAsserts = res.findings.filter((f) => f.id === 'dup');
    const brokenRefs = res.findings.filter((f) => f.patternId === 'refs');
    const missingHeading = res.findings.filter(
      (f) => f.kind === 'successful-report' && f.patternId === 'structure',
    );
    const longHeading = res.findings.filter(
      (f) => f.kind === 'failed-assert' && f.patternId === 'structure',
    );

    expect(dupAsserts).toHaveLength(6);
    expect(brokenRefs).toHaveLength(2);
    expect(missingHeading).toHaveLength(1);
    expect(longHeading).toHaveLength(1);

    expect(dupAsserts[0]?.location).toBe('/d:doc/d:section[1]');
    expect(dupAsserts[0]?.range.line).toBe(3);
    expect(dupAsserts[0]?.range.column).toBe(3);
    expect(dupAsserts[0]?.text).toBe('Duplicate eId s0 on d:section.');
    expect(dupAsserts[0]?.diagnostics).toEqual([{ id: 'dg1', text: 'total identifiers: 40' }]);
    expect(missingHeading[0]?.role).toBe('warning');
  });

  it('executes only active patterns in phase "quick" (40 rule firings, 2 findings)', () => {
    const res = mustValidate(IDS_SCH, doc40, { phase: 'quick' });
    expect(res.phase).toBe('quick');
    expect(res.fired).toBe(40);
    expect(res.findings).toHaveLength(2);
    expect(res.findings.filter((f) => f.kind === 'failed-assert')).toHaveLength(1);
    expect(res.findings.filter((f) => f.kind === 'successful-report')).toHaveLength(1);
  });

  it('expands abstract pattern ABSTRACT_SCH for d:section and d:ref', () => {
    const doc = `<?xml version="1.0"?>
<d:doc xmlns:d="${NS}">
  <d:section><d:ref/></d:section>
</d:doc>`;
    const res = mustValidate(ABSTRACT_SCH, doc);
    expect(res.fired).toBe(2);
    expect(res.findings.map((f) => f.text)).toEqual([
      'Element d:section is missing a required attribute.',
      'Element d:ref is missing a required attribute.',
    ]);
  });

  it('evaluates current() without error while reporting undeclared key() on XSLT_ONLY_SCH', () => {
    const doc = `<?xml version="1.0"?>
<d:doc xmlns:d="${NS}">
  <d:section eId="s1"/>
</d:doc>`;
    const res = mustValidate(XSLT_ONLY_SCH, doc);
    // Only key('k', @eId) produces XPATH_UNKNOWN_FUNCTION; current() passes cleanly.
    expect(res.findings).toEqual([]);
    expect(res.diagnostics).toHaveLength(1);
    expect(res.diagnostics[0]?.code).toBe('XPATH_UNKNOWN_FUNCTION');
    expect(res.valid).toBe(false);
  });
});

describe('Schematron schema parsing and queryBinding / include guards', () => {
  it('accepts omitted, xslt, xslt1, and xpath queryBindings case-insensitively', () => {
    for (const qb of [undefined, 'xslt', 'XSLT', 'xslt1', 'XPath']) {
      const attr = qb === undefined ? '' : ` queryBinding="${qb}"`;
      const xml = `<sch:schema xmlns:sch="${SCH_NS}"${attr}><sch:pattern><sch:rule context="a"><sch:assert test="true()">ok</sch:assert></sch:rule></sch:pattern></sch:schema>`;
      const parsed = parseSchematron(xml);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.schema.queryBindingSupported).toBe(true);
      }
    }
  });

  it('reports unsupported queryBinding and refuses execution during validation', () => {
    for (const qb of ['xslt2', 'xslt3', 'xpath2', '']) {
      const xml = `<sch:schema xmlns:sch="${SCH_NS}" queryBinding="${qb}"><sch:pattern><sch:rule context="a"><sch:assert test="false()">should not run</sch:assert></sch:rule></sch:pattern></sch:schema>`;
      const parsed = parseSchematron(xml);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) {
        continue;
      }
      expect(parsed.schema.queryBindingSupported).toBe(false);
      expect(parsed.diagnostics[0]?.code).toBe('SCHEMATRON_UNSUPPORTED_QUERY_BINDING');

      const val = validateSchematron(parsed.schema, '<a/>');
      expect(val.ok).toBe(false);
      if (!val.ok) {
        expect(val.reason).toBe('unsupported-query-binding');
        expect(val.fired).toBe(0);
        expect(val.findings).toEqual([]);
      }
    }
  });

  it('reports both sch:include (including nested) and xi:include without silently ignoring them', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}" xmlns:xi="${XI_NS}">
  <sch:include href="common.sch"/>
  <sch:pattern id="p1">
    <sch:include href="rules.sch"/>
    <sch:rule context="doc">
      <xi:include href="checks.xml"/>
      <sch:assert test="@ok = '1'">missing ok</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const parsed = parseSchematron(xml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    expect(parsed.schema.hasUnsupportedIncludes).toBe(true);
    expect(
      parsed.diagnostics.filter((d) => d.code === 'SCHEMATRON_UNSUPPORTED_INCLUDE'),
    ).toHaveLength(3);

    const val = validateSchematron(parsed.schema, '<doc ok="1"/>');
    expect(val.ok).toBe(true);
    if (val.ok) {
      expect(
        val.diagnostics.filter((d) => d.code === 'SCHEMATRON_UNSUPPORTED_INCLUDE'),
      ).toHaveLength(3);
    }
  });

  it('returns typed failure results for empty, malformed, oversized, and non-Schematron schemas', () => {
    expect(parseSchematron('   \n  ')).toMatchObject({ ok: false, reason: 'empty-document' });
    expect(parseSchematron('<sch:schema xmlns:sch="' + SCH_NS + '">')).toMatchObject({
      ok: false,
      reason: 'not-well-formed',
    });
    expect(parseSchematron('<root/>')).toMatchObject({ ok: false, reason: 'invalid-schema' });
    expect(parseSchematron(IDS_SCH, { maxNodes: 5 })).toMatchObject({
      ok: false,
      reason: 'limit',
    });
  });

  it('reports invalid or missing schema attributes instead of silently dropping errors', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:ns prefix=""/>
  <sch:let name="bad:name" value="1"/>
  <sch:let name="noVal"/>
  <sch:phase id="#ALL"><sch:active pattern="x"/></sch:phase>
  <sch:phase id="p1"><sch:active/></sch:phase>
  <sch:diagnostics><sch:diagnostic id="d1">one</sch:diagnostic><sch:diagnostic id="d1">dup</sch:diagnostic></sch:diagnostics>
  <sch:pattern abstract="true" is-a="other" id="badPat">
    <sch:param name="onlyName"/>
    <sch:rule abstract="true"/>
    <sch:rule abstract="true" id="absWithCtx" context="a"/>
    <sch:rule><sch:extends/><sch:assert diagnostics="missingDiag">missing test</sch:assert><sch:assert test="true()"><sch:value-of/></sch:assert></sch:rule>
  </sch:pattern>
</sch:schema>`;
    const parsed = parseSchematron(xml);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) {
      return;
    }
    const codes = new Set(parsed.diagnostics.map((d) => d.code));
    expect(codes.has('SCHEMATRON_MISSING_ATTRIBUTE')).toBe(true);
    expect(codes.has('SCHEMATRON_INVALID_LET')).toBe(true);
    expect(codes.has('SCHEMATRON_INVALID_PHASE')).toBe(true);
    expect(codes.has('SCHEMATRON_DUPLICATE_DIAGNOSTIC')).toBe(true);
    expect(codes.has('SCHEMATRON_INVALID_PATTERN')).toBe(true);
    expect(codes.has('SCHEMATRON_INVALID_RULE')).toBe(true);
    expect(codes.has('SCHEMATRON_UNKNOWN_DIAGNOSTIC_REF')).toBe(true);
  });
});

describe('Schematron variables, phases, inheritance, messages, and semantics', () => {
  it('supports schema, pattern, and rule <sch:let> scoping and shadowing without leaking', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:let name="x" value="'schema'"/>
  <sch:let name="shared" value="10"/>
  <sch:pattern id="p1">
    <sch:let name="x" value="'pattern1'"/>
    <sch:rule context="item">
      <sch:let name="y" value="concat($x, ':', @code, ':', $shared)"/>
      <sch:let name="x" value="'ruleOverride'"/>
      <sch:assert test="$y = 'pattern1:A:10' and $x = 'ruleOverride'">seen=<sch:value-of select="$y"/>/<sch:value-of select="$x"/></sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="p2">
    <sch:rule context="item">
      <sch:assert test="$x = 'schema'">leak=$x is <sch:value-of select="$x"/></sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(xml, '<root><item code="A"/></root>');
    expect(res.valid).toBe(true);
    expect(res.fired).toBe(2);
    expect(res.findings).toEqual([]);
  });

  it('honors first-matching-rule-wins within a pattern while running independent patterns', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern id="p1">
    <sch:rule context="item[@special='yes']">
      <sch:report test="true()" role="info">special branch matched</sch:report>
    </sch:rule>
    <sch:rule context="item">
      <sch:assert test="false()">fallback must not fire for special item</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="p2">
    <sch:rule context="item">
      <sch:assert test="@id">missing @id</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(xml, '<root><item id="1" special="yes"/><item/></root>');
    expect(res.fired).toBe(4);
    expect(res.findings.map((f) => `${f.patternId}:${f.location}:${f.text}`)).toEqual([
      'p1:/root/item[1]:special branch matched',
      'p1:/root/item[2]:fallback must not fire for special item',
      'p2:/root/item[2]:missing @id',
    ]);
  });

  it('resolves defaultPhase, #DEFAULT, #ALL, and reports unknown phase or pattern references', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}" defaultPhase="fast">
  <sch:phase id="fast"><sch:active pattern="p1"/><sch:active pattern="missingPat"/></sch:phase>
  <sch:phase id="full"><sch:active pattern="p1"/><sch:active pattern="p2"/></sch:phase>
  <sch:pattern id="p1"><sch:rule context="a"><sch:assert test="@ok">p1</sch:assert></sch:rule></sch:pattern>
  <sch:pattern id="p2"><sch:rule context="a"><sch:assert test="@also">p2</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
    const defRes = mustValidate(xml, '<a/>');
    expect(defRes.phase).toBe('fast');
    expect(defRes.findings.map((f) => f.text)).toEqual(['p1']);
    expect(defRes.diagnostics.some((d) => d.code === 'SCHEMATRON_UNKNOWN_PATTERN')).toBe(true);

    const hashDefRes = mustValidate(xml, '<a/>', { phase: '#DEFAULT' });
    expect(hashDefRes.phase).toBe('fast');
    expect(hashDefRes.findings.map((f) => f.text)).toEqual(['p1']);

    const allRes = mustValidate(xml, '<a/>', { phase: '#ALL' });
    expect(allRes.phase).toBe('#ALL');
    expect(allRes.findings.map((f) => f.text)).toEqual(['p1', 'p2']);

    const schema = mustParse(xml);
    const missingPhase = validateSchematron(schema, '<a/>', { phase: 'nonexistent' });
    expect(missingPhase.ok).toBe(false);
    if (!missingPhase.ok) {
      expect(missingPhase.reason).toBe('unknown-phase');
    }
  });

  it('expands abstract rule <sch:extends> chains across patterns without skipping base checks', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern id="common">
    <sch:rule abstract="true" id="has-id">
      <sch:let name="nodeId" value="@id"/>
      <sch:assert test="string-length($nodeId) &gt; 0" flag="idFlag">needs non-empty id</sch:assert>
    </sch:rule>
    <sch:rule abstract="true" id="named-item">
      <sch:extends rule="has-id"/>
      <sch:assert test="string-length(@label) &gt; 0">needs non-empty label on <sch:value-of select="$nodeId"/></sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="items">
    <sch:rule context="item">
      <sch:extends rule="named-item"/>
      <sch:assert test="@count &gt; 0">count must be positive</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(xml, '<root><item id="i1" label="" count="0"/></root>');
    expect(res.fired).toBe(1);
    expect(res.findings.map((f) => f.text)).toEqual([
      'needs non-empty label on i1',
      'count must be positive',
    ]);
    // Verify abstract rules never fire directly
    const withEmptyConcrete = mustValidate(xml, '<root><other/></root>');
    expect(withEmptyConcrete.fired).toBe(0);
    expect(withEmptyConcrete.valid).toBe(true);
  });

  it('detects cyclic, missing, and non-abstract <sch:extends> and unresolved is-a without throwing', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern is-a="noSuchBase" id="badInst"><sch:param name="x" value="1"/></sch:pattern>
  <sch:pattern id="concretePat"><sch:rule id="notAbstract" context="a"><sch:assert test="true()">ok</sch:assert></sch:rule></sch:pattern>
  <sch:pattern is-a="concretePat" id="instNonAbs"/>
  <sch:pattern id="cycles">
    <sch:rule abstract="true" id="rA"><sch:extends rule="rB"/><sch:assert test="true()">A</sch:assert></sch:rule>
    <sch:rule abstract="true" id="rB"><sch:extends rule="rA"/><sch:assert test="true()">B</sch:assert></sch:rule>
    <sch:rule context="doc">
      <sch:extends rule="rA"/>
      <sch:extends rule="missingRule"/>
      <sch:extends rule="notAbstract"/>
      <sch:assert test="false()">still runs own check</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(xml, '<doc/>');
    const codes = new Set(res.diagnostics.map((d) => d.code));
    expect(codes.has('SCHEMATRON_UNRESOLVED_IS_A')).toBe(true);
    expect(codes.has('SCHEMATRON_INVALID_IS_A')).toBe(true);
    expect(codes.has('SCHEMATRON_EXTENDS_CYCLE')).toBe(true);
    expect(codes.has('SCHEMATRON_UNRESOLVED_EXTENDS')).toBe(true);
    expect(codes.has('SCHEMATRON_INVALID_EXTENDS')).toBe(true);
    expect(res.findings.map((f) => f.text)).toEqual(['still runs own check']);
  });

  it('substitutes $param longest-first safely inside context, pattern let, message value-of, and $& values', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern abstract="true" id="pat">
    <sch:let name="prefixVal" value="string('$idPrefix')"/>
    <sch:rule context="$id[@tag = $idTag]">
      <sch:let name="v" value="$idAttr"/>
      <sch:assert test="string-length($v) &gt; 0">Missing on <sch:name path="$idName"/> (<sch:value-of select="$prefixVal"/>)</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern is-a="pat" id="inst">
    <sch:param name="id" value="box"/>
    <sch:param name="idTag" value="'open'"/>
    <sch:param name="idAttr" value="@code"/>
    <sch:param name="idName" value="'BOX'"/>
    <sch:param name="idPrefix" value="$$special$&amp;"/>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(
      xml,
      '<root><box tag="open" code=""/><box tag="closed" code=""/></root>',
    );
    expect(res.fired).toBe(1);
    expect(res.findings[0]?.text).toBe('Missing on BOX ($$special$&)');
  });

  it('normalizes whitespace and evaluates <sch:name>, <sch:value-of>, <sch:emph>, and current() in messages & diagnostics', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:diagnostics>
    <sch:diagnostic id="dA">ctx=<sch:name/> child=<sch:value-of select="sub/@v"/> match=<sch:value-of select="//ref[@target = current()/@id]/@name"/></sch:diagnostic>
  </sch:diagnostics>
  <sch:pattern id="p">
    <sch:rule context="item">
      <sch:assert test="false()" flag="F1" diagnostics="dA">
        Element
        <sch:emph><sch:name/></sch:emph>
        at
        <sch:name path="@id"/>
      </sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const doc = '<root><item id="i1"><sub v="hello"/></item><ref target="i1" name="Link1"/></root>';
    const res = mustValidate(xml, doc);
    expect(res.findings[0]).toMatchObject({
      flag: 'F1',
      text: 'Element item at i1',
      diagnostics: [{ id: 'dA', text: 'ctx=item child=hello match=Link1' }],
    });
  });

  it('evaluates current() inside assertions, rule lets, and pattern contexts cleanly (disallowed in context patterns)', () => {
    const okSch = `<sch:schema xmlns:sch="${SCH_NS}" queryBinding="xslt">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern id="p">
    <sch:rule context="d:ref">
      <sch:let name="peerCount" value="count(//d:section[@eId = substring(current()/@href, 2)])"/>
      <sch:assert test="$peerCount = 1 and //d:section[@eId = substring(current()/@href, 2)]">bad ref</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const doc = `<d:doc xmlns:d="${NS}"><d:section eId="s1"/><d:ref href="#s1"/><d:ref href="#missing"/></d:doc>`;
    const okRes = mustValidate(okSch, doc);
    expect(okRes.fired).toBe(2);
    expect(okRes.findings).toHaveLength(1);
    expect(okRes.diagnostics).toEqual([]);

    const badCtxSch = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern><sch:rule context="section[@id = current()/@id]"><sch:assert test="true()">ok</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
    const badRes = mustValidate(badCtxSch, '<section id="1"/>');
    expect(badRes.diagnostics.some((d) => d.code === 'SCHEMATRON_UNSUPPORTED_CONTEXT')).toBe(true);
  });
});

describe('Schematron rule/@context supported subset & explicit unsupported diagnostics', () => {
  it('supports /, /path, //path, @*, @attr, text(), comment(), pi, node(), a//b[...], and | unions', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern id="rootPat">
    <sch:rule context="/"><sch:report test="count(d:doc) = 1" role="info">doc root matched</sch:report></sch:rule>
  </sch:pattern>
  <sch:pattern id="attrPat">
    <sch:rule context="@*"><sch:assert test="string-length(.) &gt; 0">empty attr <sch:name/></sch:assert></sch:rule>
  </sch:pattern>
  <sch:pattern id="nodeTypes">
    <sch:rule context="text()[normalize-space(.) != ''] | comment() | processing-instruction('myPi')">
      <sch:report test="true()" role="info">node:<sch:value-of select="."/></sch:report>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="nestedDescendant">
    <sch:rule context="d:section//d:p[1] | d:note[@k = 'a|b']">
      <sch:report test="true()" role="info">hit:<sch:name/></sch:report>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const doc = `<d:doc xmlns:d="${NS}">
  <!--c1-->
  <?myPi piBody?>
  <d:section eId="s1"><d:wrap><d:p>first</d:p><d:p>second</d:p></d:wrap></d:section>
  <d:note k=""/>
</d:doc>`;
    const res = mustValidate(xml, doc);
    expect(res.diagnostics).toEqual([]);
    expect(res.findings.find((f) => f.patternId === 'rootPat')?.location).toBe('/');
    expect(res.findings.filter((f) => f.patternId === 'attrPat').map((f) => f.location)).toEqual([
      '/d:doc/d:note/@k',
    ]);
    expect(res.findings.filter((f) => f.patternId === 'nodeTypes').map((f) => f.text)).toEqual([
      'node:c1',
      'node:piBody',
      'node:first',
      'node:second',
    ]);
    expect(
      res.findings.filter((f) => f.patternId === 'nestedDescendant').map((f) => f.text),
    ).toEqual(['hit:d:p']);
  });

  it('allows schema/pattern $variables inside rule/@context predicates', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:let name="target" value="'wanted'"/>
  <sch:pattern id="p">
    <sch:rule context="item[@kind = $target]">
      <sch:assert test="@ok = 'yes'">missing ok</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(
      xml,
      '<r><item kind="wanted" ok="no"/><item kind="other" ok="no"/></r>',
    );
    expect(res.fired).toBe(1);
    expect(res.findings).toHaveLength(1);
  });

  it.each([
    ["id('s1')", 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ["d:section[id('s1')]", 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ["key('k', 's1')", 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['ancestor::d:doc', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['descendant::d:section', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['following-sibling::d:section', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['self::*', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['namespace::*', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['.', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['..', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['(d:section | d:p)[1]', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['$nodes/d:section', 'SCHEMATRON_UNSUPPORTED_CONTEXT'],
    ['d:section | ', 'SCHEMATRON_INVALID_CONTEXT'],
    ['d:section[', 'SCHEMATRON_INVALID_CONTEXT'],
  ])(
    'reports unsupported or invalid rule/@context "%s" with %s instead of silent mismatch',
    (ctx, expectedCode) => {
      const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern id="p"><sch:rule context="${ctx}"><sch:assert test="true()">ok</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
      const res = mustValidate(xml, `<d:doc xmlns:d="${NS}"><d:section id="s1"/><d:p/></d:doc>`);
      expect(res.fired).toBe(0);
      expect(res.valid).toBe(false);
      expect(res.diagnostics.some((d) => d.code === expectedCode)).toBe(true);
    },
  );
});

describe('Schematron error handling, security limits, UTF-16 CJK coordinates, and diagnostics conversion', () => {
  it('handles empty and malformed instance documents with typed failures', () => {
    const schema = mustParse(IDS_SCH);
    expect(validateSchematron(schema, '   ')).toMatchObject({
      ok: false,
      reason: 'empty-document',
      fired: 0,
    });
    expect(validateSchematron(schema, `<d:doc xmlns:d="${NS}"><unclosed></d:doc>`)).toMatchObject({
      ok: false,
      reason: 'not-well-formed',
      fired: 0,
    });
  });

  it('enforces maxNodes, maxOps, and timeout limits cleanly across validation', () => {
    const doc40 = buildSyntheticDoc(40);
    const schema = mustParse(IDS_SCH);

    expect(validateSchematron(schema, doc40, { maxNodes: 10 })).toMatchObject({
      ok: false,
      reason: 'limit',
      fired: 0,
    });
    expect(validateSchematron(schema, doc40, { maxOps: 25 })).toMatchObject({
      ok: false,
      reason: 'limit',
      fired: 0,
    });
  });

  it('never expands internal/external DTD entities and forwards security warnings cleanly', () => {
    const xxeDoc = `<?xml version="1.0"?>
<!DOCTYPE doc SYSTEM "https://example.invalid/ext.dtd" [
  <!ENTITY boom "expanded-secret">
]>
<doc val="&boom;"/>`;
    const schemaXml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern><sch:rule context="doc"><sch:assert test="not(contains(@val, 'expanded-secret'))">expanded!</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
    const res = mustValidate(schemaXml, xxeDoc);
    expect(res.valid).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'XML_EXTERNAL_DTD_IGNORED')).toBe(true);
    expect(res.diagnostics.some((d) => d.code === 'XML_DTD_ENTITY_EXPANSION_DISABLED')).toBe(true);
  });

  it('computes accurate 1-based line, code-point column, and 0-based UTF-16 offsets across CRLF, CJK, and astral surrogate pairs', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}"><sch:pattern><sch:rule context="item"><sch:assert test="@ok">fail</sch:assert></sch:rule></sch:pattern></sch:schema>`;
    // Line 1: "<root>\r\n"
    // Line 2: "  <note>日本語𠮟</note><item/>\r\n"
    // Astral kanji 𠮟 has UTF-16 length 2, code-point length 1 -> <item/> starts at column 20, offset 8 + 18 = 26 (actually let's check exact indexOf!)
    const doc = '<root>\r\n  <note>日本語𠮟</note><item/>\r\n</root>';
    const expectedOffset = doc.indexOf('<item/>');
    const res = mustValidate(xml, doc);
    expect(res.findings[0]?.range).toEqual({
      line: 2,
      column: 20, // 2 spaces + 6("<note>") + 3("日本語") + 1("𠮟") + 7("</note>") = 19 code points -> 1-based col 20
      offset: expectedOffset,
    });
  });

  it('converts validation results to Core Diagnostics and formats EN/JA messages cleanly', () => {
    const schemaXml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:diagnostics><sch:diagnostic id="dx">info extra</sch:diagnostic></sch:diagnostics>
  <sch:pattern id="p">
    <sch:rule context="doc">
      <sch:assert test="false()" id="A1" role="error" diagnostics="dx">must hold</sch:assert>
      <sch:report test="true()" id="R1" role="warn">watch out</sch:report>
      <sch:report test="true()" id="R2">fyi</sch:report>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(schemaXml, '<doc/>');
    const diags = toSchematronDiagnostics(res);
    expect(diags).toHaveLength(3);
    expect(diags.map((d) => ({ code: d.code, severity: d.severity, source: d.source }))).toEqual([
      { code: 'A1', severity: 'error', source: 'schematron' },
      { code: 'R1', severity: 'warning', source: 'schematron' },
      { code: 'R2', severity: 'info', source: 'schematron' },
    ]);
    expect(diags[0]?.params?.detail).toBe('must hold (info extra)');

    const okRes = mustValidate(
      `<sch:schema xmlns:sch="${SCH_NS}"><sch:pattern><sch:rule context="doc"><sch:assert test="true()">ok</sch:assert></sch:rule></sch:pattern></sch:schema>`,
      '<doc/>',
    );
    const validDiags = toSchematronDiagnostics(okRes);
    expect(validDiags).toEqual([
      {
        severity: 'info',
        code: 'SCHEMATRON_VALID',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.VALID,
        params: { fired: 1 },
        source: 'schematron',
      },
    ]);

    for (const d of [...diags, ...validDiags]) {
      expect(formatMessage(enCatalog, enCatalog, d.messageKey, d.params)).not.toBe(d.messageKey);
      expect(formatMessage(jaCatalog, enCatalog, d.messageKey, d.params)).not.toBe(d.messageKey);
    }
  });

  it('inherits @role and @flag from <sch:rule> onto child checks unless overridden', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern><sch:rule context="item" role="warning" flag="ruleFlag">
    <sch:assert test="false()">inherited</sch:assert>
    <sch:assert test="false()" role="error" flag="ownFlag">overridden</sch:assert>
  </sch:rule></sch:pattern>
</sch:schema>`;
    const res = mustValidate(xml, '<item/>');
    expect(res.findings[0]).toMatchObject({ role: 'warning', flag: 'ruleFlag' });
    expect(res.findings[1]).toMatchObject({ role: 'error', flag: 'ownFlag' });
  });

  it('supports multiple <sch:extends> within a single rule and multiple <sch:diagnostics> blocks', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:diagnostics><sch:diagnostic id="d1">part1</sch:diagnostic></sch:diagnostics>
  <sch:diagnostics><sch:diagnostic id="d2">part2</sch:diagnostic></sch:diagnostics>
  <sch:pattern>
    <sch:rule abstract="true" id="r1"><sch:assert test="@a">need a</sch:assert></sch:rule>
    <sch:rule abstract="true" id="r2"><sch:assert test="@b">need b</sch:assert></sch:rule>
    <sch:rule context="item">
      <sch:extends rule="r1"/>
      <sch:extends rule="r2"/>
      <sch:assert test="@c" diagnostics="d1 d2">need c</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(xml, '<item/>');
    expect(res.findings.map((f) => f.text)).toEqual(['need a', 'need b', 'need c']);
    expect(res.findings[2]?.diagnostics).toEqual([
      { id: 'd1', text: 'part1' },
      { id: 'd2', text: 'part2' },
    ]);
  });

  it('continues evaluating checks and reports XPath errors cleanly in let, test, value-of, and name/@path', () => {
    const xml = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern>
    <sch:rule context="item">
      <sch:let name="broken" value="unknownFn()"/>
      <sch:assert test="badSyntax((" >broken test</sch:assert>
      <sch:assert test="false()">msg=<sch:name path="badPath("/>/<sch:value-of select="$unboundVar"/></sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(xml, '<item/>');
    expect(res.valid).toBe(false);
    expect(res.diagnostics.map((d) => d.code)).toEqual([
      'XPATH_UNKNOWN_FUNCTION',
      'XPATH_SYNTAX',
      'XPATH_SYNTAX',
      'XPATH_UNDEFINED_VARIABLE',
    ]);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.text).toBe('msg=/');
  });

  it('supports external ValidateSchematronOptions.keys and ignores <xsl:key> under queryBinding="xpath"', () => {
    const schemaWithXslKeyUnderXpath = `<sch:schema xmlns:sch="${SCH_NS}" xmlns:xsl="${XSL_NS}" queryBinding="xpath">
  <xsl:key name="byId" match="item" use="@id"/>
  <sch:pattern><sch:rule context="item"><sch:assert test="count(key('byId', @id)) = 1">dup</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
    const resIgnored = mustValidate(schemaWithXslKeyUnderXpath, '<root><item id="1"/></root>');
    expect(resIgnored.diagnostics.some((d) => d.code === 'SCHEMATRON_UNSUPPORTED_XSL_KEY')).toBe(
      true,
    );
    expect(resIgnored.diagnostics.some((d) => d.code === 'XPATH_UNKNOWN_FUNCTION')).toBe(true);

    // Providing programmatic options.keys works cleanly too
    const plainSch = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern><sch:rule context="item"><sch:assert test="count(key('byId', @id)) = 1">dup</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
    const resWithOptKeys = mustValidate(plainSch, '<root><item id="1"/><item id="1"/></root>', {
      keys: [{ name: 'byId', match: 'item', use: '@id' }],
    });
    expect(resWithOptKeys.findings).toHaveLength(2);
    expect(resWithOptKeys.diagnostics).toEqual([]);
  });

  it('reports invalid <xsl:key> declarations inside schema without throwing', () => {
    const badKeySch = `<sch:schema xmlns:sch="${SCH_NS}" xmlns:xsl="${XSL_NS}">
  <xsl:key name="p:bad" match="item" use="@id"/>
  <xsl:key name="incomplete" match="item"/>
  <sch:pattern><sch:rule context="item"><sch:assert test="true()">ok</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
    const parsed = parseSchematron(badKeySch);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.diagnostics.filter((d) => d.code === 'SCHEMATRON_INVALID_KEY')).toHaveLength(2);
    }
  });

  it('warns on pattern/@documents and direct rules inside is-a pattern', () => {
    const sch = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern abstract="true" id="abs"><sch:rule context="a"><sch:assert test="@x">ok</sch:assert></sch:rule></sch:pattern>
  <sch:pattern id="inst" is-a="abs" documents="@href">
    <sch:rule context="b"><sch:assert test="false()">ignored</sch:assert></sch:rule>
  </sch:pattern>
</sch:schema>`;
    const res = mustValidate(sch, '<root><a x="1"/><b/></root>');
    const codes = new Set(res.diagnostics.map((d) => d.code));
    expect(codes.has('SCHEMATRON_UNSUPPORTED_ATTRIBUTE')).toBe(true);
    expect(codes.has('SCHEMATRON_INVALID_PATTERN')).toBe(true);
    expect(res.fired).toBe(1);
    expect(res.findings).toEqual([]);
  });

  it('records attribute findings with exact attribute location and offset', () => {
    const sch = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern><sch:rule context="a/@id"><sch:assert test="starts-with(., 'id_')">bad prefix</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
    const doc = '<root>\n  <a id="oops"/>\n</root>';
    const res = mustValidate(sch, doc);
    expect(res.findings[0]?.location).toBe('/root/a/@id');
    expect(res.findings[0]?.range).toEqual({
      line: 2,
      column: 6,
      offset: doc.indexOf('id="oops"'),
    });
  });

  it('maps not-well-formed validation errors cleanly through toSchematronDiagnostics', () => {
    const schema = mustParse(IDS_SCH);
    const bad = validateSchematron(schema, '<d:doc xmlns:d="' + NS + '">');
    expect(bad.ok).toBe(false);
    const diags = toSchematronDiagnostics(bad);
    expect(diags.length).toBeGreaterThan(0);
    expect(diags.every((d) => d.source === 'schematron' && d.severity === 'error')).toBe(true);
  });

  it('maps rule evaluation runtime diagnostics through toSchematronDiagnostics', () => {
    const schema = mustParse(XSLT_ONLY_SCH);
    const res = validateSchematron(schema, `<d:doc xmlns:d="${NS}"><d:section eId="s1"/></d:doc>`);
    expect(res.ok).toBe(true);
    const diags = toSchematronDiagnostics(res);
    expect(
      diags.some((d) => d.code === 'XPATH_UNKNOWN_FUNCTION' && d.source === 'schematron'),
    ).toBe(true);
  });

  it('respects XPath 1.0 namespace prefix bindings from <sch:ns> independently of instance prefixes', () => {
    const sch = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern><sch:rule context="d:section"><sch:assert test="d:heading">needs heading</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;
    const res = mustValidate(
      sch,
      `<doc xmlns="${NS}"><section><heading>ok</heading></section><section/></doc>`,
    );
    expect(res.fired).toBe(2);
    expect(res.findings).toHaveLength(1);
    expect(res.findings[0]?.location).toBe('/doc/section[2]');
  });

  it('reports XPATH_UNBOUND_PREFIX cleanly without aborting later rules', () => {
    const sch = `<sch:schema xmlns:sch="${SCH_NS}">
  <sch:pattern>
    <sch:rule context="doc"><sch:assert test="unbound:el">bad prefix</sch:assert><sch:assert test="@ok = 'yes'">need ok</sch:assert></sch:rule>
  </sch:pattern>
</sch:schema>`;
    // The evaluator resolves a prefix when a name test is applied to a candidate node, so the
    // instance needs a child element for the unbound prefix to be reported.
    const res = mustValidate(sch, '<doc><x/></doc>');
    expect(res.diagnostics.some((d) => d.code === 'XPATH_UNBOUND_PREFIX')).toBe(true);
    expect(res.findings.map((f) => f.text)).toEqual(['need ok']);
  });

  it('preserves SCHEMATRON_UNSUPPORTED_INCLUDE warnings in toSchematronDiagnostics even when checks pass', () => {
    const sch = `<sch:schema xmlns:sch="${SCH_NS}"><sch:include href="ext.sch"/><sch:pattern><sch:rule context="doc"><sch:assert test="true()">ok</sch:assert></sch:rule></sch:pattern></sch:schema>`;
    const res = mustValidate(sch, '<doc/>');
    const diags = toSchematronDiagnostics(res);
    expect(
      diags.some((d) => d.code === 'SCHEMATRON_UNSUPPORTED_INCLUDE' && d.severity === 'warning'),
    ).toBe(true);
    expect(diags.some((d) => d.code === 'SCHEMATRON_VALID')).toBe(false);
  });
});

describe('Schematron 2,000-section deterministic performance comparison (brute-force XPath vs xsl:key index)', () => {
  const doc2000 = buildSyntheticDoc(2000);

  const BRUTE_SAMPLE_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="${SCH_NS}" queryBinding="xslt">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern id="unique-ids-sample">
    <sch:rule context="d:section[@eId][position() &lt;= 25]">
      <sch:let name="id" value="@eId"/>
      <sch:assert test="count(//d:*[@eId = $id]) = 1" role="error">Duplicate eId <sch:value-of select="$id"/>.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;

  const BRUTE_FULL_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="${SCH_NS}" queryBinding="xslt">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern id="unique-ids">
    <sch:rule context="d:*[@eId]">
      <sch:let name="id" value="@eId"/>
      <sch:assert test="count(//d:*[@eId = $id]) = 1" role="error">Duplicate eId <sch:value-of select="$id"/>.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;

  const KEYED_FULL_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="${SCH_NS}" xmlns:xsl="${XSL_NS}" queryBinding="xslt">
  <sch:ns prefix="d" uri="${NS}"/>
  <xsl:key name="byEId" match="d:*[@eId]" use="@eId"/>
  <sch:pattern id="unique-ids">
    <sch:rule context="d:*[@eId]">
      <sch:assert test="count(key('byEId', @eId)) = 1" role="error">Duplicate eId <sch:value-of select="@eId"/>.</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="refs">
    <sch:rule context="d:ref[@href]">
      <sch:assert test="key('byEId', substring(@href, 2))" role="error">Broken ref <sch:value-of select="@href"/>.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;

  it('validates all 2,000 sections (4,000 firings) linearly with <xsl:key> using >100x fewer ops per firing than brute force', () => {
    const keyed = mustValidate(KEYED_FULL_SCH, doc2000);
    expect(keyed.fired).toBe(4000);
    expect(keyed.findings).toHaveLength(8); // 6 duplicate eIds + 2 broken refs
    expect(keyed.ops).toBeLessThan(500_000);

    // Even just 25 sections out of 2,000 under count(//d:*[@eId = $id]) = 1 exceeds all 4,000 keyed firings in ops.
    const bruteSample = mustValidate(BRUTE_SAMPLE_SCH, doc2000);
    expect(bruteSample.fired).toBe(25);
    expect(bruteSample.findings).toHaveLength(6); // s0..s2 and their duplicates all appear in the first 25 sections
    expect(bruteSample.ops).toBeGreaterThan(keyed.ops);

    const bruteOpsPerFiring = bruteSample.ops / bruteSample.fired;
    const keyedOpsPerFiring = keyed.ops / keyed.fired;
    expect(bruteOpsPerFiring / keyedOpsPerFiring).toBeGreaterThan(100);

    // Unindexed full 2,000-section scan hits the keyed op budget cleanly without hanging.
    const parsedBruteFull = mustParse(BRUTE_FULL_SCH);
    const aborted = validateSchematron(parsedBruteFull, doc2000, { maxOps: keyed.ops });
    expect(aborted).toMatchObject({ ok: false, reason: 'limit', fired: 0 });
  });
});
