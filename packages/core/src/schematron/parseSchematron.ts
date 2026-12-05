import { checkWellFormedness, type Diagnostic } from '../wellFormedness';
import { compileKeyDefinitions, type XPathKeyDefinition } from '../xpath/keyIndex';
import { buildXmlTree, type XNode } from '../xpath/xmlTree';
import { XPathError } from '../xpath/xpath1Parser';
import { LineIndex } from './sourceLocation';
import {
  SCHEMATRON_DIAGNOSTIC_KEYS,
  SCHEMATRON_NAMESPACE,
  type ParseSchematronOptions,
  type ParseSchematronResult,
  type SchematronCheck,
  type SchematronDiagnosticDef,
  type SchematronEngineDiagnostic,
  type SchematronLet,
  type SchematronMessagePart,
  type SchematronParam,
  type SchematronPattern,
  type SchematronPhase,
  type SchematronRule,
} from './types';

const XINCLUDE_NAMESPACE = 'http://www.w3.org/2001/XInclude';
const XSLT_NAMESPACE = 'http://www.w3.org/1999/XSL/Transform';
const DEFAULT_SCHEMA_MAX_NODES = 200_000;

function childElements(node: XNode, ns: string, localName?: string): XNode[] {
  return node.children.filter(
    (c) =>
      c.kind === 'element' &&
      c.namespaceURI === ns &&
      (localName === undefined || c.localName === localName),
  );
}

function getAttr(node: XNode, qname: string): string | undefined {
  return node.attributes.find((a) => a.qname === qname)?.value;
}

function mapWellFormednessToEngine(diags: readonly Diagnostic[]): SchematronEngineDiagnostic[] {
  return diags.map((d) => ({
    severity: d.severity,
    code: d.code,
    messageKey: d.messageKey,
    ...(d.params !== undefined ? { params: d.params } : {}),
    detail:
      typeof d.params?.detail === 'string'
        ? d.params.detail
        : d.messageKey,
    ...(d.range !== undefined ? { range: d.range } : {}),
  }));
}

function collectMessageParts(
  container: XNode,
  lines: LineIndex,
  diagnostics: SchematronEngineDiagnostic[],
): SchematronMessagePart[] {
  const parts: SchematronMessagePart[] = [];
  for (const c of container.children) {
    if (c.kind === 'text') {
      parts.push({ kind: 'text', text: c.value });
      continue;
    }
    if (c.kind !== 'element' || c.namespaceURI !== SCHEMATRON_NAMESPACE) {
      continue;
    }
    if (c.localName === 'name') {
      const path = getAttr(c, 'path');
      const range = lines.rangeAt(c.startOffset);
      if (path !== undefined && path.trim().length === 0) {
        diagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_INVALID_ATTRIBUTE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail: 'Empty @path attribute on <sch:name>' },
          detail: 'Empty @path attribute on <sch:name>',
          range,
        });
        parts.push({ kind: 'name', range });
      } else {
        parts.push({
          kind: 'name',
          ...(path !== undefined ? { path } : {}),
          range,
        });
      }
    } else if (c.localName === 'value-of') {
      const select = getAttr(c, 'select');
      const range = lines.rangeAt(c.startOffset);
      if (select === undefined || select.trim().length === 0) {
        diagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_MISSING_ATTRIBUTE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail: '<sch:value-of> is missing a non-empty @select attribute' },
          detail: '<sch:value-of> is missing a non-empty @select attribute',
          range,
        });
      } else {
        parts.push({ kind: 'value-of', select, range });
      }
    } else {
      parts.push(...collectMessageParts(c, lines, diagnostics));
    }
  }
  return parts;
}

/**
 * Parses an ISO/IEC 19757-3 Schematron XML document into an immutable schema representation.
 * Pure and DOM-free; never throws on malformed XML or unsupported schema constructs, returning
 * typed failure reasons or structured diagnostics instead.
 */
export function parseSchematron(
  schemaText: string,
  options?: ParseSchematronOptions,
): ParseSchematronResult {
  if (schemaText.trim().length === 0) {
    const detail = 'Schematron document is empty.';
    return {
      ok: false,
      reason: 'empty-document',
      diagnostics: [
        {
          severity: 'error',
          code: 'SCHEMATRON_EMPTY_SCHEMA',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.EMPTY_DOCUMENT,
          detail,
          range: { line: 1, column: 1, offset: 0 },
        },
      ],
    };
  }

  const wf = checkWellFormedness(
    schemaText,
    options?.assumedEncoding !== undefined
      ? { assumedEncoding: options.assumedEncoding }
      : undefined,
  );
  if (!wf.wellFormed) {
    return {
      ok: false,
      reason: 'not-well-formed',
      wellFormedness: wf.diagnostics,
      diagnostics: mapWellFormednessToEngine(wf.diagnostics),
    };
  }

  const maxNodes = Math.max(1, options?.maxNodes ?? DEFAULT_SCHEMA_MAX_NODES);
  const tree = buildXmlTree(schemaText, maxNodes);
  if (tree.truncated) {
    const detail = `Schema exceeds node limit (${maxNodes} nodes)`;
    return {
      ok: false,
      reason: 'limit',
      diagnostics: [
        {
          severity: 'error',
          code: 'SCHEMATRON_SCHEMA_LIMIT',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.LIMIT_REACHED,
          params: { detail },
          detail,
        },
      ],
    };
  }

  const lines = new LineIndex(schemaText);
  const root = tree.document.children.find((c) => c.kind === 'element');
  if (!root || root.namespaceURI !== SCHEMATRON_NAMESPACE || root.localName !== 'schema') {
    const got = root
      ? `<${root.qname}> (${root.namespaceURI || 'no namespace'})`
      : 'no root element';
    const detail = `Expected root element <sch:schema> in namespace "${SCHEMATRON_NAMESPACE}", got ${got}`;
    return {
      ok: false,
      reason: 'invalid-schema',
      diagnostics: [
        {
          severity: 'error',
          code: 'SCHEMATRON_UNEXPECTED_ROOT',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range: lines.rangeAt(root?.startOffset ?? 0),
        },
      ],
    };
  }

  const schemaDiagnostics: SchematronEngineDiagnostic[] = mapWellFormednessToEngine(
    wf.diagnostics.filter((d) => d.severity !== 'error'),
  );

  // Check queryBinding (only absent / xslt / xslt1 / xpath are supported).
  const rawQueryBinding = getAttr(root, 'queryBinding');
  const queryBinding = rawQueryBinding?.trim();
  const queryBindingSupported =
    queryBinding === undefined || /^(xslt1?|xpath)$/i.test(queryBinding);
  if (!queryBindingSupported) {
    const detail = `Schematron queryBinding "${queryBinding}" is not supported (XPath 1.0 bindings only)`;
    schemaDiagnostics.push({
      severity: 'error',
      code: 'SCHEMATRON_UNSUPPORTED_QUERY_BINDING',
      messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.UNSUPPORTED_QUERY_BINDING,
      params: { queryBinding: queryBinding ?? '' },
      detail,
      range: lines.rangeAt(root.startOffset),
    });
  }

  // Scan the full schema tree for unsupported <sch:include> and <xi:include> elements.
  let hasUnsupportedIncludes = false;
  const includeStack: XNode[] = [root];
  while (includeStack.length > 0) {
    const cur = includeStack.pop();
    if (!cur) {
      break;
    }
    if (
      (cur.namespaceURI === SCHEMATRON_NAMESPACE && cur.localName === 'include') ||
      (cur.namespaceURI === XINCLUDE_NAMESPACE && cur.localName === 'include')
    ) {
      hasUnsupportedIncludes = true;
      const elName = cur.qname || cur.localName;
      const detail = `<${elName}> include elements are not supported and were ignored`;
      schemaDiagnostics.push({
        severity: 'warning',
        code: 'SCHEMATRON_UNSUPPORTED_INCLUDE',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.UNSUPPORTED_INCLUDE,
        params: { element: elName },
        detail,
        range: lines.rangeAt(cur.startOffset),
      });
    }
    for (let i = cur.children.length - 1; i >= 0; i -= 1) {
      const child = cur.children[i];
      if (child?.kind === 'element') {
        includeStack.push(child);
      }
    }
  }

  // Title (optional).
  const titleNode = childElements(root, SCHEMATRON_NAMESPACE, 'title')[0];
  const title = titleNode
    ? titleNode.children
        .filter((c) => c.kind === 'text')
        .map((c) => c.value)
        .join('')
        .replace(/\s+/g, ' ')
        .trim()
    : undefined;

  // Namespace bindings (<sch:ns>).
  const namespaces = new Map<string, string>();
  for (const nsNode of childElements(root, SCHEMATRON_NAMESPACE, 'ns')) {
    const prefix = getAttr(nsNode, 'prefix');
    const uri = getAttr(nsNode, 'uri');
    const range = lines.rangeAt(nsNode.startOffset);
    if (prefix === undefined || prefix.length === 0 || uri === undefined) {
      const detail = '<sch:ns> requires non-empty @prefix and @uri attributes';
      schemaDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_MISSING_ATTRIBUTE',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range,
      });
      continue;
    }
    if (prefix === 'xml') {
      continue;
    }
    namespaces.set(prefix, uri);
  }

  // Optional XSLT <xsl:key> declarations (supported under default/xslt/xslt1 queryBinding).
  const keys: XPathKeyDefinition[] = [];
  const isPureXPathBinding = queryBinding !== undefined && /^xpath$/i.test(queryBinding);
  for (const keyNode of childElements(root, XSLT_NAMESPACE, 'key')) {
    const range = lines.rangeAt(keyNode.startOffset);
    if (isPureXPathBinding) {
      const detail = '<xsl:key> is not supported under queryBinding="xpath" and was ignored';
      schemaDiagnostics.push({
        severity: 'warning',
        code: 'SCHEMATRON_UNSUPPORTED_XSL_KEY',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range,
      });
      continue;
    }
    const name = getAttr(keyNode, 'name');
    const match = getAttr(keyNode, 'match');
    const use = getAttr(keyNode, 'use');
    if (!name || match === undefined || use === undefined) {
      const detail = '<xsl:key> requires @name, @match, and @use attributes';
      schemaDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_INVALID_KEY',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range,
      });
      continue;
    }
    try {
      compileKeyDefinitions([{ name, match, use }]);
      keys.push({ name, match, use });
    } catch (err) {
      const detail =
        err instanceof XPathError ? err.message : `Invalid <xsl:key> "${name}": ${String(err)}`;
      schemaDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_INVALID_KEY',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range,
      });
    }
  }

  const parseLets = (parent: XNode): SchematronLet[] => {
    const out: SchematronLet[] = [];
    for (const l of childElements(parent, SCHEMATRON_NAMESPACE, 'let')) {
      const name = getAttr(l, 'name')?.trim();
      const value = getAttr(l, 'value');
      const range = lines.rangeAt(l.startOffset);
      if (!name || name.includes(':') || /\s/.test(name)) {
        const detail = `<sch:let> requires an unprefixed NCName @name attribute`;
        schemaDiagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_INVALID_LET',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range,
        });
        continue;
      }
      if (value === undefined || value.trim().length === 0) {
        const detail = `<sch:let name="${name}"> is missing a non-empty @value attribute`;
        schemaDiagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_MISSING_ATTRIBUTE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range,
        });
        continue;
      }
      out.push({ name, value, range });
    }
    return out;
  };

  // Diagnostics catalog (<sch:diagnostics>/<sch:diagnostic>).
  const diagnosticsById = new Map<string, SchematronDiagnosticDef>();
  for (const diagGroup of childElements(root, SCHEMATRON_NAMESPACE, 'diagnostics')) {
    for (const d of childElements(diagGroup, SCHEMATRON_NAMESPACE, 'diagnostic')) {
      const id = getAttr(d, 'id')?.trim();
      const range = lines.rangeAt(d.startOffset);
      if (!id) {
        const detail = '<sch:diagnostic> is missing a non-empty @id attribute';
        schemaDiagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_MISSING_ATTRIBUTE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range,
        });
        continue;
      }
      if (diagnosticsById.has(id)) {
        const detail = `Duplicate <sch:diagnostic id="${id}"> declaration`;
        schemaDiagnostics.push({
          severity: 'warning',
          code: 'SCHEMATRON_DUPLICATE_DIAGNOSTIC',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range,
        });
      }
      diagnosticsById.set(id, {
        id,
        message: collectMessageParts(d, lines, schemaDiagnostics),
        range,
      });
    }
  }

  // Phases (<sch:phase>).
  const phases = new Map<string, SchematronPhase>();
  for (const p of childElements(root, SCHEMATRON_NAMESPACE, 'phase')) {
    const id = getAttr(p, 'id')?.trim();
    const range = lines.rangeAt(p.startOffset);
    if (!id) {
      const detail = '<sch:phase> is missing a non-empty @id attribute';
      schemaDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_MISSING_ATTRIBUTE',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range,
      });
      continue;
    }
    if (id === '#ALL' || id === '#DEFAULT') {
      const detail = `<sch:phase id="${id}"> uses a reserved phase identifier`;
      schemaDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_INVALID_PHASE',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range,
      });
      continue;
    }
    const activePatterns: string[] = [];
    for (const a of childElements(p, SCHEMATRON_NAMESPACE, 'active')) {
      const pattern = getAttr(a, 'pattern')?.trim();
      if (!pattern) {
        const detail = `<sch:active> in phase "${id}" is missing @pattern`;
        schemaDiagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_MISSING_ATTRIBUTE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range: lines.rangeAt(a.startOffset),
        });
        continue;
      }
      activePatterns.push(pattern);
    }
    phases.set(id, { id, activePatterns, range });
  }

  // Patterns and rules.
  const patterns: SchematronPattern[] = [];
  for (const p of childElements(root, SCHEMATRON_NAMESPACE, 'pattern')) {
    const pId = getAttr(p, 'id');
    const pAbstract = getAttr(p, 'abstract') === 'true';
    const isA = getAttr(p, 'is-a');
    const pRange = lines.rangeAt(p.startOffset);
    const pDocs = getAttr(p, 'documents');
    if (pDocs !== undefined) {
      const detail = `pattern/@documents ("${pDocs}") is not supported`;
      schemaDiagnostics.push({
        severity: 'warning',
        code: 'SCHEMATRON_UNSUPPORTED_ATTRIBUTE',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range: pRange,
        ...(pId !== undefined ? { patternId: pId } : {}),
      });
    }
    if (pAbstract && isA !== undefined) {
      const detail = '<sch:pattern> cannot have both abstract="true" and @is-a';
      schemaDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_INVALID_PATTERN',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range: pRange,
        ...(pId !== undefined ? { patternId: pId } : {}),
      });
    }

    const params: SchematronParam[] = [];
    for (const q of childElements(p, SCHEMATRON_NAMESPACE, 'param')) {
      const name = getAttr(q, 'name')?.trim();
      const value = getAttr(q, 'value');
      const qRange = lines.rangeAt(q.startOffset);
      if (!name || value === undefined) {
        const detail = '<sch:param> requires @name and @value attributes';
        schemaDiagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_MISSING_ATTRIBUTE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range: qRange,
          ...(pId !== undefined ? { patternId: pId } : {}),
        });
        continue;
      }
      params.push({ name, value, range: qRange });
    }

    const patternLets = parseLets(p);
    const rules: SchematronRule[] = [];
    for (const r of childElements(p, SCHEMATRON_NAMESPACE, 'rule')) {
      const rId = getAttr(r, 'id');
      const rContext = getAttr(r, 'context');
      const rAbstract = getAttr(r, 'abstract') === 'true';
      const rRole = getAttr(r, 'role');
      const rFlag = getAttr(r, 'flag');
      const rRange = lines.rangeAt(r.startOffset);

      if (rAbstract && !rId) {
        const detail = 'Abstract <sch:rule abstract="true"> requires an @id attribute';
        schemaDiagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_MISSING_ATTRIBUTE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range: rRange,
          ...(pId !== undefined ? { patternId: pId } : {}),
        });
      }
      if (rAbstract && rContext !== undefined) {
        const detail = `Abstract rule "${rId ?? ''}" must not specify a @context attribute`;
        schemaDiagnostics.push({
          severity: 'warning',
          code: 'SCHEMATRON_INVALID_RULE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range: rRange,
          ...(pId !== undefined ? { patternId: pId } : {}),
          ...(rId !== undefined ? { ruleId: rId } : {}),
        });
      }
      if (!rAbstract && (rContext === undefined || rContext.trim().length === 0)) {
        const detail = 'Concrete <sch:rule> requires a non-empty @context attribute';
        schemaDiagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_MISSING_ATTRIBUTE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range: rRange,
          ...(pId !== undefined ? { patternId: pId } : {}),
          ...(rId !== undefined ? { ruleId: rId } : {}),
        });
      }

      const extendsRules: string[] = [];
      for (const ext of childElements(r, SCHEMATRON_NAMESPACE, 'extends')) {
        const targetRule = getAttr(ext, 'rule')?.trim();
        if (!targetRule) {
          const detail = '<sch:extends> is missing a non-empty @rule attribute';
          schemaDiagnostics.push({
            severity: 'error',
            code: 'SCHEMATRON_MISSING_ATTRIBUTE',
            messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
            params: { detail },
            detail,
            range: lines.rangeAt(ext.startOffset),
            ...(pId !== undefined ? { patternId: pId } : {}),
            ...(rId !== undefined ? { ruleId: rId } : {}),
          });
          continue;
        }
        extendsRules.push(targetRule);
      }

      const ruleLets = parseLets(r);
      const checks: SchematronCheck[] = [];
      for (const chk of r.children) {
        if (
          chk.kind !== 'element' ||
          chk.namespaceURI !== SCHEMATRON_NAMESPACE ||
          (chk.localName !== 'assert' && chk.localName !== 'report')
        ) {
          continue;
        }
        const chkRange = lines.rangeAt(chk.startOffset);
        const test = getAttr(chk, 'test');
        const id = getAttr(chk, 'id');
        const role = getAttr(chk, 'role') ?? rRole;
        const flag = getAttr(chk, 'flag') ?? rFlag;
        const diagnosticIds = (getAttr(chk, 'diagnostics') ?? '')
          .split(/\s+/)
          .filter(Boolean);
        for (const diagId of diagnosticIds) {
          if (!diagnosticsById.has(diagId)) {
            const detail = `Diagnostic reference "${diagId}" is not declared in <sch:diagnostics>`;
            schemaDiagnostics.push({
              severity: 'warning',
              code: 'SCHEMATRON_UNKNOWN_DIAGNOSTIC_REF',
              messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
              params: { detail },
              detail,
              range: chkRange,
              ...(pId !== undefined ? { patternId: pId } : {}),
              ...(rId !== undefined ? { ruleId: rId } : {}),
            });
          }
        }
        if (test === undefined || test.trim().length === 0) {
          const detail = `<sch:${chk.localName}> is missing a non-empty @test attribute`;
          schemaDiagnostics.push({
            severity: 'error',
            code: 'SCHEMATRON_MISSING_ATTRIBUTE',
            messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
            params: { detail },
            detail,
            range: chkRange,
            ...(pId !== undefined ? { patternId: pId } : {}),
            ...(rId !== undefined ? { ruleId: rId } : {}),
          });
          continue;
        }
        checks.push({
          kind: chk.localName,
          test,
          ...(id !== undefined ? { id } : {}),
          ...(role !== undefined ? { role } : {}),
          ...(flag !== undefined ? { flag } : {}),
          diagnosticIds,
          message: collectMessageParts(chk, lines, schemaDiagnostics),
          range: chkRange,
        });
      }

      rules.push({
        ...(rId !== undefined ? { id: rId } : {}),
        ...(rContext !== undefined ? { context: rContext } : {}),
        abstract: rAbstract,
        extendsRules,
        ...(rRole !== undefined ? { role: rRole } : {}),
        ...(rFlag !== undefined ? { flag: rFlag } : {}),
        lets: ruleLets,
        checks,
        range: rRange,
      });
    }

    patterns.push({
      ...(pId !== undefined ? { id: pId } : {}),
      abstract: pAbstract,
      ...(isA !== undefined ? { isA } : {}),
      params,
      lets: patternLets,
      rules,
      range: pRange,
    });
  }

  const rawDefaultPhase = getAttr(root, 'defaultPhase')?.trim();
  const schema = {
    ...(title !== undefined && title.length > 0 ? { title } : {}),
    ...(queryBinding !== undefined ? { queryBinding } : {}),
    queryBindingSupported,
    ...(rawDefaultPhase !== undefined && rawDefaultPhase.length > 0
      ? { defaultPhase: rawDefaultPhase }
      : {}),
    namespaces,
    keys,
    lets: parseLets(root),
    phases,
    patterns,
    diagnosticsById,
    schemaDiagnostics,
    hasUnsupportedIncludes,
  };

  return {
    ok: true,
    schema,
    diagnostics: schemaDiagnostics,
  };
}
