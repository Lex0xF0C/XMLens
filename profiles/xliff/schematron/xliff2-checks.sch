<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <sch:title>XMLens checks for XLIFF 2.x documents</sch:title>
  <sch:ns prefix="x" uri="urn:oasis:names:tc:xliff:document:2.0"/>
  <sch:pattern id="xliff2-structure">
    <sch:rule context="x:xliff">
      <sch:assert test="@version" role="error">The xliff element needs a version attribute.</sch:assert>
      <sch:assert test="@srcLang" role="error">The xliff element needs a srcLang attribute.</sch:assert>
    </sch:rule>
    <sch:rule context="x:file">
      <sch:assert test="@id" role="error">A file element needs an id attribute.</sch:assert>
    </sch:rule>
    <sch:rule context="x:unit">
      <sch:let name="id" value="@id"/>
      <sch:assert test="@id" role="error">A unit element needs an id attribute.</sch:assert>
      <sch:assert test="count(ancestor::x:file[1]//x:unit[@id = $id]) = 1" role="error">unit id "<sch:value-of select="$id"/>" is used more than once in its file.</sch:assert>
    </sch:rule>
    <sch:rule context="x:segment">
      <sch:assert test="x:source" role="error">A segment element needs a source child.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>
