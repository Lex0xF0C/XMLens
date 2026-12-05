<?xml version="1.0" encoding="UTF-8"?>
<sch:schema xmlns:sch="http://purl.oclc.org/dsdl/schematron" queryBinding="xslt">
  <sch:title>XMLens checks for XLIFF 1.2 documents</sch:title>
  <sch:ns prefix="x" uri="urn:oasis:names:tc:xliff:document:1.2"/>
  <sch:pattern id="xliff12-structure">
    <sch:rule context="x:xliff">
      <sch:assert test="@version = '1.2'" role="error">The version attribute of xliff should be "1.2".</sch:assert>
    </sch:rule>
    <sch:rule context="x:file">
      <sch:assert test="@original" role="error">A file element needs an original attribute.</sch:assert>
      <sch:assert test="@source-language" role="error">A file element needs a source-language attribute.</sch:assert>
      <sch:assert test="@datatype" role="error">A file element needs a datatype attribute.</sch:assert>
    </sch:rule>
    <sch:rule context="x:trans-unit">
      <sch:let name="id" value="@id"/>
      <sch:assert test="@id" role="error">A trans-unit element needs an id attribute.</sch:assert>
      <sch:assert test="x:source" role="error">A trans-unit element needs a source child.</sch:assert>
      <sch:assert test="count(ancestor::x:file[1]//x:trans-unit[@id = $id]) = 1" role="error">trans-unit id "<sch:value-of select="$id"/>" is used more than once in its file.</sch:assert>
    </sch:rule>
  </sch:pattern>
</sch:schema>
