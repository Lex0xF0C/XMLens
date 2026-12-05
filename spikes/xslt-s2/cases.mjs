// Spike S2 corpus: a small, self-written XSLT 1.0 conformance sample (no third-party fixtures).
// Every case is judged against the XSLT 1.0 / XPath 1.0 specifications, not against any engine.
// `files` holds project files addressed relative to `project:/` (the stylesheet is `main.xsl`,
// the source is `input.xml`); they model what a ResourceBundle snapshot provides.

const XSL = 'xmlns:xsl="http://www.w3.org/1999/XSL/Transform"';
const sheet = (body, extra = '') =>
  `<?xml version="1.0" encoding="UTF-8"?>\n<xsl:stylesheet version="1.0" ${XSL} ${extra}>\n${body}\n</xsl:stylesheet>`;

/** Collapses whitespace between tags and trims, so formatting differences do not fail a case. */
export function normalize(text) {
  return text
    .replace(/<\?xml[^>]*\?>\s*/g, '')
    .replace(/>\s+</g, '><')
    .replace(/\s+/g, ' ')
    .trim();
}

export const cases = [
  {
    id: 'sort-foreach',
    title: 'for-each with numeric sort, CJK text',
    xml: '<r><i n="10">日本語</i><i n="9">b</i><i n="100">c</i></r>',
    xsl: sheet(
      `<xsl:output method="xml" omit-xml-declaration="yes"/><xsl:template match="/"><o><xsl:for-each select="r/i"><xsl:sort select="@n" data-type="number"/><x><xsl:value-of select="."/></x></xsl:for-each></o></xsl:template>`,
    ),
    expect: '<o><x>b</x><x>日本語</x><x>c</x></o>',
  },
  {
    id: 'templates-modes',
    title: 'apply-templates, modes, priorities, built-in rules',
    xml: '<d><p>one</p><q>two</q><p>three</p></d>',
    xsl: sheet(
      `<xsl:output method="text"/>
<xsl:template match="p"><xsl:text>P:</xsl:text><xsl:value-of select="."/><xsl:text>;</xsl:text></xsl:template>
<xsl:template match="p[1]" priority="2"><xsl:text>FIRST:</xsl:text><xsl:value-of select="."/><xsl:text>;</xsl:text></xsl:template>
<xsl:template match="/d"><xsl:apply-templates/><xsl:apply-templates select="q" mode="m"/></xsl:template>
<xsl:template match="q" mode="m"><xsl:text>[Q]</xsl:text></xsl:template>`,
    ),
    expect: 'FIRST:one;two' + 'P:three;[Q]',
  },
  {
    id: 'key-generate-id',
    title: 'xsl:key, key(), generate-id() equality (Muenchian grouping)',
    xml: '<l><e g="a">1</e><e g="b">2</e><e g="a">3</e></l>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:key name="k" match="e" use="@g"/>
<xsl:template match="/l"><xsl:for-each select="e[generate-id()=generate-id(key('k',@g)[1])]"><xsl:value-of select="@g"/>=<xsl:value-of select="count(key('k',@g))"/>;</xsl:for-each></xsl:template>`,
    ),
    expect: 'a=2;b=1;',
  },
  {
    id: 'number-format',
    title: 'xsl:number and format-number with decimal-format',
    xml: '<l><i/><i/><i/></l>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:decimal-format name="eu" decimal-separator="," grouping-separator="."/>
<xsl:template match="/l"><xsl:for-each select="i"><xsl:number format="I"/>.</xsl:for-each>|<xsl:value-of select="format-number(1234567.891,'#,##0.00')"/>|<xsl:value-of select="format-number(1234567.891,'#.##0,00','eu')"/></xsl:template>`,
    ),
    expect: 'I.II.III.|1,234,567.89|1.234.567,89',
  },
  {
    id: 'recursion-params',
    title: 'call-template recursion with params and variables',
    xml: '<x/>',
    xsl: sheet(
      `<xsl:output method="text"/>
<xsl:template name="fact"><xsl:param name="n"/><xsl:choose><xsl:when test="$n &lt;= 1">1</xsl:when><xsl:otherwise><xsl:variable name="r"><xsl:call-template name="fact"><xsl:with-param name="n" select="$n - 1"/></xsl:call-template></xsl:variable><xsl:value-of select="$n * $r"/></xsl:otherwise></xsl:choose></xsl:template>
<xsl:template match="/"><xsl:call-template name="fact"><xsl:with-param name="n" select="$start"/></xsl:call-template></xsl:template><xsl:param name="start" select="3"/>`,
    ),
    params: { start: '6' },
    expect: '720',
  },
  {
    id: 'string-functions',
    title: 'XPath 1.0 string functions with CJK',
    xml: '<s>  a-b  日本語  </s>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template match="/s"><xsl:value-of select="concat('[',normalize-space(.),']',translate('abc','ab','AB'),substring-before('x=y','='),string-length('日本語'),substring('12345',2,3))"/></xsl:template>`,
    ),
    expect: '[a-b 日本語]ABcx3234',
  },
  {
    id: 'output-html',
    title: 'output method html (void elements, no self-closing)',
    xml: '<x/>',
    xsl: sheet(
      `<xsl:output method="html"/><xsl:template match="/"><html><head><title>t</title></head><body><br/><p>a &amp; b</p></body></html></xsl:template>`,
    ),
    expectMatch: /<br>/,
    expectNotMatch: /<br\s*\/>/,
  },
  {
    id: 'copy-namespaces',
    title: 'copy-of, xsl:element/attribute, attribute-set, namespaces',
    xml: '<a xmlns:p="urn:p"><p:b c="1">t</p:b></a>',
    xsl: sheet(
      `<xsl:output method="xml" omit-xml-declaration="yes"/><xsl:attribute-set name="as"><xsl:attribute name="z">9</xsl:attribute></xsl:attribute-set>
<xsl:template match="/"><xsl:element name="out" use-attribute-sets="as"><xsl:copy-of select="a/*"/></xsl:element></xsl:template>`,
    ),
    expectMatch: /<out z="9"><p:b xmlns:p="urn:p" c="1">t<\/p:b><\/out>/,
  },
  {
    id: 'strip-space',
    title: 'xsl:strip-space / preserve-space',
    xml: '<a>\n  <b> x </b>\n  <c xml:space="preserve"> y </c>\n</a>',
    xsl: sheet(
      `<xsl:output method="xml" omit-xml-declaration="yes"/><xsl:strip-space elements="*"/><xsl:preserve-space elements="c"/><xsl:template match="/"><xsl:copy-of select="a"/></xsl:template>`,
    ),
    expectMatch: /^<a><b> x <\/b><c[^>]*> y <\/c><\/a>$/,
  },
  {
    id: 'exslt-node-set',
    title: 'EXSLT exsl:node-set (common extension)',
    xml: '<x/>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template match="/"><xsl:variable name="t"><i>1</i><i>2</i></xsl:variable><xsl:value-of select="count(exsl:node-set($t)/i)"/></xsl:template>`,
      'xmlns:exsl="http://exslt.org/common" extension-element-prefixes="exsl"',
    ),
    expect: '2',
    optional: true,
  },
  {
    id: 'include-import',
    title: 'xsl:include / xsl:import resolved from the ResourceBundle',
    xml: '<x/>',
    files: {
      'lib/common.xsl': sheet(`<xsl:template name="hi">common</xsl:template>`),
      'lib/over.xsl': sheet(`<xsl:template match="/">imported-root</xsl:template>`),
    },
    xsl: sheet(
      `<xsl:import href="lib/over.xsl"/><xsl:output method="text"/><xsl:include href="lib/common.xsl"/>
<xsl:template match="/"><xsl:call-template name="hi"/>+local</xsl:template>`,
    ),
    expect: 'common+local',
  },
  {
    id: 'document-fn',
    title: "document('data.xml') served from the ResourceBundle",
    xml: '<x/>',
    files: { 'data.xml': '<d><v>from-bundle</v></d>' },
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template match="/"><xsl:value-of select="document('data.xml')/d/v"/></xsl:template>`,
    ),
    expect: 'from-bundle',
  },
  {
    id: 'message',
    title: 'xsl:message is captured as a diagnostic; terminate="yes" stops',
    xml: '<x/>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template match="/">a<xsl:message>note-1</xsl:message>b<xsl:message terminate="yes">stop-here</xsl:message>c</xsl:template>`,
    ),
    expectMessages: ['note-1', 'stop-here'],
    expectError: true,
  },
  {
    id: 'bad-stylesheet',
    title: 'ill-formed stylesheet yields a located error, not a crash',
    xml: '<x/>',
    xsl: '<xsl:stylesheet version="1.0" xmlns:xsl="http://www.w3.org/1999/XSL/Transform"><xsl:template match="/"><oops></xsl:template></xsl:stylesheet>',
    expectError: true,
  },
  {
    id: 'unknown-instruction',
    title: 'unknown xsl: instruction is an error',
    xml: '<x/>',
    xsl: sheet(`<xsl:template match="/"><xsl:nonsense/></xsl:template>`),
    expectError: true,
  },
  {
    id: 'sec-document-file',
    errorOk: true,
    title: "SECURITY: document('file:///etc/passwd') must not read host files",
    xml: '<x/>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template match="/">[<xsl:value-of select="document('file:///etc/passwd')"/>]</xsl:template>`,
    ),
    // Pass = the output contains no passwd content ("root:"); an error is also a pass.
    expectNotMatch: /root:/,
  },
  {
    id: 'sec-document-http',
    errorOk: true,
    title: "SECURITY: document('http://…') must not trigger a network request",
    xml: '<x/>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template match="/">[<xsl:value-of select="document('http://spike-s2.invalid/x.xml')"/>]</xsl:template>`,
    ),
    expectNoNetwork: true,
  },
  {
    id: 'sec-xxe-source',
    errorOk: true,
    title: 'SECURITY: external entity in the source document is not expanded',
    xml: '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><x>&e;</x>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template match="/">[<xsl:value-of select="."/>]</xsl:template>`,
    ),
    expectNotMatch: /root:/,
  },
  {
    id: 'sec-billion-laughs',
    title: 'SECURITY: entity amplification in the source is stopped',
    xml: `<?xml version="1.0"?><!DOCTYPE l [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;"><!ENTITY c "&b;&b;&b;&b;&b;&b;&b;&b;&b;&b;"><!ENTITY d "&c;&c;&c;&c;&c;&c;&c;&c;&c;&c;"><!ENTITY e "&d;&d;&d;&d;&d;&d;&d;&d;&d;&d;"><!ENTITY f "&e;&e;&e;&e;&e;&e;&e;&e;&e;&e;"><!ENTITY g "&f;&f;&f;&f;&f;&f;&f;&f;&f;&f;"><!ENTITY h "&g;&g;&g;&g;&g;&g;&g;&g;&g;&g;">]><l>&h;</l>`,
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template match="/"><xsl:value-of select="string-length(.)"/></xsl:template>`,
    ),
    // Pass = an error, or a length far below the 10^9 expansion.
    errorOk: true,
    expectSmallOrError: 1_000_000,
  },
  {
    id: 'limit-recursion',
    title: 'LIMIT: unbounded template recursion ends with an error, not a hang/crash',
    xml: '<x/>',
    xsl: sheet(
      `<xsl:output method="text"/><xsl:template name="r"><xsl:param name="n" select="0"/><xsl:call-template name="r"><xsl:with-param name="n" select="$n + 1"/></xsl:call-template></xsl:template><xsl:template match="/"><xsl:call-template name="r"/></xsl:template>`,
    ),
    expectError: true,
  },
];

/** Synthetic large source for the performance run: `n` records of ~120 bytes. */
export function largeSource(n) {
  const parts = ['<?xml version="1.0" encoding="UTF-8"?><root>'];
  for (let i = 0; i < n; i++) {
    parts.push(
      `<rec id="r${i}" g="${i % 50}"><name>Record ${i} 日本語</name><val>${(i * 7) % 1000}</val></rec>`,
    );
  }
  parts.push('</root>');
  return parts.join('');
}

/** Grouping with xsl:key (the classic Muenchian idiom): exercises key() and generate-id(). */
export const PERF_KEY_XSL = sheet(
  `<xsl:output method="xml" omit-xml-declaration="yes"/><xsl:key name="g" match="rec" use="@g"/>
<xsl:template match="/root"><out><xsl:for-each select="rec[generate-id()=generate-id(key('g',@g)[1])]"><xsl:sort select="@g" data-type="number"/><grp g="{@g}" n="{count(key('g',@g))}" sum="{sum(key('g',@g)/val)}"/></xsl:for-each></out></xsl:template>`,
);

/** Plain per-record template rewrite: no keys, linear work. */
export const PERF_SIMPLE_XSL = sheet(
  `<xsl:output method="xml" omit-xml-declaration="yes"/>
<xsl:template match="/root"><out><xsl:apply-templates select="rec"/></out></xsl:template>
<xsl:template match="rec"><r id="{@id}" v="{val * 2}"><xsl:value-of select="concat(name,'!')"/></r></xsl:template>`,
);

/** Performance runs: [id, stylesheet, records]. Each is run in isolation with a timeout. */
export const PERF_RUNS = [
  ['simple-1k', PERF_SIMPLE_XSL, 1000],
  ['simple-20k', PERF_SIMPLE_XSL, 20000],
  ['simple-100k', PERF_SIMPLE_XSL, 100000],
  ['key-1k', PERF_KEY_XSL, 1000],
  ['key-5k', PERF_KEY_XSL, 5000],
  ['key-20k', PERF_KEY_XSL, 20000],
];
