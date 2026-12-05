import type { Diagnostic } from '@xmlens/core';

/**
 * Local "repair report" for pasted LLM output (`docs/IMPLEMENTATION_PLAN.md` §3 LLM-output validator):
 * a concise, copyable plain-text list of errors (and warnings) grouped by validation source, each
 * with line/column, XPath when known, the localized message, and the raw engine detail (which
 * carries the expected content for XSD/DTD errors). The app never calls an LLM.
 */
export interface RepairReportLabels {
  readonly title: string;
  readonly document: string;
  /** Receives `errors` and `warnings` counts. */
  readonly summary: (errors: number, warnings: number) => string;
  /** Heading for a source group, for example `XSD` (`count` = items in the group). */
  readonly sourceHeading: (source: Diagnostic['source'], count: number) => string;
  readonly location: (line: number, column: number) => string;
  readonly xpath: string;
  readonly detail: string;
  readonly severity: (severity: Diagnostic['severity']) => string;
  /** Closing instruction aimed at whoever (or whatever) repairs the document. */
  readonly instruction: string;
  readonly nothingToRepair: string;
}

export interface RepairReportInput {
  readonly diagnostics: readonly Diagnostic[];
  readonly documentName: string;
  readonly labels: RepairReportLabels;
  readonly formatMessage: (diagnostic: Diagnostic) => string;
}

const SOURCE_ORDER: readonly Diagnostic['source'][] = [
  'parser',
  'core',
  'resolver',
  'dtd',
  'xsd',
  'schematron',
  'xslt',
];

/** Diagnostics that belong in a repair report: errors and warnings (not info). */
export function selectRepairDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return diagnostics.filter((d) => d.severity === 'error' || d.severity === 'warning');
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * Builds the plain-text report. Groups follow `SOURCE_ORDER`; inside a group errors come first and
 * the original (document) order is preserved. Returns the "nothing to repair" text when empty.
 */
export function buildRepairReport(input: RepairReportInput): string {
  const { labels } = input;
  const items = selectRepairDiagnostics(input.diagnostics);
  const lines: string[] = [labels.title, `${labels.document}: ${input.documentName}`];
  if (items.length === 0) {
    lines.push('', labels.nothingToRepair);
    return `${lines.join('\n')}\n`;
  }

  const errors = items.filter((d) => d.severity === 'error').length;
  lines.push(labels.summary(errors, items.length - errors));

  for (const source of SOURCE_ORDER) {
    const group = items.filter((d) => d.source === source);
    if (group.length === 0) {
      continue;
    }
    const ordered = [
      ...group.filter((d) => d.severity === 'error'),
      ...group.filter((d) => d.severity === 'warning'),
    ];
    lines.push('', labels.sourceHeading(source, ordered.length));
    ordered.forEach((diag, index) => {
      const where: string[] = [];
      if (diag.range) {
        where.push(labels.location(diag.range.line, diag.range.column));
      }
      if (diag.xpath !== undefined && diag.xpath.length > 0) {
        where.push(`${labels.xpath}: ${diag.xpath}`);
      }
      const head = `${index + 1}. [${labels.severity(diag.severity)}]${
        where.length > 0 ? ` ${where.join(' | ')}` : ''
      }`;
      lines.push(head, `   ${oneLine(input.formatMessage(diag))}`);
      const rawDetail = diag.params?.detail;
      if (typeof rawDetail === 'string' && rawDetail.length > 0) {
        const detail = oneLine(rawDetail);
        if (!oneLine(input.formatMessage(diag)).includes(detail)) {
          lines.push(`   ${labels.detail}: ${detail}`);
        }
      }
    });
  }

  lines.push('', labels.instruction);
  return `${lines.join('\n')}\n`;
}
