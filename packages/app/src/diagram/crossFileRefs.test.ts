import { buildReferenceGraph } from '@xmlens/core';
import { describe, expect, it } from 'vitest';
import { checkCrossFileReferences } from './crossFileRefs';

const files: Record<string, string> = {
  'a/main.xml': '<d/>',
  'a/other.xml': '<d><s eId="s1"/></d>',
  'b/far.xml': '<d><s id="f"/></d>',
  'a/bad.txt': 'not xml <',
};
const read = (p: string) => Promise.resolve(files[p]);

function refs(xml: string) {
  const g = buildReferenceGraph(xml);
  if (!g.ok) throw new Error(g.reason);
  return g.externalRefs;
}

describe('checkCrossFileReferences', () => {
  it('resolves relative paths, fragments, and reports each failure kind', async () => {
    const rows = await checkCrossFileReferences(
      refs(
        '<d><r href="other.xml#s1"/><r href="other.xml#zz"/><r href="../b/far.xml#f"/><r href="gone.xml"/><r href="http://e.example/x#y"/><r href="bad.txt#q"/><r href="other.xml"/><r href="../../escape.xml"/></d>',
      ),
      'a/main.xml',
      new Set(Object.keys(files)),
      read,
    );
    expect(rows.map((r) => r.status)).toEqual([
      'ok',
      'missing-fragment',
      'ok',
      'missing-file',
      'external-url',
      'unsupported',
      'ok',
      'missing-file',
    ]);
    expect(rows[2]?.targetPath).toBe('b/far.xml');
  });
});
