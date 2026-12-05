import { describe, expect, it } from 'vitest';
import { expandSchematronIncludes, parseSchematron, validateSchematron } from '../index';

const NS = 'xmlns:sch="http://purl.oclc.org/dsdl/schematron"';

function loaderFor(files: Record<string, string>) {
  return (href: string, from: string) => {
    const key = `${from.split('/').slice(0, -1).join('/')}/${href}`.replace(/^\//, '');
    const text = files[key] ?? files[href];
    return text === undefined ? undefined : { key, text };
  };
}

describe('expandSchematronIncludes', () => {
  it('replaces includes with the referenced root element and validates', () => {
    const files = {
      'p.sch': `<?xml version="1.0"?>\n<sch:pattern ${NS}><sch:rule context="item"><sch:assert test="@id">need id</sch:assert></sch:rule></sch:pattern>`,
    };
    const main = `<sch:schema ${NS}><sch:include href="p.sch"/></sch:schema>`;
    const r = expandSchematronIncludes(main, 'main.sch', loaderFor(files));
    expect(r.diagnostics).toEqual([]);
    const parsed = parseSchematron(r.text);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.schema.hasUnsupportedIncludes).toBe(false);
    const res = validateSchematron(parsed.schema, '<root><item/></root>');
    expect(res.ok && res.findings.length).toBe(1);
  });

  it('carries in-scope prefixes onto the included element and handles nesting', () => {
    const files = {
      'a.sch': `<sch:pattern ${NS}><sch:include href="b.sch"/></sch:pattern>`,
      'b.sch': `<sch:rule ${NS} context="x:item"><sch:assert test="@id">need id</sch:assert></sch:rule>`,
    };
    const main = `<sch:schema ${NS} xmlns:x="urn:x"><sch:ns prefix="x" uri="urn:x"/><sch:include href="a.sch"/></sch:schema>`;
    const r = expandSchematronIncludes(main, 'main.sch', loaderFor(files));
    expect(r.diagnostics).toEqual([]);
    expect(r.text).toContain('xmlns:x="urn:x"');
    const parsed = parseSchematron(r.text);
    expect(parsed.ok).toBe(true);
  });

  it('reports missing targets, cycles, fragments, and depth without throwing', () => {
    const files = {
      'loop.sch': `<sch:pattern ${NS}><sch:include href="loop.sch"/></sch:pattern>`,
      'bad.sch': '<sch:pattern',
    };
    const wrap = (href: string) => `<sch:schema ${NS}><sch:include href="${href}"/></sch:schema>`;
    const run = (href: string) =>
      expandSchematronIncludes(wrap(href), 'main.sch', loaderFor(files));
    expect(run('none.sch').diagnostics[0]?.params?.['detail']).toMatch(/not found/);
    expect(run('loop.sch').diagnostics[0]?.params?.['detail']).toMatch(/cycle/);
    expect(run('x.sch#id').diagnostics[0]?.params?.['detail']).toMatch(/Fragment/);
    expect(run('bad.sch').diagnostics[0]?.params?.['detail']).toMatch(/well-formed/);
    const deep = expandSchematronIncludes(wrap('loop.sch'), 'main.sch', loaderFor(files), {
      maxDepth: 0,
    });
    expect(deep.diagnostics[0]?.params?.['detail']).toMatch(/depth/);
    // The element stays so the parser still flags it as an unsupported include.
    const parsed = parseSchematron(run('none.sch').text);
    expect(parsed.ok && parsed.schema.hasUnsupportedIncludes).toBe(true);
  });
});
