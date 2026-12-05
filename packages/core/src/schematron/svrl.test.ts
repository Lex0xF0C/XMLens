import { describe, expect, it } from 'vitest';
import { checkWellFormedness, parseSchematron, serializeSvrl, validateSchematron } from '../index';

const SCHEMA = `<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron">
  <sch:diagnostics><sch:diagnostic id="d1">hint &amp; more</sch:diagnostic></sch:diagnostics>
  <sch:pattern id="p1">
    <sch:rule id="r1" context="item">
      <sch:assert id="a1" test="@id" role="error" diagnostics="d1">item &lt;needs&gt; "id"</sch:assert>
      <sch:report test="@x">has x</sch:report>
    </sch:rule>
  </sch:pattern>
</sch:schema>`;

function run(instance: string) {
  const parsed = parseSchematron(SCHEMA);
  if (!parsed.ok) throw new Error('schema');
  return validateSchematron(parsed.schema, instance);
}

describe('serializeSvrl', () => {
  it('emits well-formed SVRL with fired rules and findings in order', () => {
    const svrl = serializeSvrl(run('<r><item x="1"/><item id="a"/></r>'), { title: 'T "q"' });
    expect(svrl).toBeDefined();
    expect(checkWellFormedness(svrl ?? '').wellFormed).toBe(true);
    const s = svrl ?? '';
    expect(s).toContain('title="T &quot;q&quot;"');
    expect(s.match(/<svrl:fired-rule/g)).toHaveLength(2);
    expect(s.match(/<svrl:active-pattern/g)).toHaveLength(1);
    const iFired = s.indexOf('<svrl:fired-rule');
    const iFail = s.indexOf('<svrl:failed-assert');
    expect(iFired).toBeLessThan(iFail);
    expect(s).toContain('<svrl:text>item &lt;needs&gt; &quot;id&quot;</svrl:text>');
    expect(s).toContain('diagnostic="d1">hint &amp; more<');
    expect(s).toContain('<svrl:successful-report');
    expect(s).toContain('location="/r/item[1]"');
  });

  it('returns undefined when validation did not run', () => {
    const parsed = parseSchematron(SCHEMA);
    if (!parsed.ok) throw new Error('schema');
    expect(serializeSvrl(validateSchematron(parsed.schema, '<a>'))).toBeUndefined();
  });
});
