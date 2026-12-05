<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <sch:title>XMLens checks for CVRF 1.2 documents</sch:title>
  <sch:ns prefix="cvrf" uri="http://docs.oasis-open.org/csaf/ns/csaf-cvrf/v1.2/cvrf"/>
  <sch:ns prefix="vuln" uri="http://docs.oasis-open.org/csaf/ns/csaf-cvrf/v1.2/vuln"/>
  <sch:pattern id="cvrf-root">
    <sch:rule context="cvrf:cvrfdoc">
      <sch:assert test="cvrf:DocumentTitle" role="error">cvrfdoc needs a DocumentTitle child.</sch:assert>
      <sch:assert test="cvrf:DocumentType" role="error">cvrfdoc needs a DocumentType child.</sch:assert>
      <sch:assert test="cvrf:DocumentPublisher" role="error">cvrfdoc needs a DocumentPublisher child.</sch:assert>
      <sch:assert test="cvrf:DocumentTracking" role="error">cvrfdoc needs a DocumentTracking child.</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="cvrf-vulnerabilities">
    <sch:rule context="vuln:Vulnerability">
      <sch:assert test="@Ordinal" role="error">A Vulnerability element needs an Ordinal attribute.</sch:assert>
      <sch:let name="ord" value="@Ordinal"/>
      <sch:assert test="count(//vuln:Vulnerability[@Ordinal = $ord]) = 1" role="error">Vulnerability Ordinal "<sch:value-of select="$ord"/>" is used more than once.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>
