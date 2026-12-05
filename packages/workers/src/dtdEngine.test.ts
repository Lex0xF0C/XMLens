import { type ResourceBundle } from '@xmlens/project';
import { describe, expect, it } from 'vitest';
import { DTD_DIAGNOSTIC_KEYS, validateAgainstDtd } from './dtdEngine';
import {
  DTD_PROTOCOL_VERSION,
  isDtdOutcome,
  isDtdResponse,
  isDtdValidateRequest,
} from './dtdProtocol';
import { handleDtdRequest } from './dtdWorker';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const BOOK_DTD = `
<!ELEMENT catalog (book+)>
<!ELEMENT book (title, author, ref?)>
<!ATTLIST book
  id ID #REQUIRED
  lang CDATA "en">
<!ELEMENT title (#PCDATA)>
<!ELEMENT author (#PCDATA)>
<!ELEMENT ref EMPTY>
<!ATTLIST ref target IDREF #REQUIRED>
`;

function makeBundle(
  files: Record<string, string>,
  rootUri = 'project:/schemas/main.dtd',
  unresolved: ResourceBundle['unresolved'] = [],
): ResourceBundle {
  const entries = new Map<string, Uint8Array>();
  for (const [uri, content] of Object.entries(files)) {
    entries.set(uri, enc(content));
  }
  return {
    rootUri,
    entries,
    unresolved,
    edges: [],
    versions: new Map(),
  };
}

describe('validateAgainstDtd', () => {
  it('validates a conforming instance against raw DTD UTF-8 bytes', async () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<catalog>
  <book id="b1"><title>XML</title><author>Alice</author></book>
  <book id="b2"><title>Ref</title><author>Bob</author><ref target="b1"/></book>
</catalog>`;
    const result = await validateAgainstDtd(enc(BOOK_DTD), enc(xml), 'untitled:1', 'book.dtd');
    expect(result.outcome).toBe('valid');
    expect(result.diagnostics.map((d) => d.code)).toEqual(['DTD_VALID']);
    expect(result.diagnostics[0]?.messageKey).toBe(DTD_DIAGNOSTIC_KEYS.VALID);
    expect(result.diagnostics[0]?.source).toBe('dtd');
  });

  it('validates a conforming instance fed via a ResourceBundle root', async () => {
    const bundle = makeBundle({ 'project:/schemas/main.dtd': BOOK_DTD });
    const xml = `<catalog><book id="b1"><title>One</title><author>A</author></book></catalog>`;
    const result = await validateAgainstDtd(bundle, enc(xml), 'untitled:1');
    expect(result.outcome).toBe('valid');
    expect(result.diagnostics.map((d) => d.code)).toEqual(['DTD_VALID']);
  });

  it('returns dtd-error with DTD_MISSING when ResourceBundle lacks its root entry', async () => {
    const bundle = makeBundle({});
    const result = await validateAgainstDtd(bundle, enc('<catalog/>'), 'untitled:1');
    expect(result.outcome).toBe('dtd-error');
    expect(result.diagnostics.map((d) => d.code)).toEqual(['DTD_MISSING']);
    expect(result.diagnostics[0]?.messageKey).toBe(DTD_DIAGNOSTIC_KEYS.DTD_MISSING);
  });

  it('surfaces unresolved ResourceBundle references alongside validation diagnostics', async () => {
    const bundle = makeBundle(
      { 'project:/schemas/main.dtd': BOOK_DTD },
      'project:/schemas/main.dtd',
      [
        {
          from: 'project:/schemas/main.dtd',
          ref: 'http://example.invalid/part.ent',
          reason: 'external-network',
          kind: 'doctype',
        },
      ],
    );
    const xml = `<catalog><book id="b1"><title>One</title><author>A</author></book></catalog>`;
    const result = await validateAgainstDtd(bundle, enc(xml), 'untitled:1');
    expect(result.outcome).toBe('valid');
    expect(result.diagnostics.some((d) => d.code === 'DTD_UNRESOLVED_REFERENCE')).toBe(true);
    expect(result.diagnostics.some((d) => d.source === 'resolver')).toBe(true);
  });

  it('validates CJK element content and CJK attribute values accurately', async () => {
    const dtd = `
<!ELEMENT 文書 (項目+)>
<!ELEMENT 項目 (#PCDATA)>
<!ATTLIST 項目 題名 CDATA #REQUIRED>
`;
    const xml = `<?xml version="1.0" encoding="UTF-8"?><文書><項目 題名="日本語タイトル">本文テスト</項目></文書>`;
    const result = await validateAgainstDtd(enc(dtd), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('valid');
  });

  it('reports missing child elements with line, column, and UTF-16 offset', async () => {
    const xml = `<catalog>\n  <book id="b1"><title>OnlyTitle</title></book>\n</catalog>`;
    const result = await validateAgainstDtd(enc(BOOK_DTD), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('invalid');
    const err = result.diagnostics.find((d) => d.code === 'DTD_VALIDATION_ERROR');
    expect(err?.source).toBe('dtd');
    expect(err?.range?.line).toBe(2);
    expect(err?.range?.column).toBeGreaterThanOrEqual(1);
    expect(err?.range?.offset).toBeTypeOf('number');
  });

  it('reports undeclared child elements with line and column', async () => {
    const xml = `<catalog>\n  <book id="b1"><title>T</title><author>A</author><extra/></book>\n</catalog>`;
    const result = await validateAgainstDtd(enc(BOOK_DTD), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('invalid');
    const err = result.diagnostics.find(
      (d) => d.code === 'DTD_VALIDATION_ERROR' && String(d.params?.detail).includes('extra'),
    );
    expect(err).toBeDefined();
    expect(err?.range?.line).toBe(2);
    expect(err?.range?.column).toBeGreaterThanOrEqual(1);
  });

  it('reports undeclared attributes with line and column', async () => {
    const xml = `<catalog>\n  <book id="b1" unknown="yes"><title>T</title><author>A</author></book>\n</catalog>`;
    const result = await validateAgainstDtd(enc(BOOK_DTD), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('invalid');
    const err = result.diagnostics.find(
      (d) => d.code === 'DTD_VALIDATION_ERROR' && String(d.params?.detail).includes('unknown'),
    );
    expect(err).toBeDefined();
    expect(err?.range?.line).toBe(2);
    expect(err?.range?.column).toBeGreaterThanOrEqual(1);
  });

  it('reports missing #REQUIRED attributes with line and column', async () => {
    const xml = `<catalog>\n  <book><title>T</title><author>A</author></book>\n</catalog>`;
    const result = await validateAgainstDtd(enc(BOOK_DTD), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('invalid');
    const err = result.diagnostics.find(
      (d) => d.code === 'DTD_VALIDATION_ERROR' && String(d.params?.detail).includes('id'),
    );
    expect(err).toBeDefined();
    expect(err?.range?.line).toBe(2);
    expect(err?.range?.column).toBeGreaterThanOrEqual(1);
  });

  it('reports duplicate ID attribute values on the offending line', async () => {
    const xml = `<catalog>
  <book id="dup"><title>T1</title><author>A1</author></book>
  <book id="dup"><title>T2</title><author>A2</author></book>
</catalog>`;
    const result = await validateAgainstDtd(enc(BOOK_DTD), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('invalid');
    const err = result.diagnostics.find(
      (d) => d.code === 'DTD_VALIDATION_ERROR' && String(d.params?.detail).includes('dup'),
    );
    expect(err).toBeDefined();
    expect(err?.range?.line).toBe(3);
    expect(err?.range?.column).toBeGreaterThanOrEqual(1);
  });

  it('reports dangling IDREF attributes referencing an unknown ID', async () => {
    const xml = `<catalog>
  <book id="b1"><title>T</title><author>A</author><ref target="no-such-id"/></book>
</catalog>`;
    const result = await validateAgainstDtd(enc(BOOK_DTD), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('invalid');
    const err = result.diagnostics.find(
      (d) => d.code === 'DTD_VALIDATION_ERROR' && String(d.params?.detail).includes('no-such-id'),
    );
    expect(err).toBeDefined();
    expect(err?.range?.line).toBe(2);
    expect(err?.range?.column).toBeGreaterThanOrEqual(1);
  });

  it('reports DTD syntax errors as dtd-error with DTD_ERROR diagnostic', async () => {
    const result = await validateAgainstDtd(
      enc('<!ELEMENT broken ('),
      enc('<broken/>'),
      'untitled:1',
      'broken.dtd',
    );
    expect(result.outcome).toBe('dtd-error');
    const err = result.diagnostics.find((d) => d.code === 'DTD_ERROR');
    expect(err?.messageKey).toBe(DTD_DIAGNOSTIC_KEYS.DTD_ERROR);
    expect(err?.params?.file).toBe('broken.dtd');
    expect(err?.source).toBe('dtd');
  });

  it('reports malformed XML instances as instance-error', async () => {
    const xml = `<catalog>\n  <book id="b1"><title>Unclosed</book>\n</catalog>`;
    const result = await validateAgainstDtd(enc(BOOK_DTD), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('instance-error');
    const err = result.diagnostics.find((d) => d.code === 'DTD_INSTANCE_NOT_WELL_FORMED');
    expect(err?.messageKey).toBe(DTD_DIAGNOSTIC_KEYS.INSTANCE_NOT_WELL_FORMED);
    expect(err?.range?.line).toBeTypeOf('number');
    expect(err?.range?.column).toBeGreaterThanOrEqual(1);
  });

  it('reports empty and whitespace-only XML instances as instance-error', async () => {
    const empty = await validateAgainstDtd(enc(BOOK_DTD), new Uint8Array(), 'untitled:1');
    expect(empty.outcome).toBe('instance-error');
    expect(empty.diagnostics[0]?.code).toBe('DTD_INSTANCE_NOT_WELL_FORMED');

    const blank = await validateAgainstDtd(enc(BOOK_DTD), enc('  \n\t '), 'untitled:1');
    expect(blank.outcome).toBe('instance-error');
    expect(blank.diagnostics[0]?.code).toBe('DTD_INSTANCE_NOT_WELL_FORMED');
  });

  it('does not fetch or apply external DTD referenced via DOCTYPE SYSTEM', async () => {
    const dtd = `<!ELEMENT r (a)><!ELEMENT a (#PCDATA)>`;
    const xml = `<?xml version="1.0"?><!DOCTYPE r SYSTEM "http://127.0.0.1:9/evil.dtd"><r><a>ok</a></r>`;
    const result = await validateAgainstDtd(enc(dtd), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('valid');
  });

  it('does not expand external entities in instance DOCTYPE (XXE hard-off)', async () => {
    const dtd = `<!ELEMENT r (a)><!ELEMENT a EMPTY>`;
    const xml = `<?xml version="1.0"?><!DOCTYPE r [<!ENTITY secret SYSTEM "file:///etc/passwd">]><r>&secret;<a/></r>`;
    const result = await validateAgainstDtd(enc(dtd), enc(xml), 'untitled:1');
    expect(result.outcome).toBe('valid');
    expect(JSON.stringify(result.diagnostics)).not.toContain('root:');
  });

  it('does not fetch external parameter entities referenced inside the DTD', async () => {
    const dtd = `<!ENTITY % ext SYSTEM "file:///etc/passwd">%ext;<!ELEMENT r (secret)>`;
    const result = await validateAgainstDtd(enc(dtd), enc('<r><secret/></r>'), 'untitled:1');
    // `%ext;` is not fetched, so `secret` remains undeclared rather than loading any external file.
    expect(result.outcome).toBe('invalid');
    expect(JSON.stringify(result.diagnostics)).not.toContain('root:');
  });

  it('safely expands internal entities and validates against the user-supplied DTD ignoring conflicting internal subset declarations', async () => {
    const dtd = `<!ELEMENT r (a)><!ELEMENT a (#PCDATA)>`;
    const okXml = `<!DOCTYPE r [<!ENTITY hi "hello">]><r><a>&hi;</a></r>`;
    expect((await validateAgainstDtd(enc(dtd), enc(okXml), 'untitled:1')).outcome).toBe('valid');

    // Internal subset declares `r -> (b)`, which conflicts with the supplied DTD `r -> (a)`.
    const conflictXml = `<!DOCTYPE r [<!ELEMENT r (b)><!ELEMENT b (#PCDATA)>]><r><b>nope</b></r>`;
    const conflict = await validateAgainstDtd(enc(dtd), enc(conflictXml), 'untitled:1');
    expect(conflict.outcome).toBe('invalid');
  });

  it('stops billion-laughs entity amplification in XML instances cleanly', async () => {
    const dtd = `<!ELEMENT r (#PCDATA)>`;
    const bomb = `<!DOCTYPE r [
      <!ENTITY a "aaaaaaaaaa">
      <!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">
      <!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;">
      <!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;">
      <!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;">
      <!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;">
      <!ENTITY g "&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;">
    ]><r>&g;</r>`;
    const result = await validateAgainstDtd(enc(dtd), enc(bomb), 'untitled:1');
    expect(result.outcome).toBe('instance-error');
    expect(JSON.stringify(result.diagnostics).toLowerCase()).toContain('amplification');
  });

  it('stops billion-laughs parameter entity amplification inside the DTD cleanly', async () => {
    const dtdBomb = `<!ENTITY % a "aaaaaaaaaa">
      <!ENTITY % b "%a;%a;%a;%a;%a;%a;%a;%a;%a;%a;">
      <!ENTITY % c "%b;%b;%b;%b;%b;%b;%b;%b;%b;%b;">
      <!ENTITY % d "%c;%c;%c;%c;%c;%c;%c;%c;%c;%c;">
      <!ENTITY % e "%d;%d;%d;%d;%d;%d;%d;%d;%d;%d;">
      <!ENTITY % f "%e;%e;%e;%e;%e;%e;%e;%e;%e;%e;">
      <!ELEMENT r (#PCDATA)>`;
    const result = await validateAgainstDtd(enc(dtdBomb), enc('<r/>'), 'untitled:1');
    expect(result.outcome).toBe('dtd-error');
    expect(JSON.stringify(result.diagnostics).toLowerCase()).toContain('amplification');
  });
});

describe('dtdProtocol & handleDtdRequest', () => {
  it('rejects non-object, unsupported protocol versions, and malformed requests', async () => {
    expect(await handleDtdRequest(null)).toMatchObject({
      ok: false,
      error: { code: 'INVALID_REQUEST' },
    });
    expect(await handleDtdRequest({ protocolVersion: 99, id: 4 })).toMatchObject({
      ok: false,
      id: 4,
      error: { code: 'UNSUPPORTED_PROTOCOL' },
    });
    expect(
      await handleDtdRequest({
        protocolVersion: DTD_PROTOCOL_VERSION,
        id: 5,
        type: 'validateDtd',
        payload: { dtd: 'not-bytes', instance: enc('<r/>'), instanceUri: 'untitled:1' },
      }),
    ).toMatchObject({ ok: false, id: 5, error: { code: 'INVALID_REQUEST' } });
    expect(
      await handleDtdRequest({
        protocolVersion: DTD_PROTOCOL_VERSION,
        id: 6,
        type: 'validateDtd',
        payload: { dtd: enc(BOOK_DTD), instance: 'not-bytes', instanceUri: 'untitled:1' },
      }),
    ).toMatchObject({ ok: false, id: 6, error: { code: 'INVALID_REQUEST' } });
  });

  it('validates both raw byte DTDs and ResourceBundles through the RPC envelope', async () => {
    const xml = `<catalog><book id="b1"><title>T</title><author>A</author></book></catalog>`;
    const rawResp = await handleDtdRequest({
      protocolVersion: DTD_PROTOCOL_VERSION,
      id: 7,
      type: 'validateDtd',
      payload: {
        dtd: enc(BOOK_DTD),
        instance: enc(xml),
        instanceUri: 'untitled:1',
        dtdUri: 'book.dtd',
      },
    });
    expect(rawResp.ok && rawResp.result.outcome).toBe('valid');

    const bundleResp = await handleDtdRequest({
      protocolVersion: DTD_PROTOCOL_VERSION,
      id: 8,
      type: 'validateDtd',
      payload: {
        dtd: makeBundle({ 'project:/schemas/main.dtd': BOOK_DTD }),
        instance: enc(xml),
        instanceUri: 'untitled:1',
      },
    });
    expect(bundleResp.ok && bundleResp.result.outcome).toBe('valid');
  });

  it('strictly validates request and response payloads in type guards', () => {
    expect(isDtdOutcome('valid')).toBe(true);
    expect(isDtdOutcome('schema-error')).toBe(false);

    expect(
      isDtdValidateRequest({
        protocolVersion: DTD_PROTOCOL_VERSION,
        id: Number.NaN,
        type: 'validateDtd',
        payload: { dtd: enc(BOOK_DTD), instance: enc('<r/>'), instanceUri: 'untitled:1' },
      }),
    ).toBe(false);
    expect(
      isDtdValidateRequest({
        protocolVersion: DTD_PROTOCOL_VERSION,
        id: 1,
        type: 'validateDtd',
        payload: {
          dtd: enc(BOOK_DTD),
          instance: enc('<r/>'),
          instanceUri: 'untitled:1',
          dtdUri: 123,
        },
      }),
    ).toBe(false);

    expect(isDtdResponse(null)).toBe(false);
    expect(
      isDtdResponse({
        protocolVersion: DTD_PROTOCOL_VERSION,
        id: 1,
        ok: true,
        type: 'validateDtd',
        result: { outcome: 'bogus', diagnostics: [] },
      }),
    ).toBe(false);
    expect(
      isDtdResponse({
        protocolVersion: DTD_PROTOCOL_VERSION,
        id: 1,
        ok: false,
        error: { code: 'UNKNOWN_CODE', message: 'oops' },
      }),
    ).toBe(false);
    expect(
      isDtdResponse({
        protocolVersion: DTD_PROTOCOL_VERSION,
        id: 2,
        ok: true,
        type: 'validateDtd',
        result: { outcome: 'valid', diagnostics: [] },
      }),
    ).toBe(true);
  });
});
