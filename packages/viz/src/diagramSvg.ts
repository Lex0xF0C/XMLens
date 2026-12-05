import { clipDiagramLabel, type DiagramLayout } from './diagramLayout';
import { escapeXmlAttr } from './treemapExport';

export interface DiagramSvgPalette {
  readonly background: string;
  readonly boxFill: string;
  readonly boxStroke: string;
  readonly emphasisFill: string;
  readonly link: string;
  readonly text: string;
  readonly subtext: string;
}

export const LIGHT_DIAGRAM_PALETTE: DiagramSvgPalette = {
  background: '#ffffff',
  boxFill: '#f3f4f6',
  boxStroke: '#475569',
  emphasisFill: '#dbeafe',
  link: '#64748b',
  text: '#111827',
  subtext: '#4b5563',
};

function n(value: number): string {
  return Number.isFinite(value) ? value.toFixed(1) : '0.0';
}

/**
 * Serializes a {@link DiagramLayout} into a standalone SVG document (no inline `style`, no scripts).
 * Boxes whose `kind` is `missing` or `recursive` are drawn dashed with the emphasis fill.
 */
export function buildDiagramSvgDocument(
  layout: DiagramLayout,
  options?: { readonly title?: string; readonly palette?: DiagramSvgPalette },
): string {
  const p = options?.palette ?? LIGHT_DIAGRAM_PALETTE;
  const title = options?.title ?? 'XMLens diagram';
  const w = Math.max(1, Math.ceil(layout.width));
  const h = Math.max(1, Math.ceil(layout.height));
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${escapeXmlAttr(title)}">`,
    `  <title>${escapeXmlAttr(title)}</title>`,
    '  <defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="7" markerHeight="7" orient="auto">',
    `    <path d="M0,0 L8,4 L0,8 z" fill="${escapeXmlAttr(p.link)}"/></marker></defs>`,
    `  <rect x="0" y="0" width="${w}" height="${h}" fill="${escapeXmlAttr(p.background)}"/>`,
  ];
  for (const l of layout.links) {
    const mid = (l.x1 + l.x2) / 2;
    lines.push(
      `  <path d="M${n(l.x1)},${n(l.y1)} C${n(mid)},${n(l.y1)} ${n(mid)},${n(l.y2)} ${n(l.x2)},${n(l.y2)}" fill="none" stroke="${escapeXmlAttr(p.link)}" stroke-width="1"${l.dashed === true ? ' stroke-dasharray="4 3"' : ''} marker-end="url(#arrow)"/>`,
    );
  }
  for (const b of layout.boxes) {
    const emphasis = b.kind === 'missing' || b.kind === 'recursive';
    lines.push(
      `  <rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.width)}" height="${n(b.height)}" fill="${escapeXmlAttr(emphasis ? p.emphasisFill : p.boxFill)}" stroke="${escapeXmlAttr(p.boxStroke)}" stroke-width="1"${b.dashed === true || emphasis ? ' stroke-dasharray="4 3"' : ''}/>`,
      `  <text x="${n(b.x + 8)}" y="${n(b.y + (b.sublabel !== undefined ? 15 : 22))}" fill="${escapeXmlAttr(p.text)}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="12">${escapeXmlAttr(clipDiagramLabel(b.label))}</text>`,
    );
    if (b.sublabel !== undefined) {
      lines.push(
        `  <text x="${n(b.x + 8)}" y="${n(b.y + 29)}" fill="${escapeXmlAttr(p.subtext)}" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" font-size="10">${escapeXmlAttr(clipDiagramLabel(b.sublabel))}</text>`,
      );
    }
  }
  lines.push('</svg>', '');
  return lines.join('\n');
}
