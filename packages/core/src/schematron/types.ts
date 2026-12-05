import type { Diagnostic, DiagnosticSeverity, SourceRange } from '../index';
import type { XPathKeyDefinition } from '../xpath/keyIndex';

/** Standard ISO/IEC 19757-3 Schematron XML namespace URI. */
export const SCHEMATRON_NAMESPACE = 'http://purl.oclc.org/dsdl/schematron';

/** Structured diagnostic message keys emitted under `source: 'schematron'`. */
export const SCHEMATRON_DIAGNOSTIC_KEYS = {
  VALID: 'diagnostics.schematron.valid',
  FAILED_ASSERT: 'diagnostics.schematron.failedAssert',
  SUCCESSFUL_REPORT: 'diagnostics.schematron.successfulReport',
  SCHEMA_ERROR: 'diagnostics.schematron.schemaError',
  INSTANCE_NOT_WELL_FORMED: 'diagnostics.schematron.instanceNotWellFormed',
  EMPTY_DOCUMENT: 'diagnostics.schematron.emptyDocument',
  UNSUPPORTED_QUERY_BINDING: 'diagnostics.schematron.unsupportedQueryBinding',
  UNSUPPORTED_INCLUDE: 'diagnostics.schematron.unsupportedInclude',
  INCLUDE_FAILED: 'diagnostics.schematron.includeFailed',
  UNSUPPORTED_CONTEXT: 'diagnostics.schematron.unsupportedContext',
  EVALUATION_ERROR: 'diagnostics.schematron.evaluationError',
  LIMIT_REACHED: 'diagnostics.schematron.limitReached',
} as const;

/** A single `<sch:let>` variable binding in a schema, pattern, or rule. */
export interface SchematronLet {
  readonly name: string;
  readonly value: string;
  readonly range: SourceRange;
}

/** A `<sch:param>` binding on a concrete `<sch:pattern is-a="...">`. */
export interface SchematronParam {
  readonly name: string;
  readonly value: string;
  readonly range: SourceRange;
}

/** Parsed child fragment inside an `<sch:assert>`, `<sch:report>`, or `<sch:diagnostic>` message. */
export type SchematronMessagePart =
  | { readonly kind: 'text'; readonly text: string }
  | { readonly kind: 'name'; readonly path?: string; readonly range: SourceRange }
  | { readonly kind: 'value-of'; readonly select: string; readonly range: SourceRange };

/** Parsed `<sch:assert>` or `<sch:report>` constraint. */
export interface SchematronCheck {
  readonly kind: 'assert' | 'report';
  readonly test: string;
  readonly id?: string;
  readonly role?: string;
  readonly flag?: string;
  readonly diagnosticIds: readonly string[];
  readonly message: readonly SchematronMessagePart[];
  readonly range: SourceRange;
}

/** Parsed `<sch:rule>` (concrete or abstract). */
export interface SchematronRule {
  readonly id?: string;
  readonly context?: string;
  readonly abstract: boolean;
  readonly extendsRules: readonly string[];
  readonly role?: string;
  readonly flag?: string;
  readonly lets: readonly SchematronLet[];
  readonly checks: readonly SchematronCheck[];
  readonly range: SourceRange;
}

/** Parsed `<sch:pattern>` (concrete, abstract, or `is-a` instantiation). */
export interface SchematronPattern {
  readonly id?: string;
  readonly abstract: boolean;
  readonly isA?: string;
  readonly params: readonly SchematronParam[];
  readonly lets: readonly SchematronLet[];
  readonly rules: readonly SchematronRule[];
  readonly range: SourceRange;
}

/** Parsed `<sch:phase>` selecting active patterns. */
export interface SchematronPhase {
  readonly id: string;
  readonly activePatterns: readonly string[];
  readonly range: SourceRange;
}

/** Parsed `<sch:diagnostic>` message template. */
export interface SchematronDiagnosticDef {
  readonly id: string;
  readonly message: readonly SchematronMessagePart[];
  readonly range: SourceRange;
}

/** Structured diagnostic produced while parsing or evaluating a Schematron schema. */
export interface SchematronEngineDiagnostic {
  readonly severity: DiagnosticSeverity;
  readonly code: string;
  readonly messageKey: string;
  readonly params?: Readonly<Record<string, string | number>>;
  /** English technical detail for diagnostics display. */
  readonly detail: string;
  readonly range?: SourceRange;
  readonly location?: string;
  readonly patternId?: string;
  readonly ruleId?: string;
}

/** Parsed, pure TypeScript representation of an ISO/IEC 19757-3 Schematron schema. */
export interface SchematronSchema {
  readonly title?: string;
  readonly queryBinding?: string;
  readonly queryBindingSupported: boolean;
  readonly defaultPhase?: string;
  readonly namespaces: ReadonlyMap<string, string>;
  readonly keys: readonly XPathKeyDefinition[];
  readonly lets: readonly SchematronLet[];
  readonly phases: ReadonlyMap<string, SchematronPhase>;
  readonly patterns: readonly SchematronPattern[];
  readonly diagnosticsById: ReadonlyMap<string, SchematronDiagnosticDef>;
  readonly schemaDiagnostics: readonly SchematronEngineDiagnostic[];
  readonly hasUnsupportedIncludes: boolean;
}

/** Options accepted by {@link parseSchematron}. */
export interface ParseSchematronOptions {
  /** Maximum XML data-model nodes allowed while parsing the schema (default: 200,000). */
  readonly maxNodes?: number;
  /** Assumed encoding passed to well-formedness checking (default: `'UTF-8'`). */
  readonly assumedEncoding?: string;
}

/** Result returned by {@link parseSchematron}. */
export type ParseSchematronResult =
  | {
      readonly ok: true;
      readonly schema: SchematronSchema;
      readonly diagnostics: readonly SchematronEngineDiagnostic[];
    }
  | {
      readonly ok: false;
      readonly reason: 'empty-document' | 'not-well-formed' | 'limit' | 'invalid-schema';
      readonly diagnostics: readonly SchematronEngineDiagnostic[];
      readonly wellFormedness?: readonly Diagnostic[];
    };

/** Options accepted by {@link validateSchematron}. */
export interface ValidateSchematronOptions {
  /** Active phase ID (defaults to `schema.defaultPhase`, or `'#ALL'` when unset). */
  readonly phase?: string;
  /** Optional XSLT 1.0 key definitions added to or overriding schema `<xsl:key>` declarations. */
  readonly keys?: readonly XPathKeyDefinition[];
  /** Maximum XML data-model nodes allowed for the instance document (default: 1,000,000). */
  readonly maxNodes?: number;
  /** Total evaluator operations allowed across the validation run (default: 50,000,000). */
  readonly maxOps?: number;
  /** Cooperative wall-clock budget in milliseconds across the validation run (default: 5,000). */
  readonly timeoutMs?: number;
  /** Assumed encoding passed to instance well-formedness checking (default: `'UTF-8'`). */
  readonly assumedEncoding?: string;
}

/** Resolved `<sch:diagnostic>` message attached to a triggered assert or report. */
export interface SchematronDiagnosticMessage {
  readonly id: string;
  readonly text: string;
}

/** Triggered `<sch:assert>` (`failed-assert`) or `<sch:report>` (`successful-report`). */
export interface SchematronFinding {
  readonly kind: 'failed-assert' | 'successful-report';
  readonly id?: string;
  readonly role?: string;
  readonly flag?: string;
  readonly patternId?: string;
  readonly ruleId?: string;
  readonly test: string;
  readonly location: string;
  readonly range: SourceRange;
  readonly text: string;
  readonly diagnostics: readonly SchematronDiagnosticMessage[];
}

/** Record of a matched rule firing (`svrl:fired-rule` equivalent). */
export interface SchematronFiredRule {
  readonly patternId?: string;
  readonly ruleId?: string;
  readonly context: string;
  readonly location: string;
  readonly range: SourceRange;
}

/** Structured SVRL-like result returned by {@link validateSchematron}. */
export type SchematronValidationResult =
  | {
      readonly ok: true;
      /** True when zero `failed-assert` findings and zero error-severity diagnostics occurred. */
      readonly valid: boolean;
      readonly phase: string;
      /** Total number of rule firings (`firedRules.length`). */
      readonly fired: number;
      readonly firedRules: readonly SchematronFiredRule[];
      readonly findings: readonly SchematronFinding[];
      readonly diagnostics: readonly SchematronEngineDiagnostic[];
      /** Total XPath evaluator operations consumed across the validation run. */
      readonly ops: number;
    }
  | {
      readonly ok: false;
      readonly reason:
        | 'empty-document'
        | 'not-well-formed'
        | 'limit'
        | 'unsupported-query-binding'
        | 'unknown-phase'
        | 'invalid-schema';
      readonly diagnostics: readonly SchematronEngineDiagnostic[];
      readonly wellFormedness?: readonly Diagnostic[];
      readonly fired: 0;
      readonly firedRules: readonly [];
      readonly findings: readonly [];
      readonly ops: number;
    };
