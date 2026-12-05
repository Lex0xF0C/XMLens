<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <sch:title>XMLens checks for Akoma Ntoso (LegalDocML) documents</sch:title>
  <sch:ns prefix="akn" uri="http://docs.oasis-open.org/legaldocml/ns/akn/3.0"/>
  <sch:pattern id="akn-identifiers">
    <sch:rule context="akn:*[@eId]">
      <sch:let name="id" value="@eId"/>
      <sch:assert test="count(//akn:*[@eId = $id]) = 1" role="error">eId "<sch:value-of select="$id"/>" is used more than once.</sch:assert>
    </sch:rule>
    <sch:rule context="akn:*[@wId]">
      <sch:let name="wid" value="@wId"/>
      <sch:assert test="count(//akn:*[@wId = $wid]) = 1" role="error">wId "<sch:value-of select="$wid"/>" is used more than once.</sch:assert>
    </sch:rule>
  </sch:pattern>
  <sch:pattern id="akn-internal-references">
    <sch:rule context="akn:ref[starts-with(@href, '#')]">
      <sch:let name="target" value="substring(@href, 2)"/>
      <sch:assert test="//akn:*[@eId = $target or @wId = $target or @GUID = $target]" role="warning">The reference "<sch:value-of select="@href"/>" does not point to an eId, wId, or GUID in this document.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>
