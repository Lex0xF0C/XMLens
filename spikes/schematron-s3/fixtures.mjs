// Synthetic rule sets and instances (self-written for the spike; no third-party content).
const NS = 'urn:xmlens:spike:doc';

export const IDS_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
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

export const ABSTRACT_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern abstract="true" id="required">
    <sch:rule context="$elem"><sch:assert test="$attr">Element <sch:name/> is missing a required attribute.</sch:assert></sch:rule>
  </sch:pattern>
  <sch:pattern is-a="required" id="sec-needs-id"><sch:param name="elem" value="d:section"/><sch:param name="attr" value="@eId"/></sch:pattern>
  <sch:pattern is-a="required" id="ref-needs-href"><sch:param name="elem" value="d:ref"/><sch:param name="attr" value="@href"/></sch:pattern>
</sch:schema>`;

// Uses XSLT-only functions (key(), current()). The interpreter must report them, not skip them.
export const XSLT_ONLY_SCH = `<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <sch:ns prefix="d" uri="${NS}"/>
  <sch:pattern id="p"><sch:rule context="d:section"><sch:assert test="count(key('k', @eId)) = 1">dup via key()</sch:assert><sch:assert test="//d:section[@eId = current()/@eId]">via current()</sch:assert></sch:rule></sch:pattern>
</sch:schema>`;

/**
 * Document with `n` sections. Known defects (n >= 10): 3 duplicate eIds (6 failed asserts: both
 * holders each), 2 broken refs, 1 section without heading (report), 1 over-long heading.
 */
export function instance(n) {
  const out = [`<?xml version="1.0" encoding="UTF-8"?>\n<d:doc xmlns:d="${NS}">`];
  for (let i = 0; i < n; i++) {
    const id = i === 3 || i === 4 || i === 5 ? `s${i - 3}` : `s${i}`; // s0,s1,s2 duplicated
    const heading =
      i === 7
        ? ''
        : i === 8
          ? `<d:heading>${'x'.repeat(61)}</d:heading>`
          : `<d:heading>Heading ${i} 日本語</d:heading>`;
    let target = (i * 7) % n;
    if (target >= 3 && target <= 5) target = 0; // s3..s5 are renamed above, keep those refs valid
    const ref = i === 1 || i === 2 ? `<d:ref href="#missing${i}"/>` : `<d:ref href="#s${target}"/>`;
    out.push(`\n  <d:section eId="${id}">${heading}<d:p>text ${i}</d:p>${ref}</d:section>`);
  }
  out.push('\n</d:doc>');
  return out.join('');
}
