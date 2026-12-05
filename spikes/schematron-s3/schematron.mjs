// Spike S3: a Schematron (ISO/IEC 19757-3) interpreter prototype on XMLens' own XPath 1.0 engine
// (`packages/core/src/xpath`). It is spike code: it exists to measure feasibility, size and gaps
// (see docs/adr/0020-schematron-approach-spike-s3.md), and it is NOT imported by the app.
//
// Supported: schema/ns/let/phase, pattern (abstract, is-a + param), rule (abstract, extends, let),
// assert/report (role, flag, id), diagnostics, and message content (value-of, name, text).
// Not supported (reported as diagnostics, never silently ignored): xi:include / sch:include,
// queryBinding other than xslt/xslt1/(absent), XSLT-only XPath functions (current(), key(), document()).
import {
  buildXmlTree,
  evaluateParsed,
  isNodeSet,
  toBoolean,
  toStringValue,
} from './core-bridge.mjs';

const SCH = 'http://purl.oclc.org/dsdl/schematron';
const LIMITS = { maxOps: 50_000_000 };

const kids = (n, local) =>
  n.children.filter(
    (c) =>
      c.kind === 'element' &&
      c.namespaceURI === SCH &&
      (local === undefined || c.localName === local),
  );
const attr = (n, name) => n.attributes.find((a) => a.qname === name)?.value;

/** Parses a Schematron schema into a plain model. Throws `Error` with a message for hard errors. */
export function parseSchema(text) {
  const tree = buildXmlTree(text, 1_000_000);
  const root = tree.document.children.find((c) => c.kind === 'element');
  if (!root || root.namespaceURI !== SCH || root.localName !== 'schema')
    throw new Error('root element is not sch:schema');
  const diagnostics = [];
  const binding = attr(root, 'queryBinding');
  if (binding !== undefined && !/^(xslt1?|xpath)$/i.test(binding)) {
    diagnostics.push({
      code: 'SCH_QUERY_BINDING',
      detail: `queryBinding "${binding}" is not supported (XPath 1.0 only)`,
    });
  }
  const ns = new Map();
  for (const n of kids(root, 'ns')) ns.set(attr(n, 'prefix') ?? '', attr(n, 'uri') ?? '');
  const lets = (n) =>
    kids(n, 'let').map((l) => ({ name: attr(l, 'name'), value: attr(l, 'value') }));
  const diag = new Map();
  for (const d of kids(root, 'diagnostics').flatMap((x) => kids(x, 'diagnostic')))
    diag.set(attr(d, 'id'), d);
  const phases = new Map();
  for (const p of kids(root, 'phase'))
    phases.set(
      attr(p, 'id'),
      kids(p, 'active').map((a) => attr(a, 'pattern')),
    );
  const patterns = kids(root, 'pattern').map((p) => ({
    id: attr(p, 'id'),
    abstract: attr(p, 'abstract') === 'true',
    isA: attr(p, 'is-a'),
    params: kids(p, 'param').map((q) => ({ name: attr(q, 'name'), value: attr(q, 'value') })),
    lets: lets(p),
    rules: kids(p, 'rule').map((r) => ({
      id: attr(r, 'id'),
      context: attr(r, 'context'),
      abstract: attr(r, 'abstract') === 'true',
      extendsRule: kids(r, 'extends').map((e) => attr(e, 'rule')),
      lets: lets(r),
      checks: kids(r)
        .filter((c) => c.localName === 'assert' || c.localName === 'report')
        .map((c) => ({
          kind: c.localName,
          test: attr(c, 'test'),
          role: attr(c, 'role'),
          flag: attr(c, 'flag'),
          id: attr(c, 'id'),
          diagnostics: (attr(c, 'diagnostics') ?? '').split(/\s+/).filter(Boolean),
          node: c,
        })),
    })),
  }));
  if (kids(root, 'include').length > 0)
    diagnostics.push({
      code: 'SCH_INCLUDE',
      detail: 'sch:include is not supported by the prototype',
    });
  return { ns, lets: lets(root), diag, phases, patterns, diagnostics };
}

/** Instantiates `is-a` patterns: textual `$param` substitution, as ISO 19757-3 clause 5.4.9 prescribes. */
function expandAbstract(schema) {
  const byId = new Map(schema.patterns.map((p) => [p.id, p]));
  const out = [];
  for (const p of schema.patterns) {
    if (p.abstract) continue;
    if (p.isA === undefined) {
      out.push(p);
      continue;
    }
    const base = byId.get(p.isA);
    if (!base) throw new Error(`is-a refers to unknown pattern ${p.isA}`);
    const sub = (s) => {
      if (s === undefined) return s;
      let r = s;
      // longest names first so $a does not clobber $ab
      for (const q of [...p.params].sort((a, b) => b.name.length - a.name.length))
        r = r.split(`$${q.name}`).join(q.value);
      return r;
    };
    out.push({
      ...p,
      rules: base.rules.map((r) => ({
        ...r,
        context: sub(r.context),
        lets: r.lets.map((l) => ({ ...l, value: sub(l.value) })),
        checks: r.checks.map((c) => ({ ...c, test: sub(c.test) })),
      })),
    });
  }
  return out;
}

/** Splits an XSLT-style match pattern on top-level `|`. */
function splitUnion(pattern) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const ch of pattern) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(' || ch === '[') depth++;
    else if (ch === ')' || ch === ']') depth--;
    if (ch === '|' && depth === 0 && !quote) {
      parts.push(cur);
      cur = '';
    } else cur += ch;
  }
  parts.push(cur);
  return parts.map((s) => s.trim()).filter(Boolean);
}

function pathOf(node) {
  if (node.kind === 'document') return '/';
  const segs = [];
  for (let n = node; n && n.kind !== 'document'; n = n.parent) {
    if (n.kind === 'attribute') segs.unshift(`@${n.qname}`);
    else if (n.kind === 'element') {
      const same = n.parent
        ? n.parent.children.filter((c) => c.kind === 'element' && c.qname === n.qname)
        : [n];
      segs.unshift(same.length > 1 ? `${n.qname}[${same.indexOf(n) + 1}]` : n.qname);
    } else segs.unshift(n.kind === 'text' ? 'text()' : `${n.kind}()`);
  }
  return `/${segs.join('/')}`;
}

function lineCol(text, offset) {
  let line = 1;
  let last = -1;
  for (let i = text.indexOf('\n'); i !== -1 && i < offset; i = text.indexOf('\n', i + 1)) {
    line++;
    last = i;
  }
  return { line, col: offset - last };
}

/** Runs a parsed schema against an instance document. Returns an SVRL-like result. */
export function validate(schema, instanceText, { phase = '#ALL', maxOps = LIMITS.maxOps } = {}) {
  const tree = buildXmlTree(instanceText, 5_000_000);
  const root = tree.document;
  const limits = { maxOps };
  const nsMap = new Map([['xml', 'http://www.w3.org/XML/1998/namespace'], ...schema.ns]);
  const patterns = expandAbstract(schema);
  const active =
    phase === '#ALL' || phase === undefined ? null : new Set(schema.phases.get(phase) ?? []);
  const failures = [];
  const diagnostics = [...schema.diagnostics];
  let fired = 0;

  const run = (src, node, vars) => {
    globalThis.__xpathVars = vars;
    return evaluateParsed(src, root, node, nsMap, limits);
  };
  const bindLets = (lets, node, vars) => {
    const next = new Map(vars);
    for (const l of lets) next.set(l.name, run(l.value, node, next));
    return next;
  };
  const message = (checkNode, node, vars) => {
    let out = '';
    for (const c of checkNode.children) {
      if (c.kind === 'text') out += c.value;
      else if (c.kind === 'element' && c.namespaceURI === SCH) {
        if (c.localName === 'name')
          out += attr(c, 'path') ? toStringValue(run(attr(c, 'path'), node, vars)) : node.qname;
        else if (c.localName === 'value-of')
          out += toStringValue(run(attr(c, 'select'), node, vars));
        else out += message(c, node, vars);
      }
    }
    return out.replace(/\s+/g, ' ').trim();
  };

  const globals = bindLets(schema.lets, root, new Map());
  for (const pattern of patterns) {
    if (active && !active.has(pattern.id)) continue;
    const patVars = bindLets(pattern.lets, root, globals);
    const claimed = new Set();
    for (const rule of pattern.rules) {
      if (rule.abstract) continue;
      const matched = new Set();
      for (const alt of splitUnion(rule.context)) {
        const src = alt.startsWith('/') ? alt : `//${alt}`;
        const v = run(src, root, patVars);
        if (isNodeSet(v)) for (const n of v) matched.add(n);
      }
      const nodes = [...matched].sort((a, b) => a.order - b.order);
      for (const node of nodes) {
        if (claimed.has(node)) continue; // first matching rule in a pattern wins (ISO 19757-3 §6.5)
        claimed.add(node);
        fired++;
        const vars = bindLets(rule.lets, node, patVars);
        for (const chk of rule.checks) {
          let result;
          try {
            result = toBoolean(run(chk.test, node, vars));
          } catch (e) {
            diagnostics.push({
              code: e.code ?? 'SCH_TEST_ERROR',
              detail: `${chk.test}: ${e.message}`,
              location: pathOf(node),
            });
            continue;
          }
          if ((chk.kind === 'assert' && !result) || (chk.kind === 'report' && result)) {
            const lc = lineCol(instanceText, node.startOffset);
            failures.push({
              kind: chk.kind === 'assert' ? 'failed-assert' : 'successful-report',
              pattern: pattern.id,
              rule: rule.id,
              test: chk.test,
              role: chk.role,
              flag: chk.flag,
              id: chk.id,
              location: pathOf(node),
              ...lc,
              offset: node.startOffset,
              text: message(chk.node, node, vars),
            });
          }
        }
      }
    }
  }
  return { fired, failures, diagnostics };
}
