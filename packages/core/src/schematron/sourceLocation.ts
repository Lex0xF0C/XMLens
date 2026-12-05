import type { SourceRange } from '../index';
import type { XNode } from '../xpath/xmlTree';

/**
 * Indexes line start UTF-16 offsets once per XML string to compute `SourceRange`
 * (`line`: 1-based, `column`: 1-based Unicode code-point column, `offset`: 0-based UTF-16 index)
 * matching `@xmlens/core`'s `wellFormedness.ts` and `xmlExport.ts` conventions.
 */
export class LineIndex {
  private readonly lineStarts: readonly number[];
  private readonly text: string;

  constructor(text: string) {
    this.text = text;
    const starts = [0];
    const re = /\r\n|\r|\n/g;
    let m = re.exec(text);
    while (m !== null) {
      starts.push(m.index + m[0].length);
      m = re.exec(text);
    }
    this.lineStarts = starts;
  }

  rangeAt(rawOffset: number): SourceRange {
    const offset = Math.max(0, Math.min(rawOffset, this.text.length));
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      const start = this.lineStarts[mid] ?? 0;
      if (start <= offset) {
        lo = mid;
      } else {
        hi = mid - 1;
      }
    }
    const lineStart = this.lineStarts[lo] ?? 0;
    let column = 1;
    let i = lineStart;
    while (i < offset) {
      const code = this.text.charCodeAt(i);
      if (code >= 0xd800 && code <= 0xdbff && i + 1 < offset) {
        const low = this.text.charCodeAt(i + 1);
        if (low >= 0xdc00 && low <= 0xdfff) {
          i += 2;
          column += 1;
          continue;
        }
      }
      i += 1;
      column += 1;
    }
    return {
      line: lo + 1,
      column,
      offset,
    };
  }
}

/**
 * Formats canonical human/SVRL-style node locations (e.g. `/d:doc/d:section[1]` or `/d:doc/@id`)
 * using O(1) cached sibling counts per parent element.
 */
export class LocationFormatter {
  private readonly parentMeta = new WeakMap<
    XNode,
    { readonly counts: Map<string, number>; readonly ordinals: WeakMap<XNode, number> }
  >();

  private metaFor(parent: XNode): {
    readonly counts: Map<string, number>;
    readonly ordinals: WeakMap<XNode, number>;
  } {
    const cached = this.parentMeta.get(parent);
    if (cached) {
      return cached;
    }
    const counts = new Map<string, number>();
    const ordinals = new WeakMap<XNode, number>();
    for (const c of parent.children) {
      const key =
        c.kind === 'element' ? `e:${c.qname}` : c.kind === 'pi' ? `p:${c.qname}` : `k:${c.kind}`;
      const next = (counts.get(key) ?? 0) + 1;
      counts.set(key, next);
      ordinals.set(c, next);
    }
    const entry = { counts, ordinals };
    this.parentMeta.set(parent, entry);
    return entry;
  }

  format(node: XNode): string {
    if (node.kind === 'document') {
      return '/';
    }
    const segs: string[] = [];
    for (let n: XNode | null = node; n && n.kind !== 'document'; n = n.parent) {
      if (n.kind === 'attribute') {
        segs.push(`@${n.qname}`);
        continue;
      }
      const parent = n.parent;
      const key =
        n.kind === 'element' ? `e:${n.qname}` : n.kind === 'pi' ? `p:${n.qname}` : `k:${n.kind}`;
      const meta = parent ? this.metaFor(parent) : undefined;
      const total = meta?.counts.get(key) ?? 1;
      const ordinal = meta?.ordinals.get(n) ?? 1;
      const suffix = total > 1 ? `[${ordinal}]` : '';
      if (n.kind === 'element') {
        segs.push(`${n.qname}${suffix}`);
      } else if (n.kind === 'text') {
        segs.push(`text()${suffix}`);
      } else if (n.kind === 'comment') {
        segs.push(`comment()${suffix}`);
      } else if (n.kind === 'namespace') {
        segs.push(`namespace::${n.qname === '' ? '*' : n.qname}`);
      } else {
        segs.push(`processing-instruction('${n.qname}')${suffix}`);
      }
    }
    return `/${segs.reverse().join('/')}`;
  }
}
