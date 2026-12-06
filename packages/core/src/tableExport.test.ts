import { describe, expect, it } from 'vitest';
import { tableToCsv, tableToMarkdown } from './tableExport';

describe('tableToCsv', () => {
  it('quotes commas, quotes, and newlines and can add a BOM', () => {
    const csv = tableToCsv(
      ['a', 'b'],
      [
        ['x,y', 'say "hi"'],
        ['l1\nl2', '日本語'],
      ],
      { bom: true },
    );
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toBe('﻿a,b\r\n"x,y","say ""hi"""\r\n"l1\nl2",日本語\r\n');
    expect(tableToCsv(['a'], [])).toBe('a\r\n');
  });
});

describe('tableToMarkdown', () => {
  it('escapes pipes and line breaks', () => {
    expect(tableToMarkdown(['a', 'b'], [['x|y', 'l1\nl2']])).toBe(
      '| a | b |\n| --- | --- |\n| x\\|y | l1<br>l2 |\n',
    );
  });
});
