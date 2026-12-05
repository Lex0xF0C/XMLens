<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <sch:title>XMLens checks for LegalRuleML documents</sch:title>
  <sch:ns prefix="lrml" uri="http://docs.oasis-open.org/legalruleml/ns/v1.0/"/>
  <sch:pattern id="lrml-root">
    <sch:rule context="/*">
      <sch:assert test="local-name() = 'LegalRuleML'" role="warning">The root element is expected to be LegalRuleML.</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="lrml-identifiers">
    <sch:rule context="lrml:*[@xml:id]">
      <sch:let name="id" value="@xml:id"/>
      <sch:assert test="count(//lrml:*[@xml:id = $id]) = 1" role="error">xml:id "<sch:value-of select="$id"/>" is used more than once.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>
