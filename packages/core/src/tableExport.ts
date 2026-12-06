/**
 * Plain-text renderings of a table (header plus rows of strings) for side-by-side review tables:
 * CSV (RFC 4180 quoting, CRLF, optional UTF-8 byte order mark for spreadsheet applications) and
 * a GitHub-flavoured Markdown table. Pure and DOM-free.
 */

const csvCell = (v: string): string => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

export function tableToCsv(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
  options: { readonly bom?: boolean } = {},
): string {
  const lines = [headers, ...rows].map((r) => r.map(csvCell).join(','));
  return `${options.bom === true ? '﻿' : ''}${lines.join('\r\n')}\r\n`;
}

const mdCell = (v: string): string =>
  v.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');

export function tableToMarkdown(
  headers: readonly string[],
  rows: readonly (readonly string[])[],
): string {
  const line = (r: readonly string[]): string => `| ${r.map(mdCell).join(' | ')} |`;
  return (
    [line(headers), `| ${headers.map(() => '---').join(' | ')} |`, ...rows.map(line)].join('\n') +
    '\n'
  );
}
