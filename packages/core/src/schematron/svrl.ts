import type { SchematronFinding, SchematronValidationResult } from './types';

/** SVRL namespace (ISO/IEC 19757-3 Annex D). */
export const SVRL_NAMESPACE = 'http://purl.oclc.org/dsdl/svrl';

export interface SerializeSvrlOptions {
  /** Value of `svrl:schematron-output/@title`. */
  readonly title?: string;
}

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/[\t\n\r]/g, (c) => `&#${c.charCodeAt(0)};`);
}

function attrs(pairs: readonly (readonly [string, string | undefined])[]): string {
  return pairs
    .filter((p): p is readonly [string, string] => p[1] !== undefined && p[1] !== '')
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join('');
}

function findingXml(f: SchematronFinding): string {
  const name = f.kind === 'failed-assert' ? 'failed-assert' : 'successful-report';
  const open = `  <svrl:${name}${attrs([
    ['id', f.id],
    ['role', f.role],
    ['flag', f.flag],
    ['location', f.location],
    ['test', f.test],
  ])}>`;
  const diags = f.diagnostics
    .map(
      (d) =>
        `\n    <svrl:diagnostic-reference diagnostic="${esc(d.id)}">${esc(d.text)}</svrl:diagnostic-reference>`,
    )
    .join('');
  return `${open}${diags}\n    <svrl:text>${esc(f.text)}</svrl:text>\n  </svrl:${name}>`;
}

/**
 * Serializes a successful {@link SchematronValidationResult} as SVRL (Schematron Validation Report
 * Language): `svrl:active-pattern`, `svrl:fired-rule`, and the `svrl:failed-assert` /
 * `svrl:successful-report` elements that belong to each firing, in firing order. Returns `undefined`
 * when validation did not run (`ok: false`). Pure and DOM-free.
 */
export function serializeSvrl(
  result: SchematronValidationResult,
  options: SerializeSvrlOptions = {},
): string | undefined {
  if (!result.ok) {
    return undefined;
  }
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svrl:schematron-output xmlns:svrl="${SVRL_NAMESPACE}"${attrs([
      ['title', options.title],
      ['phase', result.phase === '#ALL' ? undefined : result.phase],
      ['schemaVersion', ''],
    ])}>`,
  ];
  const used = new Set<SchematronFinding>();
  let currentPattern: string | undefined;
  for (const fired of result.firedRules) {
    if (fired.patternId !== undefined && fired.patternId !== currentPattern) {
      currentPattern = fired.patternId;
      lines.push(`  <svrl:active-pattern${attrs([['id', fired.patternId]])}/>`);
    }
    lines.push(
      `  <svrl:fired-rule${attrs([
        ['id', fired.ruleId],
        ['context', fired.context],
      ])}/>`,
    );
    for (const f of result.findings) {
      if (
        !used.has(f) &&
        f.patternId === fired.patternId &&
        f.ruleId === fired.ruleId &&
        f.location === fired.location
      ) {
        used.add(f);
        lines.push(findingXml(f));
      }
    }
  }
  for (const f of result.findings) {
    if (!used.has(f)) {
      lines.push(findingXml(f));
    }
  }
  lines.push('</svrl:schematron-output>', '');
  return lines.join('\n');
}
