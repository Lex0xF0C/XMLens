// libxslt-wasm builds (MIT) behind the spike adapter.
//
// Adapter policy (what a production `XsltEngine` in packages/workers would have to do):
//  1. `globalThis.fetch` is replaced BEFORE the module loads: the package resolves xsl:include,
//     xsl:import and document() through `fetch` (JSPI). The replacement serves only bytes from the
//     ResourceBundle snapshot and refuses everything else (`refused`). Without it, http(s) URLs
//     reach the network; set `?noguard=1` in the harness to observe that (CSP still applies).
//  2. libxslt has no structured diagnostics. xsl:message text, compile errors and runtime errors all
//     go to stderr, so console output is captured per transform; lines containing "error" turn the
//     run into a failure (libxslt otherwise keeps going after e.g. an unknown xsl: instruction).
//  3. EXSLT modules are registered explicitly.
export function makeLibxsltEngine(name, loadPkg, loadExslt, { guard = true } = {}) {
  let pkg;
  let current = null;
  /** Console hook installed before the module loads (the glue binds console.* at load time). */
  const sink = { lines: null };
  for (const k of ['log', 'error', 'warn', 'info', 'debug']) {
    const orig = console[k].bind(console);
    console[k] = (...a) => (sink.lines !== null ? sink.lines.push(a.join(' ')) : orig(...a));
  }
  const realFetch = globalThis.fetch?.bind(globalThis);
  return {
    name,
    async init() {
      if (guard) {
        globalThis.fetch = async (input, ...rest) => {
          const url = typeof input === 'string' ? input : (input.url ?? String(input));
          if (current === null) return realFetch(input, ...rest); // module/wasm loading only
          const bytes = current.files.get(url);
          if (bytes !== undefined) return new Response(bytes, { status: 200 });
          current.refused.push(url);
          return new Response('not in ResourceBundle', { status: 404 });
        };
      }
      pkg = await loadPkg();
      const exslt = await loadExslt();
      for (const m of ['common', 'math', 'sets', 'strings', 'dates']) {
        try {
          exslt.registerModule(m);
        } catch {
          /* module name unsupported in this build */
        }
      }
    },
    async transform(job) {
      current = job;
      const lines = [];
      sink.lines = lines;
      const { XmlDocument, XsltStylesheet } = pkg;
      const enc = new TextEncoder();
      let doc;
      let sheet;
      let res;
      try {
        doc = await XmlDocument.from(enc.encode(job.xml), { url: 'project:/input.xml' });
        sheet = await XsltStylesheet.from(enc.encode(job.xsl), { url: 'project:/main.xsl' });
        res = await sheet.apply(doc, job.params);
        const output = sheet.applyToString(res);
        for (const l of lines) job.log(l);
        if (lines.some((l) => /error/i.test(l))) throw new Error(lines.join(' | ').slice(0, 200));
        return { output };
      } catch (e) {
        for (const l of lines) job.log(l);
        throw e;
      } finally {
        sink.lines = null;
        res?.delete?.();
        sheet?.delete?.();
        doc?.delete?.();
        current = null;
      }
    },
  };
}
