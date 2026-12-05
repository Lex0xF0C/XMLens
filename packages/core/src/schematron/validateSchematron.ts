import type { Diagnostic, DiagnosticSeverity } from '../index';
import { checkWellFormedness } from '../wellFormedness';
import { buildXmlTree, type XNode } from '../xpath/xmlTree';
import {
  createKeyIndex,
  evaluateParsedWithStats,
  isNodeSet,
  toBoolean,
  toStringValue,
  type KeyIndex,
  type XValue,
} from '../xpath/xpath1Eval';
import { XPathError } from '../xpath/xpath1Parser';
import { prepareRuleContext } from './ruleContext';
import { LineIndex, LocationFormatter } from './sourceLocation';
import {
  SCHEMATRON_DIAGNOSTIC_KEYS,
  type SchematronCheck,
  type SchematronDiagnosticMessage,
  type SchematronEngineDiagnostic,
  type SchematronFinding,
  type SchematronFiredRule,
  type SchematronLet,
  type SchematronMessagePart,
  type SchematronParam,
  type SchematronPattern,
  type SchematronRule,
  type SchematronSchema,
  type SchematronValidationResult,
  type ValidateSchematronOptions,
} from './types';

const DEFAULT_INSTANCE_MAX_NODES = 1_000_000;
const DEFAULT_MAX_OPS = 50_000_000;
const DEFAULT_TIMEOUT_MS = 5_000;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildParamSubstitutor(
  params: readonly SchematronParam[],
): (value: string) => string {
  if (params.length === 0) {
    return (value) => value;
  }
  const sorted = [...params].sort((a, b) => b.name.length - a.name.length);
  const compiled = sorted.map((p) => ({
    // Longest names first and lookahead boundary so $a never clobbers $ab or $ab_1.
    re: new RegExp(`\\$${escapeRegExp(p.name)}(?![A-Za-z0-9_.\\-])`, 'g'),
    value: p.value,
  }));
  return (input: string): string => {
    let out = input;
    for (const item of compiled) {
      out = out.replace(item.re, () => item.value);
    }
    return out;
  };
}

function substituteMessageParts(
  parts: readonly SchematronMessagePart[],
  sub: (s: string) => string,
): SchematronMessagePart[] {
  return parts.map((part) => {
    if (part.kind === 'name') {
      return part.path !== undefined ? { ...part, path: sub(part.path) } : part;
    }
    if (part.kind === 'value-of') {
      return { ...part, select: sub(part.select) };
    }
    return part;
  });
}

function substituteRuleParams(
  rule: SchematronRule,
  sub: (s: string) => string,
): SchematronRule {
  return {
    ...rule,
    ...(rule.context !== undefined ? { context: sub(rule.context) } : {}),
    lets: rule.lets.map((l) => ({ ...l, value: sub(l.value) })),
    checks: rule.checks.map((chk) => ({
      ...chk,
      test: sub(chk.test),
      message: substituteMessageParts(chk.message, sub),
    })),
  };
}

function expandAbstractPatterns(
  schema: SchematronSchema,
  diagnostics: SchematronEngineDiagnostic[],
): SchematronPattern[] {
  const byId = new Map<string, SchematronPattern>();
  for (const p of schema.patterns) {
    if (p.id !== undefined && !byId.has(p.id)) {
      byId.set(p.id, p);
    }
  }

  const out: SchematronPattern[] = [];
  for (const p of schema.patterns) {
    if (p.abstract) {
      continue;
    }
    if (p.isA === undefined) {
      out.push(p);
      continue;
    }
    const base = byId.get(p.isA);
    if (!base) {
      const detail = `Pattern "${p.id ?? '(anonymous)'}" references unknown abstract pattern is-a="${p.isA}"`;
      diagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_UNRESOLVED_IS_A',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range: p.range,
        ...(p.id !== undefined ? { patternId: p.id } : {}),
      });
      continue;
    }
    if (!base.abstract) {
      const detail = `Pattern "${p.id ?? '(anonymous)'}" references non-abstract pattern is-a="${p.isA}"`;
      diagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_INVALID_IS_A',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range: p.range,
        ...(p.id !== undefined ? { patternId: p.id } : {}),
      });
      continue;
    }
    if (p.rules.length > 0) {
      const detail = `Pattern "${p.id ?? '(anonymous)'}" has both is-a="${p.isA}" and direct <sch:rule> children; direct rules are ignored`;
      diagnostics.push({
        severity: 'warning',
        code: 'SCHEMATRON_INVALID_PATTERN',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
        range: p.range,
        ...(p.id !== undefined ? { patternId: p.id } : {}),
      });
    }

    const sub = buildParamSubstitutor(p.params);
    out.push({
      ...p,
      lets: [...base.lets.map((l) => ({ ...l, value: sub(l.value) })), ...p.lets],
      rules: base.rules.map((r) => substituteRuleParams(r, sub)),
    });
  }
  return out;
}

interface ResolvedRule {
  readonly id?: string;
  readonly context: string;
  readonly lets: readonly SchematronLet[];
  readonly checks: readonly SchematronCheck[];
  readonly range: SchematronRule['range'];
}

function expandRuleInheritance(
  patterns: readonly SchematronPattern[],
  rawPatterns: readonly SchematronPattern[],
  diagnostics: SchematronEngineDiagnostic[],
): Map<SchematronPattern, readonly ResolvedRule[]> {
  // Collect rule IDs across raw patterns (fallback) so rules in one pattern can extend abstract
  // rules declared in another pattern while still diagnosing non-abstract cross-pattern targets.
  const globalRulesById = new Map<string, SchematronRule>();
  for (const p of rawPatterns) {
    for (const r of p.rules) {
      if (r.id) {
        const prev = globalRulesById.get(r.id);
        if (!prev || (!prev.abstract && r.abstract)) {
          globalRulesById.set(r.id, r);
        }
      }
    }
  }

  const resolvedByPattern = new Map<SchematronPattern, readonly ResolvedRule[]>();

  for (const pattern of patterns) {
    const localRulesById = new Map<string, SchematronRule>();
    for (const r of pattern.rules) {
      if (r.id && !localRulesById.has(r.id)) {
        localRulesById.set(r.id, r);
      }
    }

    const collectMembers = (
      rule: SchematronRule,
      visiting: Set<SchematronRule>,
    ): { readonly lets: SchematronLet[]; readonly checks: SchematronCheck[] } => {
      if (visiting.has(rule)) {
        const detail = `Cyclic <sch:extends> involving rule "${rule.id ?? '(anonymous)'}"`;
        diagnostics.push({
          severity: 'error',
          code: 'SCHEMATRON_EXTENDS_CYCLE',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          range: rule.range,
          ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
          ...(rule.id !== undefined ? { ruleId: rule.id } : {}),
        });
        return { lets: [], checks: [] };
      }

      const nextVisiting = new Set(visiting);
      nextVisiting.add(rule);

      const lets: SchematronLet[] = [];
      const checks: SchematronCheck[] = [];

      for (const extId of rule.extendsRules) {
        const target = localRulesById.get(extId) ?? globalRulesById.get(extId);
        if (!target) {
          const detail = `<sch:extends rule="${extId}"/> references an unknown rule`;
          diagnostics.push({
            severity: 'error',
            code: 'SCHEMATRON_UNRESOLVED_EXTENDS',
            messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
            params: { detail },
            detail,
            range: rule.range,
            ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
            ...(rule.id !== undefined ? { ruleId: rule.id } : {}),
          });
          continue;
        }
        if (!target.abstract) {
          const detail = `<sch:extends rule="${extId}"/> target must have abstract="true"`;
          diagnostics.push({
            severity: 'error',
            code: 'SCHEMATRON_INVALID_EXTENDS',
            messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
            params: { detail },
            detail,
            range: rule.range,
            ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
            ...(rule.id !== undefined ? { ruleId: rule.id } : {}),
          });
          continue;
        }
        const inherited = collectMembers(target, nextVisiting);
        lets.push(...inherited.lets);
        checks.push(...inherited.checks);
      }

      lets.push(...rule.lets);
      checks.push(...rule.checks);
      return { lets, checks };
    };

    const concrete: ResolvedRule[] = [];
    for (const rule of pattern.rules) {
      if (rule.abstract || rule.context === undefined || rule.context.trim().length === 0) {
        continue;
      }
      const merged = collectMembers(rule, new Set());
      concrete.push({
        ...(rule.id !== undefined ? { id: rule.id } : {}),
        context: rule.context,
        lets: merged.lets,
        checks: merged.checks,
        range: rule.range,
      });
    }
    resolvedByPattern.set(pattern, concrete);
  }

  return resolvedByPattern;
}

class LimitAbortError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'LimitAbortError';
  }
}

/**
 * Validates an XML instance document against a parsed {@link SchematronSchema}.
 * Runs entirely in pure TypeScript using `@xmlens/core`'s XPath 1.0 evaluator (with variables,
 * key index, and `current()`) while enforcing cumulative operation, node, and timeout limits.
 */
export function validateSchematron(
  schema: SchematronSchema,
  instanceText: string,
  options?: ValidateSchematronOptions,
): SchematronValidationResult {
  if (!schema.queryBindingSupported) {
    return {
      ok: false,
      reason: 'unsupported-query-binding',
      diagnostics: schema.schemaDiagnostics,
      fired: 0,
      firedRules: [],
      findings: [],
      ops: 0,
    };
  }

  const requestedPhase = options?.phase ?? schema.defaultPhase ?? '#ALL';
  const phase =
    requestedPhase === '#DEFAULT' ? (schema.defaultPhase ?? '#ALL') : requestedPhase;

  let activePatternIds: Set<string> | null = null;
  const runDiagnostics: SchematronEngineDiagnostic[] = [...schema.schemaDiagnostics];

  if (phase !== '#ALL') {
    const phaseDef = schema.phases.get(phase);
    if (!phaseDef) {
      const detail = `Unknown Schematron phase "${phase}"`;
      runDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_UNKNOWN_PHASE',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
      });
      return {
        ok: false,
        reason: 'unknown-phase',
        diagnostics: runDiagnostics,
        fired: 0,
        firedRules: [],
        findings: [],
        ops: 0,
      };
    }
    activePatternIds = new Set(phaseDef.activePatterns);
  }

  if (instanceText.trim().length === 0) {
    return {
      ok: false,
      reason: 'empty-document',
      diagnostics: [
        ...runDiagnostics,
        {
          severity: 'error',
          code: 'SCHEMATRON_EMPTY_DOCUMENT',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.EMPTY_DOCUMENT,
          detail: 'Instance document is empty.',
          range: { line: 1, column: 1, offset: 0 },
        },
      ],
      fired: 0,
      firedRules: [],
      findings: [],
      ops: 0,
    };
  }

  const wf = checkWellFormedness(
    instanceText,
    options?.assumedEncoding !== undefined
      ? { assumedEncoding: options.assumedEncoding }
      : undefined,
  );
  if (!wf.wellFormed) {
    const mapped: SchematronEngineDiagnostic[] = wf.diagnostics.map((d) => {
      const detail =
        typeof d.params?.detail === 'string' ? d.params.detail : d.messageKey;
      return {
        severity: d.severity,
        code: d.code,
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.INSTANCE_NOT_WELL_FORMED,
        params: { detail },
        detail,
        ...(d.range !== undefined ? { range: d.range } : {}),
      };
    });
    return {
      ok: false,
      reason: 'not-well-formed',
      wellFormedness: wf.diagnostics,
      diagnostics: [...runDiagnostics, ...mapped],
      fired: 0,
      firedRules: [],
      findings: [],
      ops: 0,
    };
  }

  for (const d of wf.diagnostics) {
    if (d.severity !== 'error') {
      runDiagnostics.push({
        severity: d.severity,
        code: d.code,
        messageKey: d.messageKey,
        ...(d.params !== undefined ? { params: d.params } : {}),
        detail:
          typeof d.params?.detail === 'string' ? d.params.detail : d.messageKey,
        ...(d.range !== undefined ? { range: d.range } : {}),
      });
    }
  }

  const maxNodes = Math.max(1, options?.maxNodes ?? DEFAULT_INSTANCE_MAX_NODES);
  const maxOps = Math.max(1, options?.maxOps ?? DEFAULT_MAX_OPS);
  const timeoutMs = Math.max(1, options?.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const deadline = Date.now() + timeoutMs;

  const tree = buildXmlTree(instanceText, maxNodes);
  if (tree.truncated) {
    const detail = `Instance document exceeds node limit (${maxNodes} nodes)`;
    runDiagnostics.push({
      severity: 'error',
      code: 'SCHEMATRON_INSTANCE_LIMIT',
      messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.LIMIT_REACHED,
      params: { detail },
      detail,
    });
    return {
      ok: false,
      reason: 'limit',
      diagnostics: runDiagnostics,
      fired: 0,
      firedRules: [],
      findings: [],
      ops: 0,
    };
  }

  const root = tree.document;
  const nsMap = new Map<string, string>([
    ['xml', 'http://www.w3.org/XML/1998/namespace'],
    ...schema.namespaces,
  ]);
  const mergedKeys = [...schema.keys, ...(options?.keys ?? [])];
  let keyIndex: KeyIndex | undefined;
  if (mergedKeys.length > 0) {
    try {
      keyIndex = createKeyIndex(root, nsMap, mergedKeys, {
        maxOps,
        deadline,
        maxNodes,
      });
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      runDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_INVALID_KEY',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
        params: { detail },
        detail,
      });
      return {
        ok: false,
        reason: 'invalid-schema',
        diagnostics: runDiagnostics,
        fired: 0,
        firedRules: [],
        findings: [],
        ops: 0,
      };
    }
  }

  const expandedPatterns = expandAbstractPatterns(schema, runDiagnostics);
  const rulesByPattern = expandRuleInheritance(
    expandedPatterns,
    schema.patterns,
    runDiagnostics,
  );

  // Report active patterns referenced by the chosen phase that do not resolve to concrete patterns.
  if (activePatternIds) {
    const concreteIds = new Set(
      expandedPatterns.map((p) => p.id).filter((id): id is string => id !== undefined),
    );
    const phaseRange = schema.phases.get(phase)?.range;
    for (const activeId of activePatternIds) {
      if (!concreteIds.has(activeId)) {
        const detail = `Phase "${phase}" activates unknown or abstract pattern "${activeId}"`;
        runDiagnostics.push({
          severity: 'warning',
          code: 'SCHEMATRON_UNKNOWN_PATTERN',
          messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.SCHEMA_ERROR,
          params: { detail },
          detail,
          ...(phaseRange !== undefined ? { range: phaseRange } : {}),
          patternId: activeId,
        });
      }
    }
  }

  const lines = new LineIndex(instanceText);
  const paths = new LocationFormatter();
  let totalOps = 0;

  const evalExpr = (
    expr: string,
    contextNode: XNode,
    vars: ReadonlyMap<string, XValue>,
    currentNode: XNode | undefined,
  ): XValue => {
    const remainingOps = maxOps - totalOps;
    if (remainingOps <= 0) {
      throw new LimitAbortError('Evaluation exceeded the operation limit');
    }
    if (Date.now() > deadline) {
      throw new LimitAbortError('Evaluation exceeded the time limit');
    }
    try {
      const res = evaluateParsedWithStats(
        expr,
        root,
        contextNode,
        nsMap,
        { maxOps: remainingOps, deadline, maxNodes },
        vars,
        keyIndex,
        currentNode,
      );
      totalOps += res.ops;
      return res.value;
    } catch (err) {
      if (err instanceof XPathError && err.code === 'XPATH_LIMIT') {
        totalOps = Math.min(maxOps, totalOps + remainingOps);
        throw new LimitAbortError(err.message);
      }
      if (err instanceof RangeError) {
        throw new LimitAbortError(err.message);
      }
      throw err;
    }
  };

  const pushEvalError = (
    err: unknown,
    expr: string,
    context: {
      readonly range?: SchematronRule['range'];
      readonly location?: string;
      readonly patternId?: string;
      readonly ruleId?: string;
    },
  ): void => {
    const code = err instanceof XPathError ? err.code : 'XPATH_ERROR';
    const message = err instanceof Error ? err.message : String(err);
    const detail = `${expr}: ${message}`;
    runDiagnostics.push({
      severity: 'error',
      code,
      messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.EVALUATION_ERROR,
      params: { code, detail },
      detail,
      ...(context.range !== undefined ? { range: context.range } : {}),
      ...(context.location !== undefined ? { location: context.location } : {}),
      ...(context.patternId !== undefined ? { patternId: context.patternId } : {}),
      ...(context.ruleId !== undefined ? { ruleId: context.ruleId } : {}),
    });
  };

  const bindLets = (
    lets: readonly SchematronLet[],
    contextNode: XNode,
    vars: ReadonlyMap<string, XValue>,
    currentNode: XNode | undefined,
    meta: { readonly location?: string; readonly patternId?: string; readonly ruleId?: string },
  ): Map<string, XValue> => {
    const next = new Map(vars);
    for (const l of lets) {
      try {
        next.set(l.name, evalExpr(l.value, contextNode, next, currentNode));
      } catch (err) {
        if (err instanceof LimitAbortError) {
          throw err;
        }
        pushEvalError(err, l.value, {
          range: l.range,
          ...meta,
        });
      }
    }
    return next;
  };

  const renderMessage = (
    parts: readonly SchematronMessagePart[],
    node: XNode,
    vars: ReadonlyMap<string, XValue>,
    meta: { readonly location: string; readonly patternId?: string; readonly ruleId?: string },
  ): string => {
    let out = '';
    for (const part of parts) {
      if (part.kind === 'text') {
        out += part.text;
        continue;
      }
      if (part.kind === 'name') {
        if (part.path === undefined) {
          out += node.qname;
          continue;
        }
        try {
          out += toStringValue(evalExpr(part.path, node, vars, node));
        } catch (err) {
          if (err instanceof LimitAbortError) {
            throw err;
          }
          pushEvalError(err, part.path, { range: part.range, ...meta });
        }
        continue;
      }
      try {
        out += toStringValue(evalExpr(part.select, node, vars, node));
      } catch (err) {
        if (err instanceof LimitAbortError) {
          throw err;
        }
        pushEvalError(err, part.select, { range: part.range, ...meta });
      }
    }
    return out.replace(/\s+/g, ' ').trim();
  };

  const firedRules: SchematronFiredRule[] = [];
  const findings: SchematronFinding[] = [];

  try {
    const globalVars = bindLets(schema.lets, root, new Map(), root, {});

    for (const pattern of expandedPatterns) {
      if (activePatternIds && (!pattern.id || !activePatternIds.has(pattern.id))) {
        continue;
      }

      const patVars = bindLets(pattern.lets, root, globalVars, root, {
        ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
      });
      const claimed = new Set<XNode>();
      const rules = rulesByPattern.get(pattern) ?? [];

      for (const rule of rules) {
        const prepared = prepareRuleContext(rule.context);
        if (!prepared.ok) {
          const code =
            prepared.kind === 'unsupported'
              ? 'SCHEMATRON_UNSUPPORTED_CONTEXT'
              : 'SCHEMATRON_INVALID_CONTEXT';
          runDiagnostics.push({
            severity: 'error',
            code,
            messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.UNSUPPORTED_CONTEXT,
            params: { context: rule.context, detail: prepared.detail },
            detail: prepared.detail,
            range: rule.range,
            ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
            ...(rule.id !== undefined ? { ruleId: rule.id } : {}),
          });
          continue;
        }

        const matched = new Set<XNode>();
        let contextFailed = false;
        for (const alt of prepared.branches) {
          try {
            // Per XSLT 1.0 §5.2, current() is unavailable inside match patterns (currentNode = undefined).
            const res = evalExpr(alt, root, patVars, undefined);
            if (isNodeSet(res)) {
              for (const n of res) {
                matched.add(n);
              }
            }
          } catch (err) {
            if (err instanceof LimitAbortError) {
              throw err;
            }
            contextFailed = true;
            pushEvalError(err, alt, {
              range: rule.range,
              ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
              ...(rule.id !== undefined ? { ruleId: rule.id } : {}),
            });
          }
        }
        if (contextFailed && matched.size === 0) {
          continue;
        }

        const ordered = [...matched].sort((a, b) => a.order - b.order);
        for (const node of ordered) {
          if (claimed.has(node)) {
            // ISO/IEC 19757-3 §6.5: within a pattern, only the first matching rule fires per node.
            continue;
          }
          claimed.add(node);

          const location = paths.format(node);
          const range = lines.rangeAt(node.startOffset);
          firedRules.push({
            ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
            ...(rule.id !== undefined ? { ruleId: rule.id } : {}),
            context: rule.context,
            location,
            range,
          });

          const ruleMeta = {
            location,
            ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
            ...(rule.id !== undefined ? { ruleId: rule.id } : {}),
          };
          const ruleVars = bindLets(rule.lets, node, patVars, node, ruleMeta);

          for (const chk of rule.checks) {
            let passed: boolean;
            try {
              passed = toBoolean(evalExpr(chk.test, node, ruleVars, node));
            } catch (err) {
              if (err instanceof LimitAbortError) {
                throw err;
              }
              pushEvalError(err, chk.test, { range: chk.range, ...ruleMeta });
              continue;
            }

            if ((chk.kind === 'assert' && !passed) || (chk.kind === 'report' && passed)) {
              const text = renderMessage(chk.message, node, ruleVars, ruleMeta);
              const diagMessages: SchematronDiagnosticMessage[] = [];
              for (const diagId of chk.diagnosticIds) {
                const diagDef = schema.diagnosticsById.get(diagId);
                if (!diagDef) {
                  continue;
                }
                diagMessages.push({
                  id: diagId,
                  text: renderMessage(diagDef.message, node, ruleVars, ruleMeta),
                });
              }

              findings.push({
                kind: chk.kind === 'assert' ? 'failed-assert' : 'successful-report',
                ...(chk.id !== undefined ? { id: chk.id } : {}),
                ...(chk.role !== undefined ? { role: chk.role } : {}),
                ...(chk.flag !== undefined ? { flag: chk.flag } : {}),
                ...(pattern.id !== undefined ? { patternId: pattern.id } : {}),
                ...(rule.id !== undefined ? { ruleId: rule.id } : {}),
                test: chk.test,
                location,
                range,
                text,
                diagnostics: diagMessages,
              });
            }
          }
        }
      }
    }
  } catch (err) {
    if (err instanceof LimitAbortError) {
      runDiagnostics.push({
        severity: 'error',
        code: 'SCHEMATRON_LIMIT_REACHED',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.LIMIT_REACHED,
        params: { detail: err.message },
        detail: err.message,
      });
      return {
        ok: false,
        reason: 'limit',
        diagnostics: runDiagnostics,
        fired: 0,
        firedRules: [],
        findings: [],
        ops: totalOps,
      };
    }
    throw err;
  }

  const hasError =
    findings.some((f) => f.kind === 'failed-assert') ||
    runDiagnostics.some((d) => d.severity === 'error');

  return {
    ok: true,
    valid: !hasError,
    phase,
    fired: firedRules.length,
    firedRules,
    findings,
    diagnostics: runDiagnostics,
    ops: totalOps,
  };
}

function severityForFinding(finding: SchematronFinding): DiagnosticSeverity {
  const role = finding.role?.trim().toLowerCase();
  if (role === 'warn' || role === 'warning') {
    return 'warning';
  }
  if (role === 'info' || role === 'information' || role === 'note') {
    return 'info';
  }
  if (role === 'error' || role === 'fatal') {
    return 'error';
  }
  return finding.kind === 'failed-assert' ? 'error' : 'info';
}

/**
 * Converts a {@link SchematronValidationResult} into standardized `@xmlens/core`
 * {@link Diagnostic} items (`source: 'schematron'`).
 */
export function toSchematronDiagnostics(
  result: SchematronValidationResult,
): readonly Diagnostic[] {
  const engineDiags: Diagnostic[] = result.diagnostics.map((d) => ({
    severity: d.severity,
    code: d.code,
    messageKey: d.messageKey,
    params: d.params ?? { detail: d.detail },
    ...(d.range !== undefined ? { range: d.range } : {}),
    ...(d.location !== undefined ? { xpath: d.location } : {}),
    source: 'schematron',
  }));

  if (!result.ok) {
    return engineDiags;
  }

  const findingDiags: Diagnostic[] = result.findings.map((f) => {
    const diagSuffix =
      f.diagnostics.length > 0
        ? ` (${f.diagnostics.map((d) => d.text).join('; ')})`
        : '';
    return {
      severity: severityForFinding(f),
      code:
        f.id ??
        (f.kind === 'failed-assert'
          ? 'SCHEMATRON_FAILED_ASSERT'
          : 'SCHEMATRON_SUCCESSFUL_REPORT'),
      messageKey:
        f.kind === 'failed-assert'
          ? SCHEMATRON_DIAGNOSTIC_KEYS.FAILED_ASSERT
          : SCHEMATRON_DIAGNOSTIC_KEYS.SUCCESSFUL_REPORT,
      params: { detail: `${f.text}${diagSuffix}` },
      range: f.range,
      xpath: f.location,
      source: 'schematron',
    };
  });

  if (result.valid && findingDiags.length === 0 && engineDiags.length === 0) {
    return [
      {
        severity: 'info',
        code: 'SCHEMATRON_VALID',
        messageKey: SCHEMATRON_DIAGNOSTIC_KEYS.VALID,
        params: { fired: result.fired },
        source: 'schematron',
      },
    ];
  }

  return [...findingDiags, ...engineDiags];
}
