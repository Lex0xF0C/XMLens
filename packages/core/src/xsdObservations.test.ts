import { describe, expect, it } from 'vitest';
import { buildXsdIndex } from './xsdIndex';
import { diffNames, editDistance, findXsdObservations, formatNameDiff } from './xsdObservations';
import {
  mergeNotes,
  notesToCsv,
  notesToMarkdown,
  parseNoteSet,
  removeNote,
  serializeNoteSet,
  upsertNote,
  type NoteMark,
  type XsdNote,
} from './xsdNotes';

const XSD = `<xs:schema xmlns:xs="http://www.w3.org/2001/XMLSchema">
  <xs:complexType name="inline"><xs:sequence><xs:element name="mod" type="xs:string"/><xs:element name="mmod" type="xs:string"/></xs:sequence></xs:complexType>
  <xs:complexType name="Unused"><xs:sequence/></xs:complexType>
  <xs:element name="inline" type="inline"><xs:annotation><xs:documentation>x</xs:documentation></xs:annotation></xs:element>
  <xs:element name="hContainer" type="xs:string"/>
  <xs:element name="hcontainer" type="xs:int"/>
  <xs:element name="holder"><xs:complexType><xs:sequence>
    <xs:element name="item" type="xs:string"/>
  </xs:sequence></xs:complexType></xs:element>
  <xs:element name="other"><xs:complexType><xs:sequence>
    <xs:element name="item" type="xs:int"/>
  </xs:sequence></xs:complexType></xs:element>
</xs:schema>`;

describe('findXsdObservations', () => {
  const r = buildXsdIndex(XSD);
  if (!r.ok) throw new Error(r.reason);
  const o = findXsdObservations(r.index);

  it('reports case variants, cross-kind names, and same-name different-type elements', () => {
    expect(o.caseVariants).toEqual([['hContainer', 'hcontainer']]);
    expect(o.crossKindNames).toEqual([
      { name: 'inline', keys: ['element:inline', 'complexType:inline'] },
    ]);
    expect(o.typeVariants).toEqual([{ name: 'item', types: ['xs:int', 'xs:string'] }]);
  });

  it('reports similar names, undocumented and unreferenced declarations', () => {
    expect(o.similarNames.map((p) => p.join('~'))).toContain('mmod~mod');
    expect(o.undocumented).toContain('element:hContainer');
    expect(o.undocumented).not.toContain('element:inline');
    expect(o.unreferenced).toEqual(['complexType:Unused']);
  });
});

describe('editDistance', () => {
  it('computes small distances and gives up beyond the limit', () => {
    expect(editDistance('mod', 'mmod', 2)).toBe(1);
    expect(editDistance('abc', 'xyz', 1)).toBe(2);
    expect(editDistance('abcdef', 'a', 2)).toBe(3);
  });
});

describe('notes', () => {
  const labels: Record<NoteMark, string> = {
    improve: 'Improve',
    inconsistent: 'Inconsistent',
    question: 'Question',
    confirm: 'Confirm',
    ok: 'OK',
  };
  const notes: XsdNote[] = [
    { key: 'element:a', mark: 'improve', text: 'rename "a"', updated: '2026-01-02T00:00:00Z' },
    { key: 'complexType:T', mark: 'question', text: '=HYPERLINK("x")\nsecond', updated: '' },
  ];

  it('round-trips JSON and drops malformed entries', () => {
    const json = serializeNoteSet({ version: 1, namespace: 'urn:t', notes });
    expect(parseNoteSet(json)?.notes).toEqual(notes);
    const dirty = JSON.stringify({
      version: 1,
      notes: [
        { key: 'a', mark: 'bogus', text: '' },
        { key: 'b', mark: 'ok', text: 'fine' },
        null,
        { key: 'b', mark: 'ok', text: 'dup' },
      ],
    });
    expect(parseNoteSet(dirty)?.notes.map((n) => n.key)).toEqual(['b']);
    expect(parseNoteSet('nope')).toBeUndefined();
    expect(parseNoteSet('{"version":2,"notes":[]}')).toBeUndefined();
  });

  it('upserts, removes, and merges by newest update', () => {
    const a = upsertNote(notes, {
      key: 'element:a',
      mark: 'ok',
      text: 'done',
      updated: '2026-02-01',
    });
    expect(a.find((n) => n.key === 'element:a')?.mark).toBe('ok');
    expect(removeNote(a, 'element:a').map((n) => n.key)).toEqual(['complexType:T']);
    const merged = mergeNotes(a, [
      { key: 'element:a', mark: 'improve', text: 'older', updated: '2026-01-01' },
      { key: 'element:z', mark: 'confirm', text: 'new', updated: '2026-03-01' },
    ]);
    expect(merged.find((n) => n.key === 'element:a')?.text).toBe('done');
    expect(merged.map((n) => n.key)).toContain('element:z');
  });

  it('renders Markdown grouped by mark and CSV with formula neutralization', () => {
    const ctx = {
      title: 'Review',
      markLabels: labels,
      describeKey: (k: string) => k.replace(':', ' '),
      lineOf: (k: string) => (k === 'element:a' ? 7 : undefined),
      lineLabel: 'line',
    };
    const md = notesToMarkdown(notes, ctx);
    expect(md).toContain('# Review');
    expect(md).toContain('## Improve (1)');
    expect(md).toContain('- `element a` (line 7): rename "a"');
    expect(md.indexOf('Improve')).toBeLessThan(md.indexOf('Question'));
    const csv = notesToCsv(notes, ctx, ['key', 'name', 'mark', 'text', 'line', 'updated']);
    expect(csv.startsWith('﻿key,name,mark,text,line,updated\r\n')).toBe(true);
    expect(csv).toContain('"\'=HYPERLINK(""x"")\nsecond"');
    expect(csv).toContain('element:a,element a,Improve,"rename ""a""",7,2026-01-02T00:00:00Z');
  });
});

describe('diffNames', () => {
  it('isolates a case change, a single character, and an insertion', () => {
    expect(formatNameDiff(diffNames('hContainer', 'hcontainer'))).toBe('h[C|c]ontainer');
    expect(formatNameDiff(diffNames('clause', 'clauze'))).toBe('clau[s|z]e');
    expect(formatNameDiff(diffNames('item', 'items'))).toBe('item[∅|s]');
    expect(diffNames('item', 'items').position).toBe(4);
  });

  it('is empty-middle for identical names', () => {
    const d = diffNames('same', 'same');
    expect([d.a, d.b]).toEqual(['', '']);
  });

  it('handles repeated letters without overlapping prefix and suffix', () => {
    expect(formatNameDiff(diffNames('aa', 'aaa'))).toBe('aa[∅|a]');
  });
});
