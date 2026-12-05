import { describe, expect, it } from 'vitest';
import {
  createGenericReferenceExtractor,
  extractDocumentLiterals,
  REFERENCE_DIAGNOSTIC_KEYS,
  XSD_NAMESPACE,
} from './referenceExtractor';

const extractor = createGenericReferenceExtractor();
const run = (text: string) => extractor.extract({ text, documentUri: 'project:/doc.xml' });

describe('createGenericReferenceExtractor', () => {
  it('extracts xs:import, xs:include and xs:redefine by namespace, in document order', () => {
    const r = run(`<?xml version="1.0"?>
<xs:schema xmlns:xs="${XSD_NAMESPACE}" targetNamespace="urn:a">
  <xs:import namespace="urn:b" schemaLocation="b.xsd"/>
  <xs:include schemaLocation=" c.xsd "/>
  <xs:redefine schemaLocation="d.xsd"/>
  <xs:import namespace="urn:nolocation"/>
</xs:schema>`);
    expect(r.ok).toBe(true);
    expect(r.references.map((x) => [x.kind, x.ref, x.namespace])).toEqual([
      ['xs-import', 'b.xsd', 'urn:b'],
      ['xs-include', 'c.xsd', undefined],
      ['xs-redefine', 'd.xsd', undefined],
    ]);
    expect(r.references.every((x) => x.nature === 'xsd')).toBe(true);
    expect(r.references[0]?.range).toMatchObject({ line: 3, column: 3 });
  });

  it('is independent of the prefix and handles prefix redeclaration', () => {
    const r = run(`<s:schema xmlns:s="${XSD_NAMESPACE}">
  <s:include schemaLocation="one.xsd"/>
  <wrap xmlns:s="urn:other"><s:include schemaLocation="not-a-ref.xsd"/></wrap>
  <wrap2 xmlns="${XSD_NAMESPACE}"><include schemaLocation="two.xsd"/></wrap2>
</s:schema>`);
    expect(r.references.map((x) => x.ref)).toEqual(['one.xsd', 'two.xsd']);
  });

  it('extracts xsl:import / xsl:include and sch:include', () => {
    const r = run(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"
  xmlns:sch="http://purl.oclc.org/dsdl/schematron">
  <xsl:import href="base.xsl"/><xsl:include href="more.xsl"/>
  <sch:include href="rules.sch"/>
</xsl:stylesheet>`);
    expect(r.references.map((x) => [x.kind, x.nature, x.ref])).toEqual([
      ['xsl-import', 'xslt', 'base.xsl'],
      ['xsl-include', 'xslt', 'more.xsl'],
      ['sch-include', 'schematron', 'rules.sch'],
    ]);
  });

  it('extracts xsi:schemaLocation pairs and noNamespaceSchemaLocation', () => {
    const r = run(`<root xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"
  xsi:schemaLocation="urn:a a.xsd
     urn:b b.xsd" xsi:noNamespaceSchemaLocation="plain.xsd"/>`);
    expect(r.references.map((x) => [x.kind, x.namespace, x.ref])).toEqual([
      ['xsi-schemaLocation', 'urn:a', 'a.xsd'],
      ['xsi-schemaLocation', 'urn:b', 'b.xsd'],
      ['xsi-noNamespaceSchemaLocation', undefined, 'plain.xsd'],
    ]);
  });

  it('reports an odd number of schemaLocation tokens and keeps the complete pairs', () => {
    const r = run(
      `<root xmlns:i="http://www.w3.org/2001/XMLSchema-instance" i:schemaLocation="urn:a a.xsd urn:b"/>`,
    );
    expect(r.references.map((x) => x.ref)).toEqual(['a.xsd']);
    expect(r.diagnostics.map((d) => d.messageKey)).toContain(
      REFERENCE_DIAGNOSTIC_KEYS.ODD_SCHEMA_LOCATION,
    );
  });

  it('ignores same-named attributes outside the xsi namespace', () => {
    const r = run(`<root schemaLocation="urn:a a.xsd"/>`);
    expect(r.references).toEqual([]);
  });

  it('extracts xml-model processing instructions with the schema type namespace', () => {
    const r = run(`<?xml version="1.0"?>
<?xml-model href="rules.sch" schematypens="http://purl.oclc.org/dsdl/schematron"?>
<?xml-model href='s.xsd' schematypens='http://www.w3.org/2001/XMLSchema'?>
<?xml-model href="x.rng" type="application/xml"?>
<?other href="ignored.xml"?>
<root/>`);
    expect(r.references.map((x) => [x.kind, x.nature, x.ref])).toEqual([
      ['xml-model', 'schematron', 'rules.sch'],
      ['xml-model', 'xsd', 's.xsd'],
      ['xml-model', 'other', 'x.rng'],
    ]);
    expect(r.references[0]?.range).toMatchObject({ line: 2, column: 1 });
  });

  it('reports DOCTYPE SYSTEM and PUBLIC identifiers without fetching anything', () => {
    const sys = run(`<!DOCTYPE note SYSTEM "note.dtd"><note/>`);
    expect(sys.references).toEqual([
      expect.objectContaining({ kind: 'doctype', nature: 'dtd', ref: 'note.dtd' }),
    ]);
    expect(sys.diagnostics.map((d) => d.messageKey)).toContain(
      REFERENCE_DIAGNOSTIC_KEYS.EXTERNAL_ENTITIES_NOT_FETCHED,
    );

    const pub = run(
      `<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Strict//EN" "xhtml1-strict.dtd" [ <!ENTITY a "b"> ]><html/>`,
    );
    expect(pub.references).toEqual([
      expect.objectContaining({
        kind: 'doctype',
        ref: 'xhtml1-strict.dtd',
        publicId: '-//W3C//DTD XHTML 1.0 Strict//EN',
      }),
    ]);
  });

  it('does not report a DOCTYPE with only an internal subset', () => {
    const r = run(`<!DOCTYPE note [ <!ELEMENT note (#PCDATA)> ]><note/>`);
    expect(r.references).toEqual([]);
    expect(r.ok).toBe(true);
  });

  it('never expands external entities: an unresolved entity reference is a parse error', () => {
    const r = run(`<!DOCTYPE d [ <!ENTITY xxe SYSTEM "file:///etc/passwd"> ]><d>&xxe;</d>`);
    expect(r.ok).toBe(false);
    expect(r.diagnostics.some((d) => d.code === 'REFERENCE_XML_ERROR')).toBe(true);
    expect(r.references).toEqual([]);
  });

  it('keeps references found before a well-formedness error', () => {
    const r = run(`<s xmlns="${XSD_NAMESPACE}"><include schemaLocation="a.xsd"/><oops></s>`);
    expect(r.ok).toBe(false);
    expect(r.references.map((x) => x.ref)).toEqual(['a.xsd']);
  });

  it('warns about empty references instead of reporting them', () => {
    const r = run(`<s xmlns="${XSD_NAMESPACE}"><include schemaLocation=" "/></s>`);
    expect(r.references).toEqual([]);
    expect(r.diagnostics.map((d) => d.messageKey)).toContain(
      REFERENCE_DIAGNOSTIC_KEYS.EMPTY_REFERENCE,
    );
  });

  it('handles CJK references and positions after astral characters', () => {
    const text = `<s xmlns="${XSD_NAMESPACE}">😀<include schemaLocation="スキーマ/共通.xsd"/></s>`;
    const r = run(text);
    expect(r.references).toHaveLength(1);
    expect(r.references[0]?.ref).toBe('スキーマ/共通.xsd');
    // UTF-16 offset of the declaring `<`, correct even after an astral character.
    expect(r.references[0]?.range.offset).toBe(text.indexOf('<include'));
  });

  it('handles CRLF line endings in positions', () => {
    const r = run(`<s xmlns="${XSD_NAMESPACE}">\r\n<include schemaLocation="a.xsd"/></s>`);
    expect(r.references[0]?.range).toMatchObject({ line: 2, column: 1 });
  });
});

describe('document() literal extraction (ADR-0019)', () => {
  it('extracts string-literal first arguments from XSLT expressions only', () => {
    const r = run(`<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform">
  <xsl:variable name="d" select="document('data/a.xml')"/>
  <xsl:template match="x">
    <xsl:for-each select='document("b.xml", .)//item[document("c.xml")/k]'/>
    <xsl:value-of select="document(@href)"/>
    <xsl:value-of select="document('')/xsl:stylesheet"/>
    <out select="document('literal-result.xml')"/>
  </xsl:template>
</xsl:stylesheet>`);
    expect(r.references.map((x) => [x.kind, x.nature, x.ref])).toEqual([
      ['xsl-document', 'xml', 'data/a.xml'],
      ['xsl-document', 'xml', 'b.xml'],
      ['xsl-document', 'xml', 'c.xml'],
    ]);
  });

  it('does not match look-alike function names or computed arguments', () => {
    expect(extractDocumentLiterals("my:document('x.xml') + xdocument('y.xml')")).toEqual([]);
    expect(extractDocumentLiterals("document(concat('a', '.xml'))")).toEqual([]);
    expect(extractDocumentLiterals('document ( "日本語.xml" )')).toEqual(['日本語.xml']);
  });
});
