import { describe, expect, it } from 'vitest';
import { handleSchematronRequest } from './schematronWorker';
import { SCHEMATRON_PROTOCOL_VERSION } from './schematronProtocol';
import { validateWithSchematron } from './schematronEngine';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);

const SCHEMA = `<?xml version="1.0"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron">
  <sch:phase id="strict"><sch:active pattern="p1"/><sch:active pattern="p2"/></sch:phase>
  <sch:phase id="lax"><sch:active pattern="p1"/></sch:phase>
  <sch:pattern id="p1">
    <sch:rule context="item">
      <sch:assert test="@id">item needs id</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="p2">
    <sch:rule context="root">
      <sch:assert test="count(item) &gt; 1">needs two items</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;

describe('validateWithSchematron', () => {
  it('reports valid with fired count', () => {
    const r = validateWithSchematron(enc(SCHEMA), enc('<root><item id="a"/><item id="b"/></root>'));
    expect(r.outcome).toBe('valid');
    expect(r.fired).toBe(3);
    expect(r.diagnostics[0]?.messageKey).toBe('diagnostics.schematron.valid');
  });

  it('reports failed assertions with instance positions', () => {
    const r = validateWithSchematron(enc(SCHEMA), enc('<root>\n<item/></root>'));
    expect(r.outcome).toBe('invalid');
    const item = r.diagnostics.find((d) => String(d.params?.['detail']).includes('item needs id'));
    expect(item?.range?.line).toBe(2);
  });

  it('honors the phase', () => {
    const doc = enc('<root><item id="a"/></root>');
    expect(validateWithSchematron(enc(SCHEMA), doc, 'strict').outcome).toBe('invalid');
    expect(validateWithSchematron(enc(SCHEMA), doc, 'lax').outcome).toBe('valid');
    expect(validateWithSchematron(enc(SCHEMA), doc, 'nope').outcome).toBe('schema-error');
  });

  it('classifies schema and instance problems', () => {
    const bad = validateWithSchematron(enc('<sch:schema'), enc('<a/>'));
    expect(bad.outcome).toBe('schema-error');
    expect(bad.diagnostics.every((d) => d.range === undefined)).toBe(true);
    expect(validateWithSchematron(enc(SCHEMA), enc('<a>')).outcome).toBe('instance-error');
    expect(validateWithSchematron(enc(SCHEMA), enc('')).outcome).toBe('instance-error');
  });
});

describe('handleSchematronRequest', () => {
  it('rejects malformed requests and answers valid ones', () => {
    expect(handleSchematronRequest(null).ok).toBe(false);
    expect(handleSchematronRequest({ id: 1, protocolVersion: 99 })).toMatchObject({
      ok: false,
      error: { code: 'UNSUPPORTED_PROTOCOL' },
    });
    expect(
      handleSchematronRequest({ id: 2, protocolVersion: SCHEMATRON_PROTOCOL_VERSION }),
    ).toMatchObject({ ok: false, error: { code: 'INVALID_REQUEST' } });
    const res = handleSchematronRequest({
      protocolVersion: SCHEMATRON_PROTOCOL_VERSION,
      id: 3,
      type: 'validateSchematron',
      payload: { schema: enc(SCHEMA), instance: enc('<root><item id="a"/><item id="b"/></root>') },
    });
    expect(res).toMatchObject({ ok: true, id: 3, result: { outcome: 'valid' } });
  });
});

describe('validateWithSchematron with a ResourceBundle', () => {
  const NS = 'xmlns:sch="http://purl.oclc.org/dsdl/schematron"';
  const rules = enc(
    `<sch:pattern ${NS}><sch:rule context="item"><sch:assert test="@id">need id</sch:assert></sch:rule></sch:pattern>`,
  );
  const root = enc(`<sch:schema ${NS}><sch:include href="rules.sch"/></sch:schema>`);
  const bundle = (withRules: boolean) =>
    ({
      rootUri: 'project:/main.sch',
      entries: new Map([
        ['project:/main.sch', root],
        ...(withRules ? ([['project:/rules.sch', rules]] as const) : []),
      ]),
      unresolved: [],
      edges: withRules
        ? [
            {
              from: 'project:/main.sch',
              ref: 'rules.sch',
              to: 'project:/rules.sch',
              kind: 'sch-include',
            },
          ]
        : [],
      versions: new Map(),
    }) as unknown as Parameters<typeof validateWithSchematron>[0];

  it('expands includes from the bundle', () => {
    const r = validateWithSchematron(bundle(true), enc('<root><item/></root>'));
    expect(r.outcome).toBe('invalid');
    expect(r.diagnostics.some((d) => String(d.params?.['detail']).includes('need id'))).toBe(true);
  });

  it('warns when an include target is missing from the bundle', () => {
    const r = validateWithSchematron(bundle(false), enc('<root><item/></root>'));
    expect(r.diagnostics.some((d) => d.code === 'SCHEMATRON_INCLUDE_FAILED')).toBe(true);
  });
});
