<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <sch:title>Sample rule: items must not be empty</sch:title>
  <sch:pattern id="items-not-empty">
    <sch:rule context="item">
      <sch:assert test="normalize-space(.) != ''" role="error">An item must not be empty.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>
